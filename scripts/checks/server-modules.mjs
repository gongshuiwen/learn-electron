import { fileURLToPath } from 'node:url'
import { checkModuleBoundaries } from './module-graph.mjs'

const dependencies = new Map([
  ['entry', ['http', 'chat', 'workspace', 'models', 'mcp', 'acp', 'providers/chatgpt', 'infra']],
  [
    'http',
    ['chat', 'workspace', 'models', 'mcp', 'acp', 'providers/chatgpt', 'infra', 'contracts'],
  ],
  ['chat', ['models', 'infra', 'contracts']],
  ['workspace', ['infra', 'contracts']],
  ['mcp', ['infra', 'contracts']],
  ['acp', ['infra', 'contracts']],
  ['providers/chatgpt', ['models', 'infra', 'contracts']],
  ['models', ['infra', 'contracts']],
  ['contracts', []],
  ['infra', []],
])
const rootEntryFiles = new Set(['server.ts'])
const barrelModules = new Set([...dependencies.keys()].filter((name) => name !== 'entry'))

/** Check source dependencies, including type imports, re-exports and literal dynamic imports. */
export function checkServerModules(root) {
  return checkModuleBoundaries(root, {
    sourceDir: 'apps/server/src',
    tsconfig: 'apps/server/tsconfig.json',
    packageName: '@ashore/server',
    label: '后端',
    dependencies,
    barrelModules,
    isEntryDirectory: (directory) =>
      !directory || directory === 'entry' || directory.startsWith('entry/'),
    validateEntryFile: (relativePath) =>
      relativePath.startsWith('entry/') || rootEntryFiles.has(relativePath)
        ? null
        : '根目录只保留对外装配入口 server.ts',
  })
}

if (import.meta.main) {
  const violations = checkServerModules(fileURLToPath(new URL('../../', import.meta.url)))
  if (violations.length) {
    console.error(violations.join('\n'))
    process.exitCode = 1
  } else console.log('后端模块依赖检查通过')
}
