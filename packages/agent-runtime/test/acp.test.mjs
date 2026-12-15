import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { AcpRuntimeError, createAcpManager, toAcpAgentId } from '../src/index.ts'
import {
  AcpRunEventMapper,
  extractDiffFromContent,
  parseSessionConfigOptions,
} from '../src/acp/events.ts'
import { resolveExecutableForSpawn } from '../src/process/index.ts'

async function tempDirectory(t, prefix, onCleanup) {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  t.after(async () => {
    await onCleanup?.()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith(prefix))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })
  return directory
}

async function writeFakeAcpAgent(directory) {
  const script = join(directory, 'fake-acp-agent.mjs')
  await writeFile(
    script,
    `
import { createInterface } from 'node:readline'

const rl = createInterface({ input: process.stdin })
const write = (msg) => process.stdout.write(JSON.stringify(msg) + '\\n')
const loadSupported = process.env.FAKE_LOAD_SESSION !== '0'
const failAuthOnNew = process.env.FAKE_FAIL_AUTH === '1'
const httpMcpSupported = process.env.FAKE_MCP_HTTP === '1'
const sessions = new Map()
const pendingClientRequests = new Map()
let nextClientId = 1
let activePromptCancel = null

function requestClient(method, params) {
  const id = 'agent-' + nextClientId++
  return new Promise((resolve, reject) => {
    pendingClientRequests.set(id, { resolve, reject })
    write({ jsonrpc: '2.0', id, method, params })
  })
}

rl.on('line', (line) => {
  if (!line.trim()) return
  const msg = JSON.parse(line)

  if (msg.id !== undefined && !msg.method) {
    const pending = pendingClientRequests.get(msg.id)
    if (pending) {
      pendingClientRequests.delete(msg.id)
      if (msg.error) pending.reject(new Error(msg.error.message))
      else pending.resolve(msg.result)
    }
    return
  }

  if (msg.method === 'initialize') {
    // Emit harmless non-JSON line once to verify transport resilience.
    process.stdout.write('bootstrap notice\\n')
    write({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: loadSupported,
          promptCapabilities: { image: true, embeddedContext: true },
          mcpCapabilities: { http: httpMcpSupported, sse: false },
        },
        agentInfo: { name: 'fake-acp', version: '1.2.3' },
      },
    })
    return
  }

  if (msg.method === 'session/new') {
    if (failAuthOnNew) {
      write({
        jsonrpc: '2.0',
        id: msg.id,
        error: { code: -32000, message: 'Authentication required: run login first' },
      })
      return
    }
    const sessionId = 'acp-sess-' + (sessions.size + 1)
    const config = { model: 'model-default', mode: 'default' }
    sessions.set(sessionId, {
      cwd: msg.params.cwd,
      turns: [],
      config,
      mcpServers: msg.params.mcpServers ?? [],
    })
    write({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        sessionId,
        configOptions: [
          {
            id: 'model',
            name: 'Model',
            category: 'model',
            type: 'select',
            currentValue: config.model,
            options: [
              { value: 'model-default', name: 'Default Model' },
              { value: 'model-fast', name: 'Fast Model' },
            ],
          },
          {
            id: 'mode',
            name: 'Mode',
            category: 'mode',
            type: 'select',
            currentValue: config.mode,
            options: [
              { value: 'default', name: 'Default' },
              { value: 'plan', name: 'Plan' },
            ],
          },
        ],
      },
    })
    return
  }

  if (msg.method === 'session/load') {
    const sessionId = msg.params.sessionId
    const config = { model: 'model-default', mode: 'default' }
    sessions.set(sessionId, {
      cwd: msg.params.cwd,
      turns: ['replayed'],
      config,
      mcpServers: msg.params.mcpServers ?? [],
    })
    // Emit a replayed historical update that the client must suppress during session/load.
    write({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId,
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'REPLAYED_HISTORY_SHOULD_NOT_APPEAR' },
        },
      },
    })
    write({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        configOptions: [
          {
            id: 'model',
            name: 'Model',
            category: 'model',
            type: 'select',
            currentValue: config.model,
            options: [
              { value: 'model-default', name: 'Default Model' },
              { value: 'model-fast', name: 'Fast Model' },
            ],
          },
          {
            id: 'mode',
            name: 'Mode',
            category: 'mode',
            type: 'select',
            currentValue: config.mode,
            options: [
              { value: 'default', name: 'Default' },
              { value: 'plan', name: 'Plan' },
            ],
          },
        ],
      },
    })
    return
  }

  if (msg.method === 'session/set_config_option') {
    const { sessionId, configId, value } = msg.params
    const state = sessions.get(sessionId)
    if (state) state.config[configId] = value
    write({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        configOptions: [
          {
            id: 'model',
            name: 'Model',
            category: 'model',
            type: 'select',
            currentValue: state?.config?.model ?? 'model-default',
            options: [
              { value: 'model-default', name: 'Default Model' },
              { value: 'model-fast', name: 'Fast Model' },
            ],
          },
          {
            id: 'mode',
            name: 'Mode',
            category: 'mode',
            type: 'select',
            currentValue: state?.config?.mode ?? 'default',
            options: [
              { value: 'default', name: 'Default' },
              { value: 'plan', name: 'Plan' },
            ],
          },
        ],
      },
    })
    return
  }

  if (msg.method === 'session/cancel') {
    activePromptCancel?.()
    return
  }

  if (msg.method === 'session/prompt') {
    const { sessionId, prompt } = msg.params
    const text = (prompt ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\\n')

    void (async () => {
      if (text.includes('ENV_CHECK')) {
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId,
            update: {
              sessionUpdate: 'agent_message_chunk',
              content: {
                type: 'text',
                text: JSON.stringify({
                  custom: process.env.ACP_CUSTOM_FLAG ?? null,
                  leaked: process.env.APP_API_TOKEN ?? null,
                  pid: process.pid,
                }),
              },
            },
          },
        })
        write({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } })
        return
      }

      if (text.includes('CANCEL_ME')) {
        if (text.includes('WITH_DRAFT')) {
          write({
            jsonrpc: '2.0',
            method: 'session/update',
            params: {
              sessionId,
              update: {
                sessionUpdate: 'agent_message_chunk',
                content: { type: 'text', text: '\\n\\nUnfinished narration before cancel' },
              },
            },
          })
        }
        await new Promise((resolve) => {
          activePromptCancel = resolve
        })
        activePromptCancel = null
        write({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'cancelled' } })
        return
      }

      if (text.includes('NEEDS_PERMISSION')) {
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId,
            update: {
              sessionUpdate: 'agent_thought_chunk',
              content: { type: 'text', text: 'Planning tool call' },
            },
          },
        })
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId,
            update: {
              sessionUpdate: 'plan',
              entries: [{ content: 'Run workspace check', status: 'in_progress' }],
            },
          },
        })
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId,
            update: {
              sessionUpdate: 'tool_call',
              toolCallId: 'call-1',
              title: 'Run tests',
              kind: 'execute',
              status: 'pending',
              locations: [{ path: 'package.json', line: 1 }],
              rawInput: { cmd: 'pnpm test' },
            },
          },
        })
        const decision = await requestClient('session/request_permission', {
          sessionId,
          toolCall: {
            toolCallId: 'call-1',
            title: 'Run tests',
            kind: 'execute',
            content: [
              {
                type: 'diff',
                path: 'src/demo.ts',
                oldText: 'export const v = 1\\n',
                newText: 'export const v = 2\\n',
              },
            ],
          },
          options: [
            { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
            { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
            { optionId: 'reject-always', name: 'Always reject', kind: 'reject_always' },
          ],
        })
        const selected = decision?.outcome?.outcome === 'selected' ? decision.outcome.optionId : 'cancelled'
        const allowed = selected === 'allow-once' || selected === 'allow-always'
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId,
            update: {
              sessionUpdate: 'tool_call_update',
              toolCallId: 'call-1',
              status: allowed ? 'completed' : 'failed',
              content: [{ type: 'content', content: { type: 'text', text: 'decision=' + selected } }],
            },
          },
        })
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId,
            update: {
              sessionUpdate: 'agent_message_chunk',
              content: { type: 'text', text: 'Tool result: ' + selected },
            },
          },
        })
        write({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } })
        return
      }

      const state = sessions.get(sessionId)
      const suffix = state?.turns?.includes('replayed') ? ' [loaded]' : ''
      const cfgTag = text.includes('CONFIG_CHECK') ? ' ' + JSON.stringify(state?.config ?? {}) : ''
      const mcpTag = text.includes('MCP_CHECK')
        ? ' ' + JSON.stringify(state?.mcpServers ?? [])
        : ''
      write({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'Echo: ' + text + suffix + cfgTag + mcpTag },
          },
        },
      })
      write({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } })
    })()
  }
})
`,
  )
  return script
}

