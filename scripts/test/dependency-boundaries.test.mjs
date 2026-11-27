import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

test('workspace boundaries cover package subpaths without duplicating backend module rules', async (t) => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const directory = await mkdtemp(join(tmpdir(), 'learn-electron-boundary-'))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('learn-electron-boundary-'))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })
  const config = JSON.parse(await readFile(join(root, '.oxlintrc.json'), 'utf8'))
  // The import rule does not need TypeScript type information in this isolated fixture.
  config.options.typeAware = false
  const configPath = join(directory, '.oxlintrc.json')
  await writeFile(configPath, JSON.stringify(config))
  function lint(source) {
    return spawnSync(
      process.execPath,
      [join(root, 'node_modules/oxlint/bin/oxlint'), '-c', configPath, '-f', 'json', source],
      {
        cwd: directory,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 15_000,
      },
    )
  }
  // Backend-local imports are checked by check-server-modules, not these package/SDK rules.
  const cases = [
    {
      path: 'packages/chatgpt-auth/src/links.ts',
      allowed: [],
      blocked: ['./service.ts'],
    },
    {
      path: 'packages/chatgpt-auth/src/probe.ts',
      allowed: ['node:http', 'jose'],
      blocked: [
        '@earendil-works/pi-ai',
        '@earendil-works/pi-ai/providers/openai',
        '@learn-electron/agent-runtime',
        '@learn-electron/native-bridge',
        'electron/main/internal',
        'react/jsx-runtime',
        'react-dom/client/internal',
      ],
    },
    {
      path: 'apps/server/src/models/model-service.ts',
      allowed: [
        '@learn-electron/agent-runtime',
        '../contracts/index.ts',
        '../providers/chatgpt/index.ts',
      ],
      blocked: [
        '@earendil-works/pi-ai/providers/openai',
        '@learn-electron/chatgpt-auth',
        '@learn-electron/chatgpt-auth/internal',
      ],
    },
    {
      path: 'apps/server/src/chat/probe.ts',
      allowed: [
        '@learn-electron/agent-runtime',
        '../models/index.ts',
        '../infra/index.ts',
        '../providers/chatgpt/provider.ts',
      ],
      blocked: ['@learn-electron/chatgpt-auth/internal'],
    },
    {
      path: 'apps/server/src/infra/probe.ts',
      allowed: ['node:fs/promises', 'proper-lockfile'],
      blocked: [
        '@learn-electron/agent-runtime',
        '@learn-electron/chatgpt-auth',
        '@earendil-works/pi-ai',
        'electron',
        'react',
      ],
    },
    {
      path: 'packages/agent-runtime/src/probe.ts',
      allowed: ['@earendil-works/pi-ai/providers/openai', './contracts/index.ts'],
      blocked: [
        '@learn-electron/chatgpt-auth',
        '@learn-electron/native-bridge',
        'react/jsx-runtime',
      ],
    },
    {
      path: 'apps/web/src/probe.tsx',
      allowed: [
        '@learn-electron/chatgpt-auth/links',
        '@learn-electron/native-bridge',
        '@/api/generated/client',
        '@/api/generated/schemas',
        '@/api/generated/metadata',
      ],
      blocked: [
        '@learn-electron/agent-runtime',
        '@learn-electron/agent-runtime/model',
        '@learn-electron/contracts',
        '@learn-electron/contracts/http',
        '@learn-electron/contracts/native',
        '@learn-electron/contracts/validation',
        '@learn-electron/server',
        '@learn-electron/server/contracts',
        '../../server/src/contracts/index.ts',
        '@earendil-works/pi-ai/providers/openai',
        '@learn-electron/chatgpt-auth',
        '@learn-electron/chatgpt-auth/internal',
        '@learn-electron/chatgpt-auth/links/internal',
        'node:fs/promises',
      ],
    },
    {
      path: 'apps/desktop/src/shared/probe.ts',
      allowed: ['./ipc', '@learn-electron/native-bridge'],
      blocked: [
        'node:path',
        'electron',
        '../main/protocol',
        '../preload/index',
        '@learn-electron/chatgpt-auth/links',
      ],
    },
    {
      path: 'apps/desktop/src/preload/probe.ts',
      allowed: ['electron', '@learn-electron/native-bridge', '../shared/ipc', '../shared/protocol'],
      blocked: [
        'node:path',
        '../main/protocol',
        '../main/window',
        '@learn-electron/chatgpt-auth',
        '@learn-electron/chatgpt-auth/links',
      ],
    },
    {
      path: 'apps/desktop/src/main/probe.ts',
      allowed: [
        'node:path',
        'electron',
        '@learn-electron/native-bridge',
        '@learn-electron/chatgpt-auth/links',
        '../shared/ipc',
        '../shared/protocol',
      ],
      blocked: [
        '@earendil-works/pi-ai/providers/openai',
        '@learn-electron/chatgpt-auth',
        '@learn-electron/chatgpt-auth/internal',
        '@learn-electron/chatgpt-auth/links/internal',
        '../preload/index',
        './index',
        './index.ts',
      ],
    },
    {
      path: 'packages/native-bridge/src/probe.ts',
      allowed: ['./types.ts'],
      blocked: [
        'node:fs',
        'electron',
        'react',
        '@learn-electron/agent-runtime',
        '@learn-electron/server',
      ],
    },
    {
      path: 'apps/server/src/contracts/probe.ts',
      allowed: ['./generated/types.ts'],
      blocked: [
        'node:fs',
        'electron',
        'react',
        '@learn-electron/agent-runtime',
        '@learn-electron/contracts',
        '@learn-electron/contracts/http',
        '@learn-electron/native-bridge',
        '@learn-electron/native-bridge/internal',
      ],
    },
    {
      path: 'packages/agent-runtime/src/contracts/probe.ts',
      allowed: ['./model.ts'],
      blocked: [
        'node:fs/promises',
        'electron/main/internal',
        'react/jsx-runtime',
        'react-dom/client/internal',
        '@earendil-works/pi-ai/providers/openai',
        '@learn-electron/native-bridge',
        '../index.ts',
        '../pi/engine.ts',
        '../workspace/guard.ts',
      ],
    },
    {
      path: 'packages/agent-runtime/src/workspace/guard.ts',
      allowed: ['node:fs/promises', './read.ts'],
      blocked: [
        '@earendil-works/pi-coding-agent',
        '@earendil-works/pi-ai',
        '../index.ts',
        '../pi/engine.ts',
        '../protocols/index.ts',
      ],
    },
    {
      path: 'packages/agent-runtime/src/workspace/win32/probe.ts',
      allowed: ['node:child_process', './powershell.ts'],
      blocked: ['@earendil-works/pi-coding-agent', '../guard.ts', '../../pi/engine.ts'],
    },
    {
      path: 'packages/agent-runtime/src/pi/probe.ts',
      allowed: [
        '@earendil-works/pi-coding-agent',
        '../contracts/index.ts',
        '../protocols/index.ts',
        '../workspace/index.ts',
      ],
      blocked: ['../index.ts', '../mock-engine.ts', '../workspace/win32/write.ts'],
    },
  ]
  for (const { path, allowed, blocked } of cases) {
    const source = join(directory, path)
    await mkdir(dirname(source), { recursive: true })
    const imports = (names) =>
      `${names.map((name, i) => `import * as item${i} from '${name}'`).join('\n')}\nconsole.log(${names.map((_, i) => `item${i}`).join(', ')})\n`
    await writeFile(source, imports(allowed))
    const permitted = lint(source)
    assert.ifError(permitted.error)
    assert.equal(permitted.status, 0, permitted.stdout + permitted.stderr)
    await writeFile(source, imports(blocked))
    const denied = lint(source)
    assert.ifError(denied.error)
    assert.equal(denied.status, 1, denied.stdout + denied.stderr)
    for (const name of blocked)
      assert.ok(denied.stdout.includes(`'${name}'`), `${path}: import was not rejected: ${name}`)
  }
})
