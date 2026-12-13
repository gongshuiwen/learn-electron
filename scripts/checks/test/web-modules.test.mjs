import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { checkWebModules } from '../web-modules.mjs'

async function fixture(t, sources) {
  const root = await mkdtemp(join(tmpdir(), 'web-module-boundary-'))
  t.after(async () => {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()))
    assert.ok(basename(root).startsWith('web-module-boundary-'))
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  })
  const files = {
    'apps/web/tsconfig.json': JSON.stringify({
      compilerOptions: {
        module: 'ESNext',
        moduleResolution: 'Bundler',
        jsx: 'react-jsx',
        allowImportingTsExtensions: true,
        paths: { '@/*': ['./src/*'] },
      },
    }),
    'apps/web/src/styles/index.css': '',
    'apps/web/src/assets/logo.svg': '<svg />',
    ...Object.fromEntries(
      [
        'features/acp',
        'features/chat',
        'features/dev',
        'features/mcp',
        'features/models',
        'features/settings',
        'components',
        'api',
        'platform',
        'lib',
      ].map((module) => [`apps/web/src/${module}/index.ts`, 'export {}']),
    ),
    ...sources,
  }
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, content)
  }
  return checkWebModules(root)
}

test('frontend modules follow public APIs, dependency direction and acyclic graphs', () => {
  assert.deepEqual(checkWebModules(fileURLToPath(new URL('../../../', import.meta.url))), [])
})

test('allowed dependencies include entry, app shell, private subdirectories, aliases, assets and lazy imports', async (t) => {
  assert.deepEqual(
    await fixture(t, {
      'apps/web/src/main.tsx': "import './app/App.tsx'; import './styles/index.css'",
      'apps/web/src/app/App.tsx':
        "import './shell/Frame.tsx'; import '@/features/chat'; import '@/features/mcp'; import '@/features/models'; import '@/features/settings'; import '@/components'; import '@/platform'; import '@/lib'",
      'apps/web/src/app/shell/Frame.tsx': "import '@/components'",
      'apps/web/src/features/settings/index.ts':
        "export const load = () => import('./SettingsPage.tsx')",
      'apps/web/src/features/settings/SettingsPage.tsx':
        "import '@/features/acp'; import '@/features/mcp'; import '@/features/models'; import '@/components'; import '@/api'; import '@/platform'; import '@/lib'",
      'apps/web/src/features/chat/index.ts':
        "export * from './components/ChatPanel.tsx'; export * from './state/use-chat.ts'",
      'apps/web/src/features/chat/components/ChatPanel.tsx':
        "import '@/features/acp'; import '@/features/mcp'; import '@/features/models'; import '@/components'; import '@/api'; import '@/lib'",
      'apps/web/src/features/chat/state/use-chat.ts':
        "import '../storage/draft.ts'; import '@/platform'",
      'apps/web/src/features/chat/storage/draft.ts': "import type { Ref } from '@/api'",
      'apps/web/src/features/acp/index.ts':
        "import '@/components'; import '@/api'; import '@/platform'; import '@/lib'; export {}",
      'apps/web/src/features/mcp/index.ts':
        "import '@/components'; import '@/api'; import '@/platform'; import '@/lib'; export {}",
      'apps/web/src/features/models/index.ts':
        "import '@/components'; import '@/api'; import '@/platform'; import '@/lib'; export {}",
      'apps/web/src/api/index.ts': "export * from './http.ts'; export type Ref = string",
      'apps/web/src/api/http.ts': "import '@/platform'; export {}",
      'apps/web/src/components/index.ts': "export * from './Brand.tsx'",
      'apps/web/src/components/Brand.tsx':
        "import logo from '@/assets/logo.svg?no-inline'; import '@/lib'; import '@/platform'; export const x = logo",
    }),
    [],
  )
})