test(
  'resolveExecutableForSpawn unwraps Windows Node .cmd shims without a shell',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const dir = await tempDirectory(t, 'ashore-spawn-shim-')
    const entry = join(dir, 'entry.mjs')
    const shim = join(dir, 'fake-cli.cmd')
    await writeFile(entry, 'console.log("ok")\n')
    await writeFile(shim, `@ECHO OFF\r\n"%~dp0\\node.exe" "%~dp0\\entry.mjs" %*\r\n`)

    const resolved = await resolveExecutableForSpawn(shim, ['--flag'], {
      env: { Path: process.env.Path },
    })
    assert.equal(resolved.via, 'node_shim')
    assert.match(resolved.command, /node\.exe$/i)
    assert.deepEqual(resolved.args, [entry, '--flag'])

    const unsafeCmd = join(dir, 'unsafe.cmd')
    await writeFile(unsafeCmd, '@ECHO OFF\r\necho hello && whoami\r\n')
    await assert.rejects(() => resolveExecutableForSpawn(unsafeCmd, []), /不支持直接启动批处理脚本/)
  },
)

test('AcpManager and AcpEngine handle handshake, env isolation, permissions, cancel, and session/load replay suppression', async (t) => {
  let manager
  const dir = await tempDirectory(t, 'ashore-acp-runtime-', () => manager?.close())
  const script = await writeFakeAcpAgent(dir)
  const prevToken = process.env.APP_API_TOKEN
  process.env.APP_API_TOKEN = 'secret-host-api-token'
  t.after(() => {
    if (prevToken === undefined) delete process.env.APP_API_TOKEN
    else process.env.APP_API_TOKEN = prevToken
  })

  const profile = {
    id: 'profile-fake',
    name: 'Fake ACP',
    preset: 'custom',
    enabled: true,
    command: process.execPath,
    args: [script],
    env: { ACP_CUSTOM_FLAG: 'enabled-42' },
    timeoutMs: 15_000,
  }

  const persistedConfigEvents = []
  manager = await createAcpManager({
    onProfileConfigOptions: (profileId, options) => {
      persistedConfigEvents.push({ profileId, options })
    },
  })

  // 1. Handshake probe (includes best-effort session/new configOptions & mcpCapabilities discovery)
  const caps = await manager.testProfile(profile, dir)
  assert.equal(caps.protocolVersion, 1)
  assert.equal(caps.loadSession, true)
  assert.equal(caps.supportsImages, true)
  assert.deepEqual(caps.mcpCapabilities, { stdio: true, http: false })
  assert.equal(caps.agentName, 'fake-acp')
  assert.equal(caps.agentVersion, '1.2.3')
  assert.equal(caps.configOptions?.length, 2)
  assert.equal(caps.configOptions?.[0].id, 'model')
  assert.equal(caps.configOptions?.[0].currentValue, 'model-default')

  const engine = manager.createEngine({
    resolveProfile: (id) => (id === profile.id ? profile : undefined),
    cachedConfigOptions: (id) => (id === profile.id ? caps.configOptions : undefined),
  })
  assert.equal((await engine.meta()).engine, 'acp')

  // 2. Environment isolation & session binding
  let boundSessionId
  let envOutput = ''
  const envRun = await engine.run({
    conversationId: 'conv-env',
    message: 'ENV_CHECK',
    signal: new AbortController().signal,
    acp: {
      profileId: profile.id,
      onSessionBound: (sid) => {
        boundSessionId = sid
      },
    },
    agent: {
      workspaceRoot: dir,
      executionMode: 'auto_edit',
      onToolEvent: () => {},
    },
    onDelta: (delta) => {
      envOutput += delta
    },
  })
  assert.ok(boundSessionId)
  const envPayload = JSON.parse(envRun.text)
  assert.equal(envPayload.custom, 'enabled-42')
  assert.equal(envPayload.leaked, null)
  assert.equal(envOutput, envRun.text)

  // 3. Thinking, plan process note, tool call & approval (approve + reject + full_auto)
  const events = []
  const notes = []
  let thinking = ''
  const approvedRun = await engine.run({
    conversationId: 'conv-perm-approve',
    message: 'NEEDS_PERMISSION',
    signal: new AbortController().signal,
    acp: { profileId: profile.id },
    agent: {
      workspaceRoot: dir,
      executionMode: 'auto_edit',
      onToolEvent: (ev) => events.push(ev),
      requestApproval: async (approval) => {
        assert.equal(approval.tool, 'acp_tool')
        assert.equal(approval.acp.title, 'Run tests')
        assert.equal(approval.options?.length, 4)
        assert.match(approval.diff ?? '', /^--- a\/src\/demo\.ts/m)
        assert.match(approval.diff ?? '', /\+export const v = 2/)
        return { approved: true, optionId: 'allow-always' }
      },
    },
    onDelta: () => {},
    onThinkingDelta: (delta) => {
      thinking += delta
    },
    onProcessNote: (note) => notes.push(note),
  })
  assert.equal(approvedRun.text, 'Tool result: allow-always')
  assert.equal(thinking, 'Planning tool call')
  assert.equal(notes.length, 1)
  assert.match(notes[0].text, /Run workspace check/)
  assert.equal(events.filter((e) => e.type === 'started').length, 1)
  const finishedEvent = events.find((e) => e.type === 'finished' && e.status === 'completed')
  assert.ok(finishedEvent)
  assert.match(finishedEvent.appliedDiff ?? '', /\+export const v = 2/)

  // 3b. Session option overrides on session/new, MCP passthrough filtering, and engine control-plane option updates
  let configSessionId
  const cfgRun = await engine.run({
    conversationId: 'conv-cfg',
    message: 'CONFIG_CHECK MCP_CHECK',
    signal: new AbortController().signal,
    acp: {
      profileId: profile.id,
      sessionOptions: { model: 'model-fast', mode: 'plan' },
      mcpServers: [
        {
          name: 'local-fs',
          transport: {
            type: 'stdio',
            command: 'node',
            args: ['mcp.js'],
            env: { TOKEN: 'secret-1' },
          },
        },
        {
          name: 'remote-http',
          transport: {
            type: 'http',
            url: 'https://example.invalid/mcp',
            headers: { Authorization: 'Bearer secret-2' },
          },
        },
      ],
      onSessionBound: (sid) => {
        configSessionId = sid
      },
    },
    agent: { workspaceRoot: dir, executionMode: 'auto_edit', onToolEvent: () => {} },
    onDelta: () => {},
  })
  assert.match(cfgRun.text, /"model":"model-fast"/)
  assert.match(cfgRun.text, /"mode":"plan"/)
  // Stdio MCP is forwarded in ACP v1 format; HTTP MCP is filtered out because fake agent declared http: false
  assert.match(cfgRun.text, /"name":"local-fs"/)
  assert.match(cfgRun.text, /\{"name":"TOKEN","value":"secret-1"\}/)
  assert.equal(cfgRun.text.includes('remote-http'), false)
  assert.ok(
    persistedConfigEvents.some(
      (entry) =>
        entry.profileId === profile.id &&
        entry.options.find((o) => o.id === 'model')?.currentValue === 'model-fast',
    ),
  )

  const sessionCtx = {
    agentId: toAcpAgentId(profile.id),
    workspaceRoot: dir,
    externalSessionId: configSessionId,
  }
  const updatedLive = await engine.setSessionOption(sessionCtx, 'mode', 'default')
  assert.equal(updatedLive?.find((o) => o.id === 'mode')?.currentValue, 'default')
  assert.equal(
    engine.getSessionOptions(sessionCtx)?.find((o) => o.id === 'mode')?.currentValue,
    'default',
  )

  const rejectedEvents = []
  const rejectedRun = await engine.run({
    conversationId: 'conv-perm-reject',
    message: 'NEEDS_PERMISSION',
    signal: new AbortController().signal,
    acp: { profileId: profile.id },
    agent: {
      workspaceRoot: dir,
      executionMode: 'auto_edit',
      onToolEvent: (ev) => rejectedEvents.push(ev),
      requestApproval: async () => false,
    },
    onDelta: () => {},
  })
  assert.equal(rejectedRun.text, 'Tool result: reject-once')
  // Rejected call must not emit a subsequent failed finish that would clobber 'rejected' status.
  assert.equal(
    rejectedEvents.some((e) => e.type === 'finished'),
    false,
  )

  // Without a requestApproval handler, the engine falls back to selecting the default allow option.
  const autoFallbackRun = await engine.run({
    conversationId: 'conv-perm-auto',
    message: 'NEEDS_PERMISSION',
    signal: new AbortController().signal,
    acp: { profileId: profile.id },
    agent: {
      workspaceRoot: dir,
      executionMode: 'full_auto',
      onToolEvent: () => {},
    },
    onDelta: () => {},
  })
  assert.equal(autoFallbackRun.text, 'Tool result: allow-once')

  // 4. Disconnect forces fresh process, then session/load resumes and suppresses replayed history
  await manager.disconnectProfile(profile.id)
  let resumedDeltas = ''
  const resumedRun = await engine.run({
    conversationId: 'conv-env',
    message: 'after-restart',
    expectExistingContext: true,
    signal: new AbortController().signal,
    acp: {
      profileId: profile.id,
      externalSessionId: boundSessionId,
    },
    agent: {
      workspaceRoot: dir,
      executionMode: 'auto_edit',
      onToolEvent: () => {},
    },
    onDelta: (delta) => {
      resumedDeltas += delta
    },
  })
  assert.equal(resumedRun.text, 'Echo: after-restart [loaded]')
  assert.equal(resumedDeltas.includes('REPLAYED_HISTORY'), false)

  // 5. Cancellation sends session/cancel, discards unpromoted draft, and settles cleanly
  const abortController = new AbortController()
  const cancelTimer = setTimeout(() => abortController.abort(), 80)
  t.after(() => clearTimeout(cancelTimer))
  let cancelledDeltas = ''
  const cancelledDrafts = []
  const cancelledRun = await engine.run({
    conversationId: 'conv-cancel',
    message: 'CANCEL_ME WITH_DRAFT',
    signal: abortController.signal,
    acp: { profileId: profile.id },
    agent: {
      workspaceRoot: dir,
      executionMode: 'auto_edit',
      onToolEvent: () => {},
    },
    onDelta: (delta) => {
      cancelledDeltas += delta
    },
    onProcessNoteDelta: (delta, meta) => {
      cancelledDrafts.push({ delta, entryId: meta.entryId })
    },
  })
  assert.equal(cancelledRun.text, '')
  assert.equal(cancelledDeltas, '')
  assert.ok(cancelledDrafts.length >= 1)
})

