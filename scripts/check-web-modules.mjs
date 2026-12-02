import { readFileSync, realpathSync } from 'node:fs'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const dependencies = new Map([
  ['entry', ['app', 'styles']],
  [
    'app',
    ['features/chat', 'features/models', 'features/settings', 'components', 'platform', 'lib'],
  ],
  ['features/settings', ['features/models', 'components', 'api', 'platform', 'lib']],
  ['features/chat', ['features/models', 'components', 'api', 'platform', 'lib']],
  ['features/models', ['components', 'api', 'platform', 'lib']],
  ['api', ['platform']],
  ['components', ['platform', 'lib', 'assets']],
  ['platform', []],
  ['lib', []],
  ['styles', []],
  ['assets', []],
])
const rootEntryFiles = new Set(['main.tsx', 'env.d.ts'])
const barrelModules = new Set([
  'features/chat',
  'features/models',
  'features/settings',
  'components',
  'api',
  'platform',
  'lib',
])
const staticExtensions = new Set(['.css', '.svg', '.woff2', '.png', '.jpg', '.jpeg', '.webp'])
const registeredModules = [...dependencies.keys()]
  .filter((name) => name !== 'entry')
  .sort((a, b) => b.length - a.length)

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

function resolveStaticAsset(specifier, fromFile, sourceDirectory, fileExists, realpath) {
  const [rawPath] = specifier.split('?', 2)
  if (!staticExtensions.has(extname(rawPath).toLowerCase())) return null
  let candidate = null
  if (rawPath.startsWith('.')) candidate = resolve(dirname(fromFile), rawPath)
  else if (rawPath.startsWith('@/')) candidate = resolve(sourceDirectory, rawPath.slice(2))
  else if (isAbsolute(rawPath)) candidate = rawPath
  return candidate && fileExists(candidate) ? realpath(candidate) : null
}

function memo(fn) {
  const cache = new Map()
  return (key) => {
    if (!cache.has(key)) cache.set(key, fn(key))
    return cache.get(key)
  }
}

function createModuleResolutionHost() {
  const realpath = memo((path) => realpathSync(path))
  const readFile = memo((path) => ts.sys.readFile(path))
  const host = {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    fileExists: memo((path) => ts.sys.fileExists(path)),
    directoryExists: memo((path) => ts.sys.directoryExists(path)),
    getDirectories: memo((path) => ts.sys.getDirectories(path)),
    getCurrentDirectory: () => ts.sys.getCurrentDirectory(),
    readFile: (path, encoding) =>
      encoding === undefined ? readFile(path) : ts.sys.readFile(path, encoding),
    realpath: memo((path) => (ts.sys.realpath ? ts.sys.realpath(path) : path)),
  }
  return { host, realpath }
}

