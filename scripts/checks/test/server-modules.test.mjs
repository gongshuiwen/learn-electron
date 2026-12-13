import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { checkServerModules } from '../server-modules.mjs'

async function fixture(t, sources) {
  const root = await mkdtemp(join(tmpdir(), 'server-module-boundary-'))
  t.after(async () => {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()))
    assert.ok(basename(root).startsWith('server-module-boundary-'))
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  })
  const files = {
    'package.json': JSON.stringify({
      name: '@ashore/server',
      type: 'module',
      exports: './src/server.ts',
    }),
    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        module: 'ESNext',
        moduleResolution: 'Bundler',
        paths: { '#server/*': ['./src/*'] },
      },
    }),
    ...Object.fromEntries(
      ['http', 'chat', 'models', 'mcp', 'acp', 'providers/chatgpt', 'infra', 'contracts'].map(
        (module) => [`src/${module}/index.ts`, 'export {}'],
      ),
    ),
    ...sources,
  }
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, 'apps/server', name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, content)
  }
  return checkServerModules(root)
}

test('backend modules follow the public APIs, dependency direction and acyclic graphs', () => {
  assert.deepEqual(checkServerModules(fileURLToPath(new URL('../../../', import.meta.url))), [])
})

test('allowed dependencies include entry modules, private subdirectories, types, aliases and literal dynamic imports', async (t) => {
  assert.deepEqual(
    await fixture(t, {
      'src/server.ts': "export * from './entry/bootstrap.ts'",
      'src/entry/bootstrap.ts':
        "import '../http/index.ts'; import '../mcp/index.ts'; import '../acp/index.ts'; import '../providers/chatgpt/index.ts'; import '../infra/index.ts'",
      'src/http/index.ts':
        "import './routes/chat.ts'; import('../mcp/index.ts'); import('../acp/index.ts'); import('../providers/chatgpt/index.ts')",
      'src/mcp/index.ts':
        "import '../infra/index.ts'; import type { Message } from '../contracts/index.ts'",
      'src/acp/index.ts':
        "import '../infra/index.ts'; import type { Message } from '../contracts/index.ts'",
      'src/http/routes/chat.ts': "export * from '../../chat/index.ts'",
      'src/chat/index.ts':
        "import './store/schema.ts'; export type { ModelAccounts } from '#server/models/index.ts'",
      'src/chat/store/schema.ts': 'export {}',
      'src/providers/chatgpt/index.ts':
        "type Accounts = import('../../models/index.ts').ModelAccounts",
      'src/models/index.ts': "import '../infra/index.ts'; export interface ModelAccounts {}",
    }),
    [],
  )
})

test('private subdirectories stay internal to their registered module', async (t) => {
  assert.deepEqual(
    await fixture(t, {
      'src/chat/index.ts': "import type { Message } from '../contracts/index.ts'",
      'src/http/index.ts': "import { validate } from '../contracts/index.ts'",
      'src/contracts/index.ts':
        "export type { Message } from './generated/types.ts'; export { validate } from './validation.ts'",
      'src/contracts/validation.ts': "export { validate } from './generated/validators.js'",
      'src/contracts/generated/types.ts': 'export interface Message {}',
      'src/contracts/generated/validators.js': 'export function validate() {}',
    }),
    [],
  )
})

