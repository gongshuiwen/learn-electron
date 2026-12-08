import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { loginHttpAccount, mockOpenAIOrigin, oauthFixture } from '../helpers/chatgpt.mjs'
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

async function createStdioMcpScript(directory) {
  const script = join(directory, 'mcp-stdio-fixture.mjs')
  await writeFile(
    script,
    `
import { createInterface } from 'node:readline'

const rl = createInterface({ input: process.stdin })
const write = (msg) => process.stdout.write(JSON.stringify(msg) + '\\n')

rl.on('line', (line) => {
  if (!line.trim()) return
  const req = JSON.parse(line)
  if (req.method === 'initialize') {
    write({
      jsonrpc: '2.0',
      id: req.id,
      result: {
        protocolVersion: req.params?.protocolVersion ?? '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'stdio-integration', version: '1.0.0' },
      },
    })
    return
  }
  if (req.method === 'notifications/initialized') return
  if (req.method === 'tools/list') {
    write({
      jsonrpc: '2.0',
      id: req.id,
      result: {
        tools: [
          {
            name: 'lookup_note',
            description: 'Lookup a note by key',
            inputSchema: {
              type: 'object',
              properties: { key: { type: 'string' } },
              required: ['key'],
            },
            annotations: { readOnlyHint: true },
          },
          {
            name: 'mutate_note',
            description: 'Mutate a note',
            inputSchema: {
              type: 'object',
              properties: { key: { type: 'string' } },
              required: ['key'],
            },
            annotations: { readOnlyHint: false, destructiveHint: true },
          },
        ],
      },
    })
    return
  }
  if (req.method === 'tools/call') {
    const key = req.params.arguments?.key ?? ''
    write({
      jsonrpc: '2.0',
      id: req.id,
      result: {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              pid: process.pid,
              key,
              flag: process.env.FIXTURE_SECRET ?? null,
              leaked: process.env.APP_API_TOKEN ?? null,
            }),
          },
        ],
      },
    })
  }
})
`,
  )
  return script
}

async function startHttpMcpServer(t) {
  let lastHeader = null
  const httpServer = createServer(async (req, res) => {
    lastHeader = req.headers['x-mcp-key'] ?? null
    if (req.method === 'DELETE') {
      res.writeHead(204).end()
      return
    }
    if (req.method === 'GET') {
      res.writeHead(405).end()
      return
    }
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const msg = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (msg.method === 'initialize') {
      res
        .writeHead(200, {
          'content-type': 'application/json',
          'mcp-session-id': 'http-mcp-session',
        })
        .end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              protocolVersion: msg.params?.protocolVersion ?? '2025-03-26',
              capabilities: { tools: {} },
              serverInfo: { name: 'http-integration', version: '1.0.0' },
            },
          }),
        )
      return
    }
    if (msg.method === 'notifications/initialized') {
      res.writeHead(202).end()
      return
    }
    if (msg.method === 'tools/list') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            tools: [
              {
                name: 'remote_echo',
                description: 'Echo over Streamable HTTP',
                inputSchema: {
                  type: 'object',
                  properties: { value: { type: 'string' } },
                  required: ['value'],
                },
                annotations: { readOnlyHint: true },
              },
            ],
          },
        }),
      )
      return
    }
    if (msg.method === 'tools/call') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            content: [{ type: 'text', text: `http:${msg.params.arguments?.value ?? ''}` }],
          },
        }),
      )
      return
    }
    res.writeHead(400).end()
  })
  await new Promise((resolveListen) => httpServer.listen(0, '127.0.0.1', resolveListen))
  t.after(() => new Promise((resolveClose) => httpServer.close(() => resolveClose())))
  const address = httpServer.address()
  return {
    url: `http://127.0.0.1:${address.port}/mcp`,
    getLastHeader: () => lastHeader,
  }
}

