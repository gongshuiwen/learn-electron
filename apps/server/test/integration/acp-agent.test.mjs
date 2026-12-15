import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { events, integrationServer } from '../helpers/server.mjs'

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

async function createFakeAcpScript(directory) {
  const script = join(directory, 'acp-integration-fixture.mjs')
  await writeFile(
    script,
    `
import { createInterface } from 'node:readline'

const rl = createInterface({ input: process.stdin })
const write = (msg) => process.stdout.write(JSON.stringify(msg) + '\\n')
const pending = new Map()
const loadedSessions = new Set()
const sessionConfigs = new Map()
const sessionMcpServers = new Map()
let nextId = 1

function buildConfigOptions(sessionId) {
  const cfg = sessionConfigs.get(sessionId) ?? { model: 'gpt-default', mode: 'agent' }
  return [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: cfg.model,
      options: [
        { value: 'gpt-default', name: 'GPT Default' },
        { value: 'gpt-alt', name: 'GPT Alt' },
      ],
    },
    {
      id: 'mode',
      name: 'Mode',
      category: 'mode',
      type: 'select',
      currentValue: cfg.mode,
      options: [
        { value: 'agent', name: 'Agent' },
        { value: 'plan', name: 'Plan' },
      ],
    },
  ]
}

function requestClient(method, params) {
  const id = 'srv-' + nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    write({ jsonrpc: '2.0', id, method, params })
  })
}

rl.on('line', (line) => {
  if (!line.trim()) return
  const req = JSON.parse(line)
  if (req.id !== undefined && !req.method) {
    const entry = pending.get(req.id)
    if (entry) {
      pending.delete(req.id)
      if (req.error) entry.reject(new Error(req.error.message))
      else entry.resolve(req.result)
    }
    return
  }

  if (req.method === 'initialize') {
    write({
      jsonrpc: '2.0',
      id: req.id,
      result: {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          promptCapabilities: { image: false, embeddedContext: true },
          mcpCapabilities: { http: false, sse: false },
        },
        agentInfo: { name: 'codex-fixture', version: '2.0.0' },
      },
    })
    return
  }

  if (req.method === 'session/new') {
    sessionConfigs.set('ext-sess-001', { model: 'gpt-default', mode: 'agent' })
    sessionMcpServers.set('ext-sess-001', req.params.mcpServers ?? [])
    write({
      jsonrpc: '2.0',
      id: req.id,
      result: { sessionId: 'ext-sess-001', configOptions: buildConfigOptions('ext-sess-001') },
    })
    return
  }

  if (req.method === 'session/load') {
    loadedSessions.add(req.params.sessionId)
    sessionConfigs.set(req.params.sessionId, { model: 'gpt-default', mode: 'agent' })
    sessionMcpServers.set(req.params.sessionId, req.params.mcpServers ?? [])
    write({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: req.params.sessionId,
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'STALE_REPLAY_IGNORED' },
        },
      },
    })
    write({
      jsonrpc: '2.0',
      id: req.id,
      result: { configOptions: buildConfigOptions(req.params.sessionId) },
    })
    return
  }

  if (req.method === 'session/set_config_option') {
    const { sessionId, configId, value } = req.params
    const cfg = sessionConfigs.get(sessionId) ?? { model: 'gpt-default', mode: 'agent' }
    cfg[configId] = value
    sessionConfigs.set(sessionId, cfg)
    write({
      jsonrpc: '2.0',
      id: req.id,
      result: { configOptions: buildConfigOptions(sessionId) },
    })
    return
  }

  if (req.method === 'session/prompt') {
    const { sessionId, prompt } = req.params
    const text = (prompt ?? [])
      .filter((item) => item.type === 'text')
      .map((item) => item.text)
      .join('\\n')

    void (async () => {
      if (text.includes('APPROVE_TOOL')) {
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId,
            update: {
              sessionUpdate: 'agent_thought_chunk',
              content: { type: 'text', text: 'Inspecting project' },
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
              content: {
                type: 'text',
                text: '\\n\\n即将检查 [README.md](file:///README.md) 并运行命令。',
              },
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
              entries: [{ content: 'Check workspace status', status: 'in_progress' }],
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
              toolCallId: 'tool-abc',
              title: 'Run git status',
              kind: 'execute',
              status: 'pending',
              locations: [{ path: 'README.md', line: 1 }],
              rawInput: { cmd: 'git status' },
            },
          },
        })
        const perm = await requestClient('session/request_permission', {
          sessionId,
          toolCall: {
            toolCallId: 'tool-abc',
            title: 'Run git status',
            kind: 'execute',
            content: [
              {
                type: 'diff',
                path: 'README.md',
                oldText: '# Ashore\\n',
                newText: '# Ashore Updated\\n',
              },
            ],
          },
          options: [
            { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
            { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
          ],
        })
        const optionId = perm?.outcome?.optionId ?? 'cancelled'
        const ok = optionId === 'allow' || optionId === 'allow-always'
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId,
            update: {
              sessionUpdate: 'tool_call_update',
              toolCallId: 'tool-abc',
              status: ok ? 'completed' : 'failed',
              content: [{ type: 'content', content: { type: 'text', text: 'stdout: clean tree' } }],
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
              content: { type: 'text', text: 'Done via ' + optionId },
            },
          },
        })
        write({ jsonrpc: '2.0', id: req.id, result: { stopReason: 'end_turn' } })
        return
      }

      const reloadedTag = loadedSessions.has(sessionId) ? ' [resumed]' : ''
      const cfg = sessionConfigs.get(sessionId) ?? {}
      const cfgTag = ' [model=' + (cfg.model ?? '') + ',mode=' + (cfg.mode ?? '') + ']'
      const mcpNames = (sessionMcpServers.get(sessionId) ?? []).map((entry) => entry.name)
      const mcpTag = mcpNames.length ? ' [mcp=' + mcpNames.join(',') + ']' : ''
      write({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'Reply: ' + text + reloadedTag + cfgTag + mcpTag },
          },
        },
      })
      write({ jsonrpc: '2.0', id: req.id, result: { stopReason: 'end_turn' } })
    })()
  }
})
`,
  )
  return script
}

