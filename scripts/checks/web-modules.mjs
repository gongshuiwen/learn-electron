import { dirname, extname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkModuleBoundaries } from './module-graph.mjs'

export const webModuleDependencies = new Map([
  ['entry', ['app', 'styles', 'features/dev']],
  [
    'app',
    [
      'features/chat',
      'features/workbench',
      'features/mcp',
      'features/models',
      'features/settings',
      'components',
      'platform',
      'lib',
    ],
  ],
  [
    'features/settings',
    ['features/acp', 'features/mcp', 'features/models', 'components', 'api', 'platform', 'lib'],
  ],
  [
    'features/chat',
    [
      'features/workbench',
      'features/acp',
      'features/mcp',
      'features/models',
      'components',
      'api',
      'platform',
      'lib',
    ],
  ],
  ['features/workbench', ['components', 'api', 'platform', 'lib']],
  ['features/dev', ['components', 'api', 'platform', 'lib']],
  ['features/acp', ['components', 'api', 'platform', 'lib']],
  ['features/mcp', ['components', 'api', 'platform', 'lib']],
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
  'features/acp',
  'features/chat',
  'features/dev',
  'features/mcp',
  'features/models',
  'features/settings',
  'features/workbench',
  'components',
  'api',
  'platform',
  'lib',
])
const staticExtensions = new Set(['.css', '.svg', '.woff2', '.png', '.jpg', '.jpeg', '.webp'])

function resolveStaticAsset({ specifier, fromFile, sourceDirectory, fileExists, realpath }) {
  const [rawPath] = specifier.split('?', 2)
  if (!staticExtensions.has(extname(rawPath).toLowerCase())) return null
  let candidate = null
  if (rawPath.startsWith('.')) candidate = resolve(dirname(fromFile), rawPath)
  else if (rawPath.startsWith('@/')) candidate = resolve(sourceDirectory, rawPath.slice(2))
  else if (isAbsolute(rawPath)) candidate = rawPath
  return candidate && fileExists(candidate) ? realpath(candidate) : null
}

/** Check frontend source dependencies, including type imports, re-exports, static assets and literal dynamic imports. */
export function checkWebModules(root) {
  return checkModuleBoundaries(root, {
    sourceDir: 'apps/web/src',
    tsconfig: 'apps/web/tsconfig.json',
    packageName: '@ashore/web',
    label: '前端',
    dependencies: webModuleDependencies,
    barrelModules,
    validateEntryFile: (relativePath) =>
      rootEntryFiles.has(relativePath) ? null : '根目录只保留入口与环境声明文件 main.tsx、env.d.ts',
    stripQuery: true,
    resolveFallback: resolveStaticAsset,
    validateCrossModule: ({ targetModule, target, specifier, sourceDirectory }) =>
      targetModule === 'styles' && target !== resolve(sourceDirectory, 'styles/index.css')
        ? `样式入口必须通过 styles/index.css (${specifier})`
        : null,
  })
}

if (import.meta.main) {
  const violations = checkWebModules(fileURLToPath(new URL('../../', import.meta.url)))
  if (violations.length) {
    console.error(violations.join('\n'))
    process.exitCode = 1
  } else console.log('前端模块依赖检查通过')
}
