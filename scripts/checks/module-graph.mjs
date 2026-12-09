import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { parseSync, Visitor } from 'oxc-parser'
import { ResolverFactory } from 'oxc-resolver'

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'])
const RESOLVE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.d.ts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
]
const EXTENSION_ALIAS = {
  '.js': ['.ts', '.tsx', '.d.ts', '.js'],
  '.jsx': ['.tsx', '.d.ts', '.jsx'],
  '.mjs': ['.mts', '.d.mts', '.mjs'],
  '.cjs': ['.cts', '.d.cts', '.cjs'],
}

function portable(path) {
  return path.split(sep).join('/')
}

function contains(directory, file) {
  const path = relative(directory, file)
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

function cycles(graph) {
  const visited = new Set()
  const active = new Map()
  const stack = []
  const found = []
  function visit(node) {
    active.set(node, stack.length)
    stack.push(node)
    for (const target of graph.get(node) ?? []) {
      if (active.has(target)) found.push([...stack.slice(active.get(target)), target])
      else if (!visited.has(target)) visit(target)
    }
    stack.pop()
    active.delete(node)
    visited.add(node)
  }
  for (const node of graph.keys()) if (!visited.has(node)) visit(node)
  return found
}

function memo(fn) {
  const cache = new Map()
  return (key) => {
    if (!cache.has(key)) cache.set(key, fn(key))
    return cache.get(key)
  }
}

/** Strip JSONC comments and trailing commas without altering string literals. */
function stripJsonc(text) {
  let result = ''
  let inString = false
  let escaped = false
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]
    if (inString) {
      result += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      i += 1
      continue
    }
    if (ch === '"') {
      inString = true
      result += ch
      i += 1
      continue
    }
    if (ch === '/' && next === '/') {
      i += 2
      while (i < text.length && text[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    result += ch
    i += 1
  }
  return result.replace(/,\s*([}\]])/g, '$1')
}

/** Collect tsconfig compilerOptions.paths keys along local extends chains for unresolvable-alias detection. */
function readTsconfigPathPatterns(configPath, seen = new Set()) {
  const resolved = resolve(configPath)
  if (seen.has(resolved)) return []
  seen.add(resolved)
  const parsed = JSON.parse(stripJsonc(readFileSync(resolved, 'utf8')))
  const patterns = new Set()
  const extendsList = Array.isArray(parsed.extends)
    ? parsed.extends
    : typeof parsed.extends === 'string'
      ? [parsed.extends]
      : []
  for (const parent of extendsList) {
    if (!parent.startsWith('.') && !isAbsolute(parent)) continue
    const candidate = resolve(
      dirname(resolved),
      parent.endsWith('.json') ? parent : `${parent}.json`,
    )
    if (statSync(candidate, { throwIfNoEntry: false })?.isFile()) {
      for (const key of readTsconfigPathPatterns(candidate, seen)) patterns.add(key)
    }
  }
  for (const key of Object.keys(parsed.compilerOptions?.paths ?? {})) {
    patterns.add(key)
  }
  return [...patterns]
}