test('AcpRunEventMapper streams process note drafts, promotes in-place, suppresses agy progress tools, and normalizes metadata', () => {
  const workspaceRoot = process.platform === 'win32' ? 'E:\\workspace\\demo' : '/tmp/demo'
  const urlPath =
    process.platform === 'win32' ? '/E:/workspace/demo/src/app.ts' : '/tmp/demo/src/app.ts'
  const draftEvents = []
  const notes = []
  const toolEvents = []
  const deltas = []
  const thinkings = []

  const mapper = new AcpRunEventMapper(
    { id: 'prof-agy', name: 'Antigravity (agy)' },
    {
      conversationId: 'conv-agy',
      message: 'fix app',
      signal: new AbortController().signal,
      onDelta: (delta) => deltas.push(delta),
      onThinkingDelta: (delta, meta) => thinkings.push({ delta, entryId: meta?.entryId }),
      onProcessNoteDelta: (delta, meta) => draftEvents.push({ delta, entryId: meta.entryId }),
      onProcessNote: (note) => notes.push(note),
      agent: {
        workspaceRoot,
        executionMode: 'full_auto',
        onToolEvent: (ev) => toolEvents.push(ev),
      },
    },
  )

  // Step 1: thought -> streamed narration with leading newlines & file:// link -> update_steps (suppressed) -> read_file
  mapper.handleUpdate({
    sessionUpdate: 'agent_thought_chunk',
    content: { type: 'text', text: 'Plan: read app.ts first' },
  })
  mapper.handleUpdate({
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: '\n\n' },
  })
  mapper.handleUpdate({
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: '先读取 [app.ts](file:///E:/workspace/demo/src/app.ts) ' },
  })
  mapper.handleUpdate({
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: '确认现有逻辑。' },
  })
  assert.equal(deltas.length, 0)
  assert.equal(draftEvents.length, 2)
  assert.equal(draftEvents[0].entryId, draftEvents[1].entryId)
  const firstDraftId = draftEvents[0].entryId

  mapper.handleUpdate({
    sessionUpdate: 'tool_call',
    toolCallId: 'steps-1',
    name: 'update_steps',
    kind: 'other',
    title: 'Run update_steps',
    args: { steps: [{ title: '读取文件', status: 'in_progress' }] },
  })
  mapper.handleUpdate({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'steps-1',
    status: 'completed',
    rawOutput: {},
  })
  assert.equal(toolEvents.length, 0)
  assert.equal(notes.length, 1)
  assert.equal(notes[0].id, firstDraftId)
  assert.equal(notes[0].text, '先读取 app.ts 确认现有逻辑。')

  mapper.handleUpdate({
    sessionUpdate: 'tool_call',
    toolCallId: 'read-1',
    name: 'read_file',
    kind: 'read',
    title: `File ${urlPath}`,
    locations: [{ path: urlPath, line: 1 }],
    args: { Path: urlPath },
  })
  mapper.handleUpdate({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'read-1',
    status: 'completed',
    content: [{ type: 'content', content: { type: 'text', text: 'export const v = 1\n' } }],
    rawOutput: { output: 'export const v = 1\n' },
  })

  // Step 2: update_focus without preceding narration creates deduplicated fallback ProcessNote
  mapper.handleUpdate({
    sessionUpdate: 'tool_call',
    toolCallId: 'focus-1',
    name: 'update_focus',
    kind: 'other',
    args: { focus: '修改代码并运行测试' },
  })
  mapper.handleUpdate({
    sessionUpdate: 'tool_call',
    toolCallId: 'focus-2',
    name: 'update_focus',
    kind: 'other',
    args: { focus: '修改代码并运行测试' },
  })
  assert.equal(notes.length, 2)
  assert.equal(notes[1].text, '修改代码并运行测试')

  // Step 3: edit_file with /E:/... diff path & empty rawOutput + run_command with duplicate output & exit_code + cancelled tool
  mapper.handleUpdate({
    sessionUpdate: 'tool_call',
    toolCallId: 'edit-1',
    name: 'edit_file',
    kind: 'edit',
    title: `Edit ${urlPath}`,
  })
  mapper.handleUpdate({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'edit-1',
    status: 'completed',
    content: [
      {
        type: 'diff',
        path: urlPath,
        oldText: 'export const v = 1\n',
        newText: 'export const v = 2\n',
      },
    ],
    rawOutput: {},
  })

  mapper.handleUpdate({
    sessionUpdate: 'tool_call',
    toolCallId: 'cmd-1',
    name: 'run_command',
    kind: 'execute',
    title: 'pnpm test',
    args: { CommandLine: 'pnpm test' },
  })
  mapper.handleUpdate({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'cmd-1',
    status: 'completed',
    content: [{ type: 'content', content: { type: 'text', text: 'PASS 10 tests' } }],
    rawOutput: { output: 'PASS 10 tests', exit_code: 0 },
  })

  mapper.handleUpdate({
    sessionUpdate: 'tool_call',
    toolCallId: 'cmd-2',
    name: 'run_command',
    kind: 'execute',
    title: 'cancelled cmd',
  })
  mapper.handleUpdate({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'cmd-2',
    status: 'cancelled',
  })

  // Background wait narration flushed when wakeup thought arrives, then clean final reply
  mapper.handleUpdate({
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: '命令正在后台运行，等待完成。' },
  })
  const waitDraftId = draftEvents.at(-1).entryId
  mapper.handleUpdate({
    sessionUpdate: 'agent_thought_chunk',
    content: { type: 'text', text: 'Command finished, write summary' },
  })
  assert.equal(notes.at(-1).id, waitDraftId)
  assert.equal(notes.at(-1).text, '命令正在后台运行，等待完成。')

  mapper.handleUpdate({
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: '\n\n已完成修改，测试全部通过。' },
  })
  assert.equal(deltas.length, 0)
  mapper.commitFinalMessage()

  assert.deepEqual(deltas, ['已完成修改，测试全部通过。'])
  assert.equal(mapper.result().text, '已完成修改，测试全部通过。')
  assert.equal(thinkings.length, 2)

  const readFinished = toolEvents.find((ev) => ev.type === 'finished' && ev.callId === 'read-1')
  assert.equal(readFinished.acp.toolName, 'read_file')
  assert.equal(readFinished.acp.title, 'File src/app.ts')
  assert.deepEqual(readFinished.acp.locations, ['src/app.ts:1'])
  assert.equal(readFinished.output, 'export const v = 1')

  const editFinished = toolEvents.find((ev) => ev.type === 'finished' && ev.callId === 'edit-1')
  assert.equal(editFinished.output, undefined)
  assert.match(editFinished.appliedDiff ?? '', /^--- a\/src\/app\.ts/m)

  const cmdFinished = toolEvents.find((ev) => ev.type === 'finished' && ev.callId === 'cmd-1')
  assert.equal(cmdFinished.summary, '退出码 0')
  assert.equal(cmdFinished.output, 'PASS 10 tests')

  const cancelledFinished = toolEvents.find((ev) => ev.type === 'finished' && ev.callId === 'cmd-2')
  assert.equal(cancelledFinished.status, 'interrupted')
  assert.equal(cancelledFinished.summary, '已取消')
})