test(
  'standalone web ordinary conversations run Stdio & HTTP MCP tools with approval, busy guards, and regenerate protection',
  { timeout: 30_000 },
  async (t) => {
    let server
    const directory = await tempDirectory(t, 'ashore-mcp-web-', () => server?.close())
    const script = await createStdioMcpScript(directory)
    const httpMcp = await startHttpMcpServer(t)

    let toolCallsObserved = 0
    let lastToolOutput = null
    const remote = await oauthFixture(t, (input) => {
      if (!input.tools?.length) return
      const outputs = input.input.filter(({ type }) => type === 'function_call_output')
      if (outputs.length === 0) {
        toolCallsObserved++
        const stdioTool = input.tools.find(({ name }) => name.includes('lookup_note'))
        assert.ok(stdioTool, 'Expected lookup_note MCP tool to be declared')
        return { name: stdioTool.name, args: { key: 'alpha' } }
      }
      if (outputs.length === 1 && String(outputs[0].output).includes('拒绝')) {
        toolCallsObserved++
        const httpTool = input.tools.find(({ name }) => name.includes('remote_echo'))
        assert.ok(httpTool, 'Expected remote_echo MCP tool to be declared')
        return { name: httpTool.name, args: { value: 'from-http' } }
      }
      lastToolOutput = outputs.at(-1)
      return undefined
    })
    mockOpenAIOrigin(t, remote.issuer)
    server = await integrationServer(t, {
      dataDir: join(directory, 'data'),
      chatgptOAuth: remote.oauth,
      desktop: false,
    })

    async function expectStatus(path, method, body, status) {
      const response = await server.request(path, method, body)
      assert.equal(response.status, status, await response.clone().text())
      return response.status === 204 ? null : response.json()
    }

    // Standalone web reports tools=false (no local workspace) while mcp=true & mcpStdio=true.
    const meta = await server.json('/meta')
    assert.equal(meta.capabilities.tools, false)
    assert.equal(meta.capabilities.mcp, true)
    assert.equal(meta.capabilities.mcpStdio, true)

    const instanceId = await loginHttpAccount(server, remote)
    const target = { instanceId, modelId: remote.modelId }
    await server.json('/model', 'PUT', target)

    // Create Stdio MCP (always approve) and Streamable HTTP MCP (read_only_auto).
    const stdioCreated = await expectStatus(
      '/mcp-servers',
      'POST',
      {
        name: 'Local Notes',
        transport: {
          type: 'stdio',
          command: process.execPath,
          args: [script],
          env: { FIXTURE_SECRET: 'safe-value' },
        },
        approvalPolicy: 'always',
      },
      201,
    )
    const stdioId = stdioCreated.servers[0].id
    assert.equal(stdioCreated.servers[0].transport.hasEnv, true)
    assert.deepEqual(stdioCreated.servers[0].transport.envKeys, ['FIXTURE_SECRET'])
    assert.equal(JSON.stringify(stdioCreated).includes('safe-value'), false)

    const httpCreated = await expectStatus(
      '/mcp-servers',
      'POST',
      {
        name: 'Remote Echo',
        transport: {
          type: 'http',
          url: httpMcp.url,
          headers: { 'X-MCP-Key': 'http-secret-key' },
        },
        approvalPolicy: 'read_only_auto',
      },
      201,
    )
    const httpId = httpCreated.servers.find((item) => item.name === 'Remote Echo').id
    assert.equal(JSON.stringify(httpCreated).includes('http-secret-key'), false)

    // Explicit test populates cached tools.
    const testedStdio = await expectStatus(`/mcp-servers/${stdioId}/test`, 'POST', undefined, 200)
    assert.equal(testedStdio.status, 'connected')
    assert.deepEqual(testedStdio.tools.map(({ name }) => name).sort(), [
      'lookup_note',
      'mutate_note',
    ])

    // Start an ordinary conversation selecting both MCP servers.
    const run = await expectStatus(
      '/runs',
      'POST',
      {
        message: '调用 MCP 工具',
        requestId: 'mcp-ordinary-run-1',
        expectedTarget: target,
        mcpServerIds: [stdioId, httpId],
      },
      202,
    )
    assert.deepEqual(run.mcpServerIds, [stdioId, httpId])

    const stream = await server.request(`/runs/${run.id}/events`)
    let rejectedFirst = false
    for await (const event of events(stream)) {
      if (event.type === 'message.tools_updated') {
        const latestStep = event.toolSteps.at(-1)
        if (latestStep?.status === 'waiting_approval' && latestStep.approval && !rejectedFirst) {
          rejectedFirst = true
          assert.equal(latestStep.tool, 'mcp_tool')
          assert.equal(latestStep.approval.mcp.serverName, 'Local Notes')
          assert.equal(latestStep.approval.mcp.toolName, 'lookup_note')

          // Busy guard rejects modifying/deleting an in-use MCP server during an active run.
          const busyDelete = await expectStatus(`/mcp-servers/${stdioId}`, 'DELETE', undefined, 409)
          assert.equal(busyDelete.error.code, 'mcp_server_busy')

          // upgradeExecutionMode is forbidden for MCP approvals.
          const badUpgrade = await expectStatus(
            `/runs/${run.id}/approval`,
            'POST',
            {
              approvalId: latestStep.approval.id,
              decision: 'approve',
              upgradeExecutionMode: 'auto_edit',
            },
            422,
          )
          assert.equal(badUpgrade.error.code, 'execution_mode_unsupported')

          // Reject stdio call so the model falls back to the auto-approved read-only HTTP MCP tool.
          await expectStatus(
            `/runs/${run.id}/approval`,
            'POST',
            { approvalId: latestStep.approval.id, decision: 'reject' },
            204,
          )
        }
      }
    }

    assert.equal(rejectedFirst, true)
    assert.equal(toolCallsObserved, 2)
    assert.equal(httpMcp.getLastHeader(), 'http-secret-key')
    assert.ok(String(lastToolOutput?.output).includes('http:from-http'))

    const snapshot = await server.json(`/conversations/${run.conversationId}`)
    assert.equal(snapshot.run.status, 'completed')
    assert.deepEqual(snapshot.conversation.mcpServerIds, [stdioId, httpId])
    const steps = snapshot.messages.at(-1).toolSteps
    assert.equal(steps.length, 2)
    assert.equal(steps[0].tool, 'mcp_tool')
    assert.equal(steps[0].status, 'rejected')
    assert.equal(steps[1].tool, 'mcp_tool')
    assert.equal(steps[1].status, 'completed')
    assert.equal(steps[1].output, 'http:from-http')

    // Ordinary replies containing MCP tool steps cannot be regenerated.
    const regen = await expectStatus(
      `/runs/${run.id}/regenerate`,
      'POST',
      { requestId: 'mcp-regen-blocked', expectedTarget: target },
      409,
    )
    assert.equal(regen.error.code, 'reply_not_regenerable')

    // Stale expectedMcpServerIds is rejected with 409 mcp_selection_changed.
    const stale = await expectStatus(
      `/conversations/${run.conversationId}/runs`,
      'POST',
      {
        message: '续聊',
        requestId: 'mcp-stale-selection',
        expectedTarget: target,
        expectedMcpServerIds: [stdioId],
      },
      409,
    )
    assert.equal(stale.error.code, 'mcp_selection_changed')
  },
)