/** Check frontend source dependencies, including type imports, re-exports, static assets and literal dynamic imports. */
export function checkWebModules(root) {
  const { host, realpath } = createModuleResolutionHost()
  root = realpath(root)
  const sourceDirectory = realpath(resolve(root, 'apps/web/src'))
  const configPath = resolve(root, 'tsconfig.web.json')
  const config = ts.readConfigFile(configPath, host.readFile)
  if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'))
  const { options, errors } = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    dirname(configPath),
  )
  if (errors.length)
    throw new Error(
      errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, '\n')).join('\n'),
    )
  const cache = ts.createModuleResolutionCache(
    root,
    (file) => (ts.sys.useCaseSensitiveFileNames ? file : file.toLowerCase()),
    options,
  )
  const extensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']
  const files = [
    ...new Set(ts.sys.readDirectory(sourceDirectory, extensions).map((file) => realpath(file))),
  ].sort()
  const fileGraph = new Map(files.map((file) => [file, new Set()]))
  const moduleGraph = new Map([...dependencies.keys()].map((module) => [module, new Set()]))
  const violations = []
  const display = (file) => portable(relative(root, file))
  const moduleOf = (file) => {
    const directory = portable(relative(sourceDirectory, dirname(file)))
    if (!directory) return 'entry'
    for (const name of registeredModules) {
      if (directory === name || directory.startsWith(`${name}/`)) return name
    }
    return directory
  }

  for (const file of files) {
    const module = moduleOf(file)
    const relativePath = portable(relative(sourceDirectory, file))
    if (!dependencies.has(module)) violations.push(`${display(file)}: 未登记的前端模块 ${module}`)
    if (module === 'entry' && !rootEntryFiles.has(relativePath))
      violations.push(`${display(file)}: 根目录只保留入口与环境声明文件 main.tsx、env.d.ts`)
    if (barrelModules.has(module) && !fileGraph.has(resolve(sourceDirectory, module, 'index.ts')))
      violations.push(`${display(file)}: 模块 ${module} 缺少公开入口 index.ts`)

    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      false,
    )
    function report(node, message) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
      violations.push(`${display(file)}:${line}: ${message}`)
    }
    function dependency(node, specifier) {
      const [rawPath] = specifier.split('?', 2)
      const resolved = ts.resolveModuleName(rawPath, file, options, host, cache).resolvedModule
      let target = resolved ? realpath(resolved.resolvedFileName) : null
      if (!target)
        target = resolveStaticAsset(specifier, file, sourceDirectory, host.fileExists, realpath)
      if (!target) {
        const mapped = Object.keys(options.paths ?? {}).some((pattern) => {
          const [prefix, suffix] = pattern.split('*')
          return suffix === undefined
            ? rawPath === pattern
            : rawPath.startsWith(prefix) && rawPath.endsWith(suffix)
        })
        if (
          rawPath.startsWith('.') ||
          rawPath.startsWith('#') ||
          rawPath === '@ashore/web' ||
          rawPath.startsWith('@ashore/web/') ||
          isAbsolute(rawPath) ||
          mapped
        )
          report(node, `无法解析本地依赖 ${specifier}`)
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
          report(node, `前端源码不能直接依赖源码目录外的文件 ${specifier}`)
        return
      }
      if (fileGraph.has(target)) fileGraph.get(file).add(target)
      const targetModule = moduleOf(target)
      if (module === targetModule) return
      moduleGraph.get(module)?.add(targetModule)
      if (!dependencies.get(module)?.includes(targetModule))
        report(node, `不允许的模块依赖 ${module} -> ${targetModule} (${specifier})`)
      if (
        barrelModules.has(targetModule) &&
        target !== resolve(sourceDirectory, targetModule, 'index.ts')
      )
        report(node, `跨模块依赖必须通过 ${targetModule}/index.ts (${specifier})`)
      if (targetModule === 'styles' && target !== resolve(sourceDirectory, 'styles/index.css'))
        report(node, `样式入口必须通过 styles/index.css (${specifier})`)
    }
    function visit(node) {
      let specifier
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        specifier = node.moduleSpecifier
      else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
        specifier = node.argument.literal
      else if (
        ts.isImportEqualsDeclaration(node) &&
        ts.isExternalModuleReference(node.moduleReference)
      )
        specifier = node.moduleReference.expression
      else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
      ) {
        specifier = node.arguments[0]
        if (!specifier || !ts.isStringLiteralLike(specifier))
          report(node, '动态依赖必须使用可静态检查的字符串')
      }
      if (specifier && ts.isStringLiteralLike(specifier)) dependency(node, specifier.text)
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  for (const cycle of cycles(moduleGraph)) violations.push(`模块循环依赖: ${cycle.join(' -> ')}`)
  for (const cycle of cycles(fileGraph))
    violations.push(`文件循环依赖: ${cycle.map(display).join(' -> ')}`)
  return violations
}

if (import.meta.main) {
  const violations = checkWebModules(fileURLToPath(new URL('../', import.meta.url)))
  if (violations.length) {
    console.error(violations.join('\n'))
    process.exitCode = 1
  } else console.log('前端模块依赖检查通过')
}
