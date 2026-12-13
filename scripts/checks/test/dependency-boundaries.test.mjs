import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

test('workspace boundaries cover package subpaths without duplicating backend module rules', async (t) => {
  const root = fileURLToPath(new URL('../../../', import.meta.url))
  const directory = await mkdtemp(join(tmpdir(), 'ashore-boundary-'))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-boundary-'))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })
  const config = JSON.parse(await readFile(join(root, '.oxlintrc.json'), 'utf8'))
  // The import rule does not need TypeScript type information in this isolated fixture.
  config.options.typeAware = false
  const configPath = join(directory, '.oxlintrc.json')
  await writeFile(configPath, JSON.stringify(config))
  function lint(sources) {
    return spawnSync(
      process.execPath,
      [join(root, 'node_modules/oxlint/bin/oxlint'), '-c', configPath, '-f', 'json', ...sources],
      {
        cwd: directory,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 30_000,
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
        '@ashore/agent-runtime',
        '@ashore/native-bridge',
        'electron/main/internal',
        'react/jsx-runtime',
        'react-dom/client/internal',
      ],
    },
    {
      path: 'apps/server/src/models/model-service.ts',
      allowed: ['@ashore/agent-runtime', '../contracts/index.ts', '../providers/chatgpt/index.ts'],
      blocked: [
        '@earendil-works/pi-ai/providers/openai',
        '@ashore/chatgpt-auth',
        '@ashore/chatgpt-auth/internal',
      ],
    },
    {
      path: 'apps/server/src/chat/probe.ts',
      allowed: [
        '@ashore/agent-runtime',
        '../models/index.ts',
        '../infra/index.ts',
        '../providers/chatgpt/provider.ts',
      ],
      blocked: ['@ashore/chatgpt-auth/internal'],
    },
    {
      path: 'apps/server/src/mcp/probe.ts',
      allowed: ['@ashore/agent-runtime', '../contracts/index.ts', '../infra/index.ts'],
      blocked: [
        '@earendil-works/pi-mcp',
        '@earendil-works/pi-ai',
        '@ashore/chatgpt-auth',
        'electron',
        'react',
      ],
    },
    {
      path: 'apps/server/src/acp/probe.ts',
      allowed: ['@ashore/agent-runtime', '../contracts/index.ts', '../infra/index.ts'],
      blocked: [
        '@earendil-works/pi-mcp',
        '@earendil-works/pi-ai',
        '@ashore/chatgpt-auth',
        'electron',
        'react',
      ],
    },
    {
      path: 'apps/server/src/infra/probe.ts',
      allowed: ['node:fs/promises', 'proper-lockfile'],
      blocked: [
        '@ashore/agent-runtime',
        '@ashore/chatgpt-auth',
        '@earendil-works/pi-ai',
        'electron',
        'react',
      ],
    },
    {
      path: 'packages/agent-runtime/src/probe.ts',
      allowed: ['@earendil-works/pi-ai/providers/openai', './contracts/index.ts'],
      blocked: ['@ashore/chatgpt-auth', '@ashore/native-bridge', 'react/jsx-runtime'],
    },
    {
      path: 'apps/web/src/probe.tsx',
      allowed: [
        '@ashore/chatgpt-auth/links',
        '@ashore/native-bridge',
        '@/api/generated/client',
        '@/api/generated/schemas',
        '@/api/generated/metadata',
      ],
      blocked: [
        '@ashore/agent-runtime',
        '@ashore/agent-runtime/model',
        '@ashore/contracts',
        '@ashore/contracts/http',
        '@ashore/contracts/native',
        '@ashore/contracts/validation',
        '@ashore/server',
        '@ashore/server/contracts',
        '../../server/src/contracts/index.ts',
        '@earendil-works/pi-ai/providers/openai',
        '@ashore/chatgpt-auth',
        '@ashore/chatgpt-auth/internal',
        '@ashore/chatgpt-auth/links/internal',
        'node:fs/promises',
      ],
    },
    {
      path: 'apps/desktop/src/shared/probe.ts',
      allowed: ['./ipc', '@ashore/native-bridge'],
      blocked: [
        'node:path',
        'electron',
        '../main/protocol',
        '../preload/index',
        '@ashore/chatgpt-auth/links',
      ],
    },
    {
      path: 'apps/desktop/src/preload/probe.ts',
      allowed: ['electron', '@ashore/native-bridge', '../shared/ipc', '../shared/protocol'],
      blocked: [
        'node:path',
        '../main/protocol',
        '../main/window',
        '@ashore/chatgpt-auth',
        '@ashore/chatgpt-auth/links',
      ],
    },
    {
      path: 'apps/desktop/src/main/probe.ts',
      allowed: [
        'node:path',
        'electron',
        '@ashore/native-bridge',
        '@ashore/chatgpt-auth/links',
        '../shared/ipc',
        '../shared/protocol',
      ],
      blocked: [
        '@earendil-works/pi-ai/providers/openai',
        '@ashore/chatgpt-auth',
        '@ashore/chatgpt-auth/internal',
        '@ashore/chatgpt-auth/links/internal',
        '../preload/index',
        './index',
        './index.ts',
      ],
    },
    {
      path: 'packages/native-bridge/src/probe.ts',
      allowed: ['./types.ts'],
      blocked: ['node:fs', 'electron', 'react', '@ashore/agent-runtime', '@ashore/server'],
    },
    {
      path: 'apps/server/src/contracts/probe.ts',
      allowed: ['./generated/types.ts'],
      blocked: [
        'node:fs',
        'electron',
        'react',
        '@ashore/agent-runtime',
        '@ashore/contracts',
        '@ashore/contracts/http',
        '@ashore/native-bridge',
        '@ashore/native-bridge/internal',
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
        '@ashore/native-bridge',
        '../index.ts',
        '../pi/engine.ts',
        '../process/env.ts',
        '../workspace/guard.ts',
      ],
    },
    {
      path: 'packages/agent-runtime/src/process/probe.ts',
      allowed: ['node:child_process', 'node:path', 'node:util', './env.ts'],
      blocked: [
        'electron',
        '@earendil-works/pi-mcp',
        '@ashore/server',
        '../contracts/index.ts',
        '../workspace/guard.ts',
        '../mcp/manager.ts',
        '../pi/engine.ts',
        '../index.ts',
      ],
    },
    {
      path: 'packages/agent-runtime/src/diff/probe.ts',
      allowed: ['./unified.ts'],
      blocked: [
        'electron',
        '@earendil-works/pi-coding-agent',
        '@ashore/server',
        '../contracts/index.ts',
        '../process/index.ts',
        '../workspace/guard.ts',
        '../acp/manager.ts',
        '../pi/engine.ts',
        '../index.ts',
      ],
    },
    {
      path: 'packages/agent-runtime/src/workspace/guard.ts',
      allowed: ['node:fs/promises', './read.ts', '../process/index.ts', '../diff/index.ts'],
      blocked: [
        '@earendil-works/pi-coding-agent',
        '@earendil-works/pi-ai',
        '../index.ts',
        '../pi/engine.ts',
        '../protocols/index.ts',
      ],
    },
    {
      path: 'packages/agent-runtime/src/workspace/edit.ts',
      allowed: ['../diff/index.ts', './guard.ts'],
      blocked: [
        '@earendil-works/pi-coding-agent',
        '@earendil-works/pi-ai',
        '../pi/engine.ts',
        '../acp/manager.ts',
      ],
    },
    {
      path: 'packages/agent-runtime/src/workspace/win32/probe.ts',
      allowed: ['node:child_process', './powershell.ts'],
      blocked: ['@earendil-works/pi-coding-agent', '../guard.ts', '../../pi/engine.ts'],
    },
    {
      path: 'packages/agent-runtime/src/mcp/probe.ts',
      allowed: [
        'node:path',
        '@earendil-works/pi-mcp',
        '../contracts/index.ts',
        '../process/index.ts',
      ],
      blocked: [
        '@earendil-works/pi-coding-agent',
        '@earendil-works/pi-ai',
        '../index.ts',
        '../pi/engine.ts',
        '../acp/manager.ts',
        '../workspace/guard.ts',
        '../protocols/index.ts',
      ],
    },
    {
      path: 'packages/agent-runtime/src/acp/probe.ts',
      allowed: [
        'node:child_process',
        'node:readline',
        '../contracts/index.ts',
        '../diff/index.ts',
        '../process/index.ts',
      ],
      blocked: [
        '@earendil-works/pi-coding-agent',
        '@earendil-works/pi-ai',
        '@earendil-works/pi-mcp',
        '../index.ts',
        '../pi/engine.ts',
        '../mcp/manager.ts',
        '../workspace/guard.ts',
        '../protocols/index.ts',
      ],
    },
    {
      path: 'packages/agent-runtime/src/pi/probe.ts',
      allowed: [
        '@earendil-works/pi-coding-agent',
        '../contracts/index.ts',
        '../protocols/index.ts',
        '../workspace/index.ts',
        '../mcp/index.ts',
      ],
      blocked: ['../index.ts', '../mock-engine.ts', '../workspace/win32/write.ts'],
    },
  ]
  const imports = (names) =>
    `${names.map((name, i) => `import * as item${i} from '${name}'`).join('\n')}\nconsole.log(${names.map((_, i) => `item${i}`).join(', ')})\n`
  const normalizePath = (value) => value.replaceAll('\\', '/').replace(/^\.\//, '')
  const casePaths = cases.map(({ path }) => path)

  // Batch all 16 allowed fixtures into one oxlint run, then all 16 blocked fixtures into a second run.
  await Promise.all(
    cases.map(async ({ path, allowed }) => {
      const source = join(directory, path)
      await mkdir(dirname(source), { recursive: true })
      await writeFile(source, imports(allowed))
    }),
  )
  const permitted = lint(casePaths)
  assert.ifError(permitted.error)
  assert.equal(permitted.status, 0, permitted.stdout + permitted.stderr)
  const permittedReport = JSON.parse(permitted.stdout)
  assert.equal(permittedReport.number_of_files, cases.length)
  assert.deepEqual(permittedReport.diagnostics, [])

  await Promise.all(
    cases.map(({ path, blocked }) => writeFile(join(directory, path), imports(blocked))),
  )
  const denied = lint(casePaths)
  assert.ifError(denied.error)
  assert.equal(denied.status, 1, denied.stdout + denied.stderr)
  const deniedReport = JSON.parse(denied.stdout)
  assert.equal(deniedReport.number_of_files, cases.length)

  const diagnosticsByPath = new Map()
  for (const diagnostic of deniedReport.diagnostics) {
    const key = normalizePath(diagnostic.filename)
    const list = diagnosticsByPath.get(key) ?? []
    list.push(diagnostic.message)
    diagnosticsByPath.set(key, list)
  }

  for (const { path, blocked } of cases) {
    const messages = diagnosticsByPath.get(path) ?? []
    for (const name of blocked) {
      assert.ok(
        messages.some((message) => message.includes(`'${name}'`)),
        `${path}: import was not rejected: ${name}\nmessages: ${JSON.stringify(messages)}`,
      )
    }
  }
})