test('ACP end-to-end HTTP/SSE loop: configure, probe, approve tool, persist SQLite v21 session, and resume via session/load after restart', async (t) => {
  let server
  const workspaceParent = await tempDirectory(t, 'ashore-acp-ws-', () => server?.close())
  const projectDir = join(workspaceParent, 'workspace')
  await mkdir(projectDir, { recursive: true })
  const script = await createFakeAcpScript(workspaceParent)

  const dataParent = await tempDirectory(t, 'ashore-acp-data-', () => server?.close())
  const dataDir = join(dataParent, 'agent')
  server = await integrationServer(t, { dataDir, desktop: true })

  // 1. Capabilities and initial ACP state
  const meta = await server.json('/meta')
  assert.equal(meta.engine, 'pi')
  assert.equal(meta.capabilities.acp, true)

  const initialAcp = await server.json('/acp-agents')
  assert.deepEqual(initialAcp, { enabled: true, profiles: [] })

  // 2. Create ACP profile and probe capabilities
  const createdState = await server.json('/acp-agents', 'POST', {
    name: 'Fixture Codex',
    preset: 'codex',
    command: process.execPath,
    args: [script],
    env: { DEMO_VAR: 'secret-demo' },
  })
  assert.equal(createdState.profiles.length, 1)
  const profileId = createdState.profiles[0].id
  assert.equal(createdState.profiles[0].hasEnv, true)
  assert.deepEqual(createdState.profiles[0].envKeys, ['DEMO_VAR'])

  const tested = await server.json(`/acp-agents/${profileId}/test`, 'POST')
  assert.equal(tested.agentName, 'codex-fixture')
  assert.equal(tested.agentVersion, '2.0.0')
  assert.equal(tested.supportsLoadSession, true)
  assert.equal(tested.supportsImages, false)
  assert.equal(tested.supportsMcpHttp, false)
  assert.equal(tested.configOptions?.length, 2)
  assert.equal(tested.configOptions?.[0].id, 'model')

  // Register a Stdio MCP server + an HTTP MCP server to verify lightweight MCP passthrough & HTTP capability filtering
  const mcpCreated = await server.json('/mcp-servers', 'POST', {
    name: 'LocalStdio',
    transport: {
      type: 'stdio',
      command: process.execPath,
      args: ['-e', 'process.exit(0)'],
      env: { MCP_SECRET: 's1' },
    },
  })
  const stdioMcpId = mcpCreated.servers[0].id
  const mcpHttpCreated = await server.json('/mcp-servers', 'POST', {
    name: 'RemoteHttp',
    transport: {
      type: 'http',
      url: 'https://example.invalid/mcp',
    },
  })
  const httpMcpId = mcpHttpCreated.servers.find((s) => s.name === 'RemoteHttp').id

  const agentId = `acp:${profileId}`

  // 3. Enforce workspace requirement, model mutual exclusion, and project defaultAgentId
  const noProject = await server.request('/conversations', 'POST', { agentId })
  assert.equal(noProject.status, 400)

  const projectId = await server.createProject(projectDir)
  const updatedProject = await server.json(`/projects/${projectId}`, 'PATCH', {
    defaultAgentId: agentId,
  })
  assert.equal(updatedProject.defaultAgentId, agentId)

  const bothModelAndAcp = await server.request('/conversations', 'POST', {
    projectId,
    agentId,
    selection: { instanceId: 'i1', modelId: 'm1' },
  })
  assert.equal(bothModelAndAcp.status, 400)

  // 4. First-turn ACP run with unified agentId, sessionOptions, mcpServerIds passthrough, multi-option approval + diff preview
  const firstRun = await server.json('/runs', 'POST', {
    projectId,
    agentId,
    sessionOptions: { model: 'gpt-alt' },
    mcpServerIds: [stdioMcpId, httpMcpId],
    executionMode: 'auto_edit',
    message: 'APPROVE_TOOL please',
    requestId: 'acp-first-0001',
  })
  assert.equal(firstRun.agentId, agentId)
  assert.deepEqual(firstRun.mcpServerIds, [stdioMcpId, httpMcpId])

  const streamResponse = await server.request(`/runs/${firstRun.id}/events`)
  let approved = false
  let sawThinking = false
  const draftEntryIds = []
  const promotedNotes = []
  let finalRunStatus
  for await (const event of events(streamResponse)) {
    if (event.type === 'message.thinking_delta') sawThinking = true
    if (event.type === 'message.process_note_delta') draftEntryIds.push(event.entryId)
    if (event.type === 'message.process_note') promotedNotes.push(event.entry)
    if (event.type === 'message.tools_updated' && !approved) {
      const pending = event.toolSteps.find(
        (step) => step.tool === 'acp_tool' && step.status === 'waiting_approval' && step.approval,
      )
      if (pending?.approval) {
        assert.equal(pending.approval.options?.length, 3)
        assert.match(pending.approval.diff ?? '', /\+# Ashore Updated/)
        // Unknown optionId must fail with 400 and leave the approval pending.
        const badOption = await server.request(`/runs/${firstRun.id}/approval`, 'POST', {
          approvalId: pending.approval.id,
          decision: 'approve',
          optionId: 'nonexistent-opt',
        })
        assert.equal(badOption.status, 400)
        // Busy ACP session must reject live option change with 409 and reject in-turn steer with 400.
        const busyCfg = await server.request(
          `/conversations/${firstRun.conversationId}/options`,
          'PUT',
          { optionId: 'mode', value: 'plan' },
        )
        assert.equal(busyCfg.status, 409)
        const acpSteer = await server.request(`/runs/${firstRun.id}/steers`, 'POST', {
          text: 'try steering acp',
          requestId: 'acp-steer-unsupported',
          mode: 'auto',
        })
        assert.equal(acpSteer.status, 400)

        approved = true
        const decideRes = await server.request(`/runs/${firstRun.id}/approval`, 'POST', {
          approvalId: pending.approval.id,
          decision: 'approve',
          optionId: 'allow-always',
        })
        assert.equal(decideRes.status, 204)
      }
    }
    if (event.type === 'run.updated' && event.run.status === 'completed') {
      finalRunStatus = event.run.status
      break
    }
  }
  assert.equal(approved, true)
  assert.equal(sawThinking, true)
  assert.ok(draftEntryIds.length >= 1)
  assert.ok(
    promotedNotes.some(
      (entry) => entry.id === draftEntryIds[0] && entry.text === '即将检查 README.md 并运行命令。',
    ),
  )
  assert.equal(finalRunStatus, 'completed')

  const snapshot1 = await server.json(`/conversations/${firstRun.conversationId}`)
  assert.equal(snapshot1.conversation.agentId, agentId)
  assert.equal(snapshot1.conversation.externalSessionId, 'ext-sess-001')
  assert.deepEqual(snapshot1.conversation.sessionOptions, { model: 'gpt-alt' })
  assert.deepEqual(snapshot1.conversation.mcpServerIds, [stdioMcpId, httpMcpId])
  assert.equal(snapshot1.model, undefined)
  assert.equal(snapshot1.session.agent.id, agentId)
  assert.equal(snapshot1.session.agent.kind, 'acp')
  assert.equal(snapshot1.session.agent.preset, 'codex')
  assert.equal(snapshot1.session.ready, true)
  assert.equal(snapshot1.session.capabilities.approvalModel, 'approval_gate')
  assert.equal(snapshot1.session.capabilities.supportsMcp, true)
  assert.equal(snapshot1.session.capabilities.supportsMcpHttp, false)
  assert.equal(snapshot1.session.options?.find((o) => o.id === 'model')?.currentValue, 'gpt-alt')
  const assistant1 = snapshot1.messages.at(-1)
  assert.equal(assistant1.content, 'Done via allow-always')
  assert.equal(assistant1.toolSteps[0].tool, 'acp_tool')
  assert.equal(assistant1.toolSteps[0].status, 'completed')
  assert.match(assistant1.toolSteps[0].output, /clean tree/)
  assert.match(assistant1.toolSteps[0].appliedDiff ?? '', /\+# Ashore Updated/)

  // 5. Switch session option live via PUT /conversations/:id/options
  const updatedCfgSnap = await server.json(
    `/conversations/${firstRun.conversationId}/options`,
    'PUT',
    { optionId: 'mode', value: 'plan' },
  )
  assert.deepEqual(updatedCfgSnap.conversation.sessionOptions, { model: 'gpt-alt', mode: 'plan' })
  assert.equal(updatedCfgSnap.session.options?.find((o) => o.id === 'mode')?.currentValue, 'plan')

  // Reject regenerate & built-in model selection on ACP conversation
  const regen = await server.request(`/runs/${firstRun.id}/regenerate`, 'POST', {
    requestId: 'acp-regen-0001',
  })
  assert.equal(regen.status, 409)

  const selectModel = await server.request(
    `/conversations/${firstRun.conversationId}/model`,
    'PUT',
    {
      instanceId: 'i1',
      modelId: 'm1',
    },
  )
  assert.equal(selectModel.status, 409)

  // 6. Restart server -> persisted externalSessionId, sessionOptions & Stdio MCP passthrough re-apply via session/load
  await server.reopen()
  const secondRun = await server.json(`/conversations/${firstRun.conversationId}/runs`, 'POST', {
    message: 'continue after restart',
    requestId: 'acp-second-0001',
  })
  const stream2 = await server.request(`/runs/${secondRun.id}/events`)
  for await (const event of events(stream2)) {
    if (event.type === 'run.updated' && event.run.status === 'completed') break
  }
  const snapshot2 = await server.json(`/conversations/${firstRun.conversationId}`)
  const assistant2 = snapshot2.messages.at(-1)
  assert.equal(
    assistant2.content,
    'Reply: continue after restart [resumed] [model=gpt-alt,mode=plan] [mcp=LocalStdio]',
  )
  assert.equal(assistant2.content.includes('RemoteHttp'), false)
  assert.equal(assistant2.content.includes('STALE_REPLAY_IGNORED'), false)

  // 6b. Switch conversation to full_auto -> RunExecutor auto-approves ACP tool calls without waiting for approval
  await server.json(`/conversations/${firstRun.conversationId}`, 'PATCH', {
    executionMode: 'full_auto',
  })
  const autoRun = await server.json(`/conversations/${firstRun.conversationId}/runs`, 'POST', {
    message: 'APPROVE_TOOL automatically',
    requestId: 'acp-auto-0001',
  })
  const autoStream = await server.request(`/runs/${autoRun.id}/events`)
  let sawPendingInFullAuto = false
  for await (const event of events(autoStream)) {
    if (
      event.type === 'message.tools_updated' &&
      event.toolSteps.some((step) => step.status === 'waiting_approval')
    ) {
      sawPendingInFullAuto = true
    }
    if (event.type === 'run.updated' && event.run.status === 'completed') break
  }
  assert.equal(sawPendingInFullAuto, false)
  const autoSnap = await server.json(`/conversations/${firstRun.conversationId}`)
  assert.equal(autoSnap.messages.at(-1).content, 'Done via allow')

  // 7. Remove profile cleanly and verify project defaultAgentId reference is automatically cleared
  const afterDelete = await server.json(`/acp-agents/${profileId}`, 'DELETE')
  assert.deepEqual(afterDelete.profiles, [])
  const projectsAfterDelete = await server.json('/projects')
  assert.equal(projectsAfterDelete.find((p) => p.id === projectId)?.defaultAgentId, undefined)
})

test('Standalone non-desktop server disables ACP by default', async (t) => {
  const server = await integrationServer(t, { desktop: false })
  const meta = await server.json('/meta')
  assert.equal(meta.capabilities.acp, undefined)
  const state = await server.json('/acp-agents')
  assert.equal(state.enabled, false)
  const createRes = await server.request('/acp-agents', 'POST', {
    name: 'Agy',
    preset: 'agy',
    command: 'agy',
    args: ['acp'],
  })
  assert.equal(createRes.status, 409)
})