function collectSourceFiles(sourceDirectory, realpath) {
  const files = new Set()
  for (const entry of readdirSync(sourceDirectory, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    if (!SOURCE_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue
    files.add(realpath(resolve(entry.parentPath, entry.name)))
  }
  return [...files].sort()
}

function extractStringLiteral(node) {
  if (!node) return null
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value
  if (
    node.type === 'TemplateLiteral' &&
    node.expressions.length === 0 &&
    node.quasis.length === 1 &&
    typeof node.quasis[0].value.cooked === 'string'
  ) {
    return node.quasis[0].value.cooked
  }
  return null
}

function lineNumberAt(text, offset) {
  let line = 1
  const limit = Math.min(offset, text.length)
  for (let i = 0; i < limit; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1
  }
  return line
}

/**
 * Check module dependency direction, public barrel entrypoints, and module/file cycles
 * using Oxc AST parsing and tsconfig-aware module resolution (covering type imports,
 * re-exports and literal dynamic imports).
 */
export function checkModuleBoundaries(
  root,
  {
    sourceDir,
    tsconfig,
    packageName,
    label,
    dependencies,
    barrelModules,
    isEntryDirectory = (directory) => !directory,
    validateEntryFile,
    stripQuery = false,
    resolveFallback,
    validateCrossModule,
  },
) {
  const realpath = memo((path) => realpathSync(path))
  const fileExists = memo((path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false)
  root = realpath(root)
  const sourceDirectory = realpath(resolve(root, sourceDir))
  const configPath = resolve(root, tsconfig)
  const pathPatterns = readTsconfigPathPatterns(configPath)
  const resolver = new ResolverFactory({
    tsconfig: { configFile: configPath },
    extensions: RESOLVE_EXTENSIONS,
    extensionAlias: EXTENSION_ALIAS,
    conditionNames: ['development', 'types', 'import', 'require', 'node', 'default'],
    mainFields: ['types', 'typings', 'module', 'main'],
    symlinks: true,
  })
  const files = collectSourceFiles(sourceDirectory, realpath)
  const registeredModules = [...dependencies.keys()]
    .filter((name) => name !== 'entry')
    .sort((a, b) => b.length - a.length)
  const fileGraph = new Map(files.map((file) => [file, new Set()]))
  const moduleGraph = new Map([...dependencies.keys()].map((module) => [module, new Set()]))
  const violations = []
  const display = (file) => portable(relative(root, file))
  const moduleOf = (file) => {
    const directory = portable(relative(sourceDirectory, dirname(file)))
    if (isEntryDirectory(directory)) return 'entry'
    for (const name of registeredModules) {
      if (directory === name || directory.startsWith(`${name}/`)) return name
    }
    return directory
  }

  for (const file of files) {
    const module = moduleOf(file)
    const relativePath = portable(relative(sourceDirectory, file))
    if (!dependencies.has(module))
      violations.push(`${display(file)}: 未登记的${label}模块 ${module}`)
    if (module === 'entry') {
      const entryError = validateEntryFile?.(relativePath)
      if (entryError) violations.push(`${display(file)}: ${entryError}`)
    }
    if (barrelModules.has(module) && !fileGraph.has(resolve(sourceDirectory, module, 'index.ts')))
      violations.push(`${display(file)}: 模块 ${module} 缺少公开入口 index.ts`)

    const sourceText = readFileSync(file, 'utf8')
    const parsed = parseSync(file, sourceText)
    if (parsed.errors.length > 0) {
      const first = parsed.errors[0]
      const offset = first.labels?.[0]?.start ?? 0
      violations.push(
        `${display(file)}:${lineNumberAt(sourceText, offset)}: 无法解析源码 (${first.message})`,
      )
      continue
    }

    const fromDirectory = dirname(file)
    function report(offset, message) {
      violations.push(`${display(file)}:${lineNumberAt(sourceText, offset)}: ${message}`)
    }
    function dependency(offset, specifier) {
      const rawPath = stripQuery ? specifier.split('?', 2)[0] : specifier
      const resolved = resolver.sync(fromDirectory, rawPath)
      let target = resolved.path ? realpath(resolved.path) : null
      if (!target && resolveFallback)
        target = resolveFallback({
          specifier,
          fromFile: file,
          sourceDirectory,
          fileExists,
          realpath,
        })
      if (!target) {
        const mapped = pathPatterns.some((pattern) => {
          const [prefix, suffix] = pattern.split('*')
          return suffix === undefined
            ? rawPath === pattern
            : rawPath.startsWith(prefix) && rawPath.endsWith(suffix)
        })
        if (
          rawPath.startsWith('.') ||
          rawPath.startsWith('#') ||
          rawPath === packageName ||
          rawPath.startsWith(`${packageName}/`) ||
          isAbsolute(rawPath) ||
          mapped
        )
          report(offset, `无法解析本地依赖 ${specifier}`)
        return
      }
      if (!contains(sourceDirectory, target)) {
        const projectFile =
          contains(root, target) && !display(target).split('/').includes('node_modules')
        if (
          rawPath.startsWith('.') ||
          isAbsolute(rawPath) ||
          (projectFile && !rawPath.startsWith('@ashore/')) ||
          (projectFile && /(^|\/)test\//.test(display(target)))
        )
          report(offset, `${label}源码不能直接依赖源码目录外的文件 ${specifier}`)
        return
      }
      if (fileGraph.has(target)) fileGraph.get(file).add(target)
      const targetModule = moduleOf(target)
      if (module === targetModule) return
      moduleGraph.get(module)?.add(targetModule)
      if (!dependencies.get(module)?.includes(targetModule))
        report(offset, `不允许的模块依赖 ${module} -> ${targetModule} (${specifier})`)
      if (
        barrelModules.has(targetModule) &&
        target !== resolve(sourceDirectory, targetModule, 'index.ts')
      )
        report(offset, `跨模块依赖必须通过 ${targetModule}/index.ts (${specifier})`)
      const extraError = validateCrossModule?.({
        targetModule,
        target,
        specifier,
        sourceDirectory,
      })
      if (extraError) report(offset, extraError)
    }

    const visitor = new Visitor({
      ImportDeclaration(node) {
        if (typeof node.source?.value === 'string') dependency(node.start, node.source.value)
      },
      ExportNamedDeclaration(node) {
        if (typeof node.source?.value === 'string') dependency(node.start, node.source.value)
      },
      ExportAllDeclaration(node) {
        if (typeof node.source?.value === 'string') dependency(node.start, node.source.value)
      },
      TSImportType(node) {
        if (typeof node.source?.value === 'string') dependency(node.start, node.source.value)
      },
      TSImportEqualsDeclaration(node) {
        if (
          node.moduleReference?.type === 'TSExternalModuleReference' &&
          typeof node.moduleReference.expression?.value === 'string'
        ) {
          dependency(node.start, node.moduleReference.expression.value)
        }
      },
      ImportExpression(node) {
        const value = extractStringLiteral(node.source)
        if (value !== null) dependency(node.start, value)
        else report(node.start, '动态依赖必须使用可静态检查的字符串')
      },
      CallExpression(node) {
        if (node.callee?.type !== 'Identifier' || node.callee.name !== 'require') return
        const value = extractStringLiteral(node.arguments?.[0])
        if (value !== null) dependency(node.start, value)
        else report(node.start, '动态依赖必须使用可静态检查的字符串')
      },
    })
    visitor.visit(parsed.program)
  }
  for (const cycle of cycles(moduleGraph)) violations.push(`模块循环依赖: ${cycle.join(' -> ')}`)
  for (const cycle of cycles(fileGraph))
    violations.push(`文件循环依赖: ${cycle.map(display).join(' -> ')}`)
  return violations
}