test(
  'desktop projects inherit default MCP selections into new conversations, filter read_only tools, and clean up references on delete',
  { timeout: 30_000 },
  async (t) => {
    let server
    const directory = await tempDirectory(t, 'ashore-mcp-project-', () => server?.close())
    const workspace = join(directory, 'repo')
    await mkdir(workspace)
    await writeFile(join(workspace, 'hello.txt'), 'workspace-content\n')
    const script = await createStdioMcpScript(directory)

    let declaredTools = []
    let stdioPid = null
    const remote = await oauthFixture(t, (input) => {
      if (!input.tools?.length) return
      declaredTools = input.tools.map(({ name }) => name)
      const outputs = input.input.filter(({ type }) => type === 'function_call_output')
      if (outputs.length === 0) {
        const lookup = input.tools.find(({ name }) => name.includes('lookup_note'))
        assert.ok(lookup, 'Expected read-only lookup_note MCP tool')
        return { name: lookup.name, args: { key: 'project-key' } }
      }
      const parsed = JSON.parse(String(outputs[0].output))
      stdioPid = parsed.pid
      return undefined
    })
    mockOpenAIOrigin(t, remote.issuer)
    server = await integrationServer(t, {
      dataDir: join(directory, 'profile', 'agent'),
      chatgptOAuth: remote.oauth,
      desktop: true,
    })

    const instanceId = await loginHttpAccount(server, remote)
    const target = { instanceId, modelId: remote.modelId }
    await server.json('/model', 'PUT', target)

    const projectId = await server.createProject(workspace)
    const createdMcp = await server.json('/mcp-servers', 'POST', {
      name: 'Project Stdio',
      transport: { type: 'stdio', command: process.execPath, args: [script] },
      approvalPolicy: 'read_only_auto',
    })
    const serverId = createdMcp.servers[0].id

    // Configure project-level default MCP selection.
    const updatedProject = await server.json(`/projects/${projectId}`, 'PATCH', {
      mcpServerIds: [serverId],
    })
    assert.deepEqual(updatedProject.mcpServerIds, [serverId])

    // New conversation omitting mcpServerIds inherits the project's default selection.
    const inherited = await server.json('/conversations', 'POST', {
      projectId,
      executionMode: 'read_only',
    })
    assert.deepEqual(inherited.mcpServerIds, [serverId])

    // Explicit empty array overrides project defaults.
    const overridden = await server.json('/conversations', 'POST', {
      projectId,
      mcpServerIds: [],
    })
    assert.equal(overridden.mcpServerIds, undefined)

    // In read_only mode, workspace read tools + readOnlyHint MCP tool are exposed, while destructive MCP tool is excluded.
    const run = await server.json(`/conversations/${inherited.id}/runs`, 'POST', {
      message: '查询项目笔记',
      requestId: 'mcp-project-readonly-1',
      expectedTarget: target,
    })
    for await (const _event of events(await server.request(`/runs/${run.id}/events`))) {
      // Drain stream to completion.
    }
    assert.ok(declaredTools.includes('read_file'))
    assert.ok(declaredTools.some((name) => name.includes('lookup_note')))
    assert.equal(
      declaredTools.some((name) => name.includes('mutate_note')),
      false,
    )
    assert.ok(typeof stdioPid === 'number' && stdioPid > 0)

    // Deleting the MCP server cleans up both project and conversation selections.
    const afterDelete = await server.json(`/mcp-servers/${serverId}`, 'DELETE')
    assert.deepEqual(afterDelete.servers, [])
    assert.equal((await server.json('/projects'))[0].mcpServerIds, undefined)
    assert.equal(
      (await server.json(`/conversations/${inherited.id}`)).conversation.mcpServerIds,
      undefined,
    )

    // Closing the server terminates the stdio child process.
    await server.close()
    let alive = true
    for (let i = 0; i < 20; i++) {
      try {
        process.kill(stdioPid, 0)
        await new Promise((resolveWait) => setTimeout(resolveWait, 100))
      } catch {
        alive = false
        break
      }
    }
    assert.equal(alive, false, 'Expected stdio MCP child process to exit after server.close()')
  },
)