test('backward and private imports cannot bypass frontend module boundaries', async (t) => {
  const cases = [
    ['features/models', "import '@/features/chat'", /features\/models -> features\/chat/],
    ['features/models', "import '@/features/settings'", /features\/models -> features\/settings/],
    ['features/mcp', "import '@/features/chat'", /features\/mcp -> features\/chat/],
    ['features/mcp', "import '@/features/settings'", /features\/mcp -> features\/settings/],
    ['features/mcp', "import '@/features/models'", /features\/mcp -> features\/models/],
    ['features/acp', "import '@/features/chat'", /features\/acp -> features\/chat/],
    ['features/acp', "import '@/features/settings'", /features\/acp -> features\/settings/],
    ['features/acp', "import '@/features/models'", /features\/acp -> features\/models/],
    ['features/acp', "import '@/features/mcp'", /features\/acp -> features\/mcp/],
    ['features/chat', "import '@/features/acp/form.ts'", /必须通过 features\/acp\/index.ts/],
    ['features/chat', "import '@/features/mcp/cache.ts'", /必须通过 features\/mcp\/index.ts/],
    ['features/chat', "import '@/features/settings'", /features\/chat -> features\/settings/],
    ['features/settings', "import '@/features/chat'", /features\/settings -> features\/chat/],
    ['features/chat', "import '@/app/App.tsx'", /features\/chat -> app/],
    ['features/models', "import '@/app/shell/Frame.tsx'", /features\/models -> app/],
    ['components', "import '@/features/chat'", /components -> features\/chat/],
    ['components', "import '@/api'", /components -> api/],
    ['api', "import '@/features/chat'", /api -> features\/chat/],
    ['platform', "import '@/lib'", /platform -> lib/],
    ['lib', "import '@/platform'", /lib -> platform/],
    ['app', "import '@/api'", /app -> api/],
    ['app', "import '@/features/dev'", /app -> features\/dev/],
    ['api', "import '@/features/dev'", /api -> features\/dev/],
    ['features/chat', "import '@/features/dev'", /features\/chat -> features\/dev/],
    ['features/dev', "import '@/app/App.tsx'", /features\/dev -> app/],
    ['app', "import '@/styles/global.css'", /app -> styles/],
    ['features/chat', "import '@/features/models/cache.ts'", /必须通过 features\/models\/index.ts/],
    ['features/chat', "import '@/components/ui/button.tsx'", /必须通过 components\/index.ts/],
    ['features/chat', "import '@/api/http.ts'", /必须通过 api\/index.ts/],
    ['features/chat', "import '@/lib/utils.ts'", /必须通过 lib\/index.ts/],
    ['app', "import '@/features/settings/routes.ts'", /必须通过 features\/settings\/index.ts/],
    ['features/models', "import '../chat/state/use-chat.ts'", /必须通过 features\/chat\/index.ts/],
  ]
  for (const [module, source, expected] of cases) {
    await t.test(`${module}: ${source}`, async (t) => {
      const violations = await fixture(t, {
        [`apps/web/src/${module}/probe.ts`]: source,
        'apps/web/src/app/App.tsx': 'export {}',
        'apps/web/src/app/shell/Frame.tsx': 'export {}',
        'apps/web/src/features/acp/form.ts': 'export {}',
        'apps/web/src/features/mcp/cache.ts': 'export {}',
        'apps/web/src/features/models/cache.ts': 'export {}',
        'apps/web/src/features/settings/routes.ts': 'export {}',
        'apps/web/src/features/chat/state/use-chat.ts': 'export {}',
        'apps/web/src/features/dev/state.ts': 'export {}',
        'apps/web/src/components/ui/button.tsx': 'export {}',
        'apps/web/src/api/http.ts': 'export {}',
        'apps/web/src/lib/utils.ts': 'export {}',
        'apps/web/src/styles/global.css': '',
      })
      assert.match(violations.join('\n'), expected)
    })
  }
})

test('module and file cycles are rejected', async (t) => {
  await t.test('module aggregate cycle without a file cycle', async (t) => {
    const violations = await fixture(t, {
      'apps/web/src/features/chat/a.ts': "import '@/features/models'",
      'apps/web/src/features/models/b.ts': "import '@/features/chat'",
    })
    assert.match(violations.join('\n'), /模块循环依赖/)
    assert.ok(violations.every((violation) => !violation.includes('文件循环依赖')))
  })
  await t.test('type-only file cycle', async (t) => {
    const violations = await fixture(t, {
      'apps/web/src/features/chat/a.ts': "import type { B } from './b.ts'; export interface A {}",
      'apps/web/src/features/chat/b.ts': "import type { A } from './a.ts'; export interface B {}",
    })
    assert.match(violations.join('\n'), /文件循环依赖/)
  })
  await t.test('dynamic import and re-export cycle', async (t) => {
    const violations = await fixture(t, {
      'apps/web/src/features/settings/index.ts': "export * from './page.ts'",
      'apps/web/src/features/settings/page.ts': "export const load = () => import('./index.ts')",
    })
    assert.match(violations.join('\n'), /文件循环依赖/)
  })
})

test('unregistered modules, illegal root files, missing assets, computed imports and test imports fail closed', async (t) => {
  const cases = [
    [{ 'apps/web/src/other/index.ts': 'export {}' }, /未登记的前端模块/],
    [{ 'apps/web/src/features/other/index.ts': 'export {}' }, /未登记的前端模块/],
    [{ 'apps/web/src/helper.ts': 'export {}' }, /根目录只保留/],
    [
      {
        'apps/web/src/main.tsx': "import './styles/global.css'",
        'apps/web/src/styles/global.css': '',
      },
      /样式入口必须通过 styles\/index.css/,
    ],
    [{ 'apps/web/src/features/chat/a.ts': "import './missing.ts'" }, /无法解析本地依赖/],
    [
      { 'apps/web/src/components/a.ts': "import '@/assets/missing.svg?no-inline'" },
      /无法解析本地依赖/,
    ],
    [
      { 'apps/web/src/features/chat/a.ts': 'const name = "./b.ts"; import(name)' },
      /动态依赖必须使用/,
    ],
    [
      {
        'apps/web/src/main.tsx': "import '@/features/dev/state.ts'",
        'apps/web/src/features/dev/state.ts': 'export {}',
      },
      /必须通过 features\/dev\/index.ts/,
    ],
    [
      {
        'apps/web/src/features/chat/a.ts': "import '../../../test/fake.ts'",
        'apps/web/test/fake.ts': 'export {}',
      },
      /不能直接依赖源码目录外/,
    ],
  ]
  for (const [sources, expected] of cases) {
    await t.test(Object.keys(sources)[0] + ': ' + expected.source, async (t) => {
      assert.match((await fixture(t, sources)).join('\n'), expected)
    })
  }
})