test('backward and private imports cannot bypass module boundaries', async (t) => {
  const cases = [
    ['chat', "import '../providers/chatgpt/index.ts'", /chat -> providers\/chatgpt/],
    ['chat', "import '../mcp/index.ts'", /chat -> mcp/],
    ['chat', "import '../acp/index.ts'", /chat -> acp/],
    ['mcp', "import '../chat/index.ts'", /mcp -> chat/],
    ['mcp', "import '../models/index.ts'", /mcp -> models/],
    ['acp', "import '../chat/index.ts'", /acp -> chat/],
    ['acp', "import '../models/index.ts'", /acp -> models/],
    ['http', "import '../mcp/config.ts'", /必须通过 mcp\/index.ts/],
    ['http', "import '../acp/config.ts'", /必须通过 acp\/index.ts/],
    ['models', "import type { Chat } from '../chat/index.ts'", /models -> chat/],
    ['models', "import('../http/index.ts')", /models -> http/],
    ['infra', "export * from '../models/index.ts'", /infra -> models/],
    [
      'models',
      "type Auth = import('../providers/chatgpt/index.ts').Auth",
      /models -> providers\/chatgpt/,
    ],
    ['infra', "const http = require('../http/index.ts')", /infra -> http/],
    ['models', "import http = require('../http/index.ts')", /models -> http/],
    ['contracts', "import '../models/index.ts'", /contracts -> models/],
    ['contracts', "import '../infra/index.ts'", /contracts -> infra/],
    ['infra', "import '../contracts/index.ts'", /infra -> contracts/],
    ['providers/chatgpt', "import '../../chat/index.ts'", /providers\/chatgpt -> chat/],
    ['providers/chatgpt', "import '../../http/index.ts'", /providers\/chatgpt -> http/],
    [
      'chat',
      "import type { Message } from '../contracts/generated/types.ts'",
      /必须通过 contracts\/index.ts/,
    ],
    ['http', "import '../chat/store/schema.ts'", /必须通过 chat\/index.ts/],
    ['http', "import '../providers/chatgpt/storage.ts'", /必须通过 providers\/chatgpt\/index.ts/],
    ['models', "import '../server.ts'", /models -> entry/],
    ['models', "import '../entry/bootstrap.ts'", /models -> entry/],
    ['models', "import '@ashore/server'", /models -> entry/],
    ['http', "import '../chat/../chat/internal.ts'", /必须通过 chat\/index.ts/],
    ['http', "import '#server/chat/internal.ts'", /必须通过 chat\/index.ts/],
  ]
  for (const [module, source, expected] of cases) {
    await t.test(`${module}: ${source}`, async (t) => {
      const violations = await fixture(t, {
        [`src/${module}/probe.ts`]: source,
        'src/chat/internal.ts': 'export {}',
        'src/chat/store/schema.ts': 'export {}',
        'src/mcp/config.ts': 'export {}',
        'src/acp/config.ts': 'export {}',
        'src/providers/chatgpt/storage.ts': 'export {}',
        'src/contracts/generated/types.ts': 'export interface Message {}',
        'src/entry/bootstrap.ts': 'export {}',
        'src/server.ts': 'export {}',
      })
      assert.match(violations.join('\n'), expected)
    })
  }
})

test('module cycles are rejected even when no individual files form a cycle', async (t) => {
  const violations = await fixture(t, {
    'src/chat/a.ts': "import '../models/index.ts'",
    'src/models/b.ts': "import '../chat/index.ts'",
  })
  assert.match(violations.join('\n'), /模块循环依赖/)
  assert.ok(violations.every((violation) => !violation.includes('文件循环依赖')))
})

test('file cycles include type-only imports and dynamic imports through a public barrel', async (t) => {
  await t.test('type-only cycle', async (t) => {
    const violations = await fixture(t, {
      'src/chat/a.ts': "import type { B } from './b.ts'; export interface A {}",
      'src/chat/b.ts': "import type { A } from './a.ts'; export interface B {}",
    })
    assert.match(violations.join('\n'), /文件循环依赖/)
  })
  await t.test('dynamic import and re-export cycle', async (t) => {
    const violations = await fixture(t, {
      'src/chat/index.ts': "export * from './service.ts'",
      'src/chat/service.ts': "export const load = () => import('./index.ts')",
    })
    assert.match(violations.join('\n'), /文件循环依赖/)
  })
})

test('unregistered modules, unresolved imports, computed imports and test dependencies fail closed', async (t) => {
  const cases = [
    [{ 'src/other/index.ts': 'export {}' }, /未登记的后端模块/],
    [{ 'src/providers/other/index.ts': 'export {}' }, /未登记的后端模块/],
    [{ 'src/providers/helper.ts': 'export {}' }, /未登记的后端模块/],
    [{ 'src/helper.ts': 'export {}' }, /根目录只保留/],
    [{ 'src/chat/a.ts': "import './missing.ts'" }, /无法解析本地依赖/],
    [{ 'src/chat/broken.ts': 'import {' }, /无法解析源码/],
    [{ 'src/chat/a.ts': 'const name = "./service.ts"; import(name)' }, /动态依赖必须使用/],
    [
      { 'src/chat/a.ts': "import '../../test/helper.ts'", 'test/helper.ts': 'export {}' },
      /不能直接依赖源码目录外/,
    ],
  ]
  for (const [sources, expected] of cases) {
    await t.test(Object.keys(sources)[0] + ': ' + expected.source, async (t) => {
      assert.match((await fixture(t, sources)).join('\n'), expected)
    })
  }
})