test('parseSessionConfigOptions supports grouped choices and legacy models/modes fallback', () => {
  const grouped = parseSessionConfigOptions({
    configOptions: [
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue: 'b',
        options: [
          { group: 'G1', name: 'G1', options: [{ value: 'a', name: 'A' }] },
          { group: 'G2', name: 'G2', options: [{ value: 'b', name: 'B', description: 'Fast' }] },
        ],
      },
    ],
  })
  assert.equal(grouped?.length, 1)
  assert.equal(grouped?.[0].currentValue, 'b')
  assert.deepEqual(
    grouped?.[0].options.map((o) => o.value),
    ['a', 'b'],
  )

  const legacy = parseSessionConfigOptions({
    models: {
      currentModelId: 'm2',
      availableModels: [
        { modelId: 'm1', name: 'Model 1' },
        { modelId: 'm2', name: 'Model 2' },
      ],
    },
    modes: {
      currentModeId: 'plan',
      availableModes: [
        { id: 'default', name: 'Default' },
        { id: 'plan', name: 'Plan' },
      ],
    },
  })
  assert.equal(legacy?.length, 2)
  assert.equal(legacy?.[0].id, 'model')
  assert.equal(legacy?.[0].currentValue, 'm2')
  assert.equal(legacy?.[1].id, 'mode')
  assert.equal(legacy?.[1].currentValue, 'plan')
})

test('extractDiffFromContent formats create/edit patches, normalizes workspace paths, and truncates past 16 KiB', () => {
  const root = resolve('/tmp/ws-acp-diff')
  const created = extractDiffFromContent(
    [
      {
        type: 'diff',
        path: join(root, 'src', 'new.ts'),
        oldText: null,
        newText: 'export const x = 1\n',
      },
    ],
    root,
  )
  assert.equal(created?.truncated, false)
  assert.match(created?.diff ?? '', /^--- \/dev\/null\n\+\+\+ b\/src\/new\.ts/m)
  assert.match(created?.diff ?? '', /\+export const x = 1/)

  const huge = extractDiffFromContent(
    [
      {
        type: 'diff',
        path: 'big.txt',
        oldText: 'a\n',
        newText: 'line-content-1234567890\n'.repeat(1200),
      },
    ],
    root,
  )
  assert.equal(huge?.truncated, true)
  assert.ok(Buffer.byteLength(huge?.diff ?? '', 'utf8') <= 16_384)
  assert.match(huge?.diff ?? '', /补丁预览已截断/)
})

test('AcpEngine classifies -32000 auth error as acp_auth_required', async (t) => {
  let manager
  const dir = await tempDirectory(t, 'ashore-acp-auth-', () => manager?.close())
  const script = await writeFakeAcpAgent(dir)
  manager = await createAcpManager()
  const authProfile = {
    id: 'profile-auth-fail',
    name: 'Auth Fail ACP',
    preset: 'custom',
    enabled: true,
    command: process.execPath,
    args: [script],
    env: { FAKE_FAIL_AUTH: '1' },
    timeoutMs: 15_000,
  }
  const authEngine = manager.createEngine({
    resolveProfile: (id) => (id === authProfile.id ? authProfile : undefined),
  })
  await assert.rejects(
    () =>
      authEngine.run({
        conversationId: 'conv-auth',
        message: 'hello',
        signal: new AbortController().signal,
        acp: { profileId: authProfile.id },
        agent: {
          workspaceRoot: dir,
          executionMode: 'auto_edit',
          onToolEvent: () => {},
        },
        onDelta: () => {},
      }),
    (error) => error instanceof AcpRuntimeError && error.code === 'acp_auth_required',
  )
})
