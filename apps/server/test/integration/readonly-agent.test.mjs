import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { startServer } from '../../src/server.ts'
import { oauthFixture } from '../helpers/chatgpt.mjs'
import { modelProvider } from '../helpers/model-provider.mjs'
import { client, events, settled, TOKEN } from '../helpers/server.mjs'

test(
  'ChatGPT Responses returns workspace tool results and honors a patch rejection',
  { timeout: 30_000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'learn-electron-agent-responses-'))
    const workspace = join(directory, 'project')
    let server
    t.after(async () => {
      await server?.close()
      assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
      assert.ok(basename(directory).startsWith('learn-electron-agent-responses-'))
      await rm(directory, { recursive: true, force: true })
    })
    await mkdir(workspace)
    const config = join(workspace, 'config.txt')
    await writeFile(config, 'fixture-value\n')
    const windows = process.platform === 'win32'
    let proposeEdit = false
    let toolOutput
    const remote = await oauthFixture(t, (input) => {
      if (!input.tools?.length) return
      assert.deepEqual(input.tools.map(({ name }) => name).sort(), [
        ...(windows ? ['create_file', 'delete_file', 'edit_file'] : []),
        'list_files',
        'read_file',
        ...(windows ? ['run_command'] : []),
        'search_text',
      ])
      const result = input.input.find(({ type }) => type === 'function_call_output')
      if (!result)
        return proposeEdit
          ? {
              name: 'edit_file',
              args: { path: 'config.txt', oldText: 'fixture-value', newText: 'updated' },
            }
          : { name: 'read_file', args: { path: 'config.txt' } }
      toolOutput = result
    })
    const fetchRemote = globalThis.fetch
    t.mock.method(globalThis, 'fetch', (input, init) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
      return url.origin === 'https://api.openai.com'
        ? fetchRemote(remote.issuer + url.pathname + url.search, init)
        : fetchRemote(input, init)
    })
    server = await startServer({
      token: TOKEN,
      dataDir: join(directory, 'profile', 'agent'),
      chatgptOAuth: remote.oauth,
      desktop: true,
    })
    const request = client(server.url)
    async function send(path, method, body, status) {
      const response = await request(path, { method, body })
      assert.equal(response.status, status, await response.clone().text())
      return response.json()
    }

    const ordinary = await send('/conversations', 'POST', { workspaceRoot: workspace }, 201)
    assert.equal(ordinary.agent, undefined)
    const [projectId, sameProject] = await Promise.all([
      server.createProject(workspace),
      server.createProject(workspace),
    ])
    assert.equal(sameProject, projectId)
    assert.deepEqual(await send('/projects', 'GET', undefined, 200), [
      { id: projectId, name: 'project' },
    ])
    assert.deepEqual(await send('/conversations', 'GET', undefined, 200), [ordinary])
    const unknown = await send('/conversations', 'POST', { projectId: 'missing-project' }, 404)
    assert.equal(unknown.error.code, 'project_not_found')
    const invalidId = await send('/conversations', 'POST', { projectId: workspace }, 400)
    assert.equal(invalidId.error.code, 'invalid_request')
    const providers = await send('/model-providers', 'POST', { kind: 'chatgpt' }, 201)
    const instanceId = providers.instances[0].id
    const login = await send(
      '/model-providers/' + instanceId + '/auth/attempts',
      'POST',
      undefined,
      201,
    )
    await remote.authorize(login)
    let completed
    for (let index = 0; index < 100; index++) {
      completed = await (await request('/model-auth-attempts/' + login.id)).json()
      if (completed.status !== 'pending') break
      await delay(20)
    }
    assert.equal(completed?.status, 'completed', completed?.error)
    const target = { instanceId, modelId: remote.modelId }
    await send('/model', 'PUT', target, 200)

    const attachment = await send(
      '/runs',
      'POST',
      {
        message: '',
        requestId: 'agent-attachment-test',
        projectId,
        expectedTarget: target,
        attachments: [{ name: 'note.txt', mimeType: 'text/plain', data: 'dGVzdA==' }],
      },
      422,
    )
    assert.equal(attachment.error.code, 'attachment_unsupported')
    assert.deepEqual(await send('/conversations', 'GET', undefined, 200), [ordinary])
    const body = {
      message: '读取配置',
      requestId: 'agent-tool-test',
      projectId,
      expectedTarget: target,
    }
    const run = await send('/runs', 'POST', body, 202)
    const id = run.conversationId
    assert.equal((await send('/runs', 'POST', body, 202)).id, run.id)
    const received = []
    for await (const event of events(await request('/runs/' + run.id + '/events')))
      received.push(event)
    assert.equal(
      received.some(({ type }) => type === 'message.delta'),
      false,
    )
    assert.equal(toolOutput?.call_id, 'call_fixture')
    assert.match(toolOutput?.output, /config\.txt:1: fixture-value/)
    const snapshot = await settled(request, id)
    assert.equal(snapshot.run.status, 'completed', snapshot.run.error)
    assert.deepEqual(snapshot.conversation.agent, { projectId, workspaceName: 'project' })
    assert.deepEqual(snapshot.messages.at(-1).toolSteps, [
      { tool: 'read_file', path: 'config.txt', status: 'completed', summary: '1 行' },
    ])
    const rejected = await send(
      `/runs/${run.id}/regenerate`,
      'POST',
      {
        requestId: 'agent-regen-test',
        expectedTarget: target,
      },
      409,
    )
    assert.equal(rejected.error.code, 'reply_not_regenerable')
    assert.equal(remote.requests.length, 2)

    const {
      id: second,
      agent,
      selection,
    } = await send(
      '/conversations',
      'POST',
      { projectId, selection: { ...target, modelId: ` ${target.modelId} ` } },
      201,
    )
    assert.notEqual(second, id)
    assert.deepEqual(agent, snapshot.conversation.agent)
    assert.deepEqual(selection, target)
    const empty = await send('/conversations/' + second, 'GET', undefined, 200)
    assert.deepEqual(empty.messages, [])
    assert.equal(empty.run, null)

    if (windows) {
      proposeEdit = true
      const editing = await send(
        '/conversations/' + second + '/runs',
        'POST',
        {
          message: '修改配置',
          requestId: 'agent-edit-test',
          expectedTarget: target,
        },
        202,
      )
      for await (const event of events(await request('/runs/' + editing.id + '/events'))) {
        const steps =
          event.type === 'snapshot' ? event.snapshot.messages.at(-1).toolSteps : event.toolSteps
        const approval = steps?.at(-1)?.approval
        if (!approval) continue
        assert.equal(await readFile(config, 'utf8'), 'fixture-value\n')
        assert.match(approval.diff, /-fixture-value\n\+updated/)
        const route = '/runs/' + editing.id + '/approval'
        const decide = (approvalId) =>
          request(route, { method: 'POST', body: { approvalId, decision: 'reject' } })
        const stale = await decide(randomUUID())
        assert.equal(stale.status, 409)
        assert.equal((await stale.json()).error.code, 'approval_unavailable')
        assert.equal((await decide(approval.id)).status, 204)
        assert.equal((await decide(approval.id)).status, 409)
      }
      assert.match(toolOutput.output, /用户拒绝了此补丁/)
      assert.equal(await readFile(config, 'utf8'), 'fixture-value\n')
      const ended = await settled(request, second)
      assert.equal(ended.run.status, 'completed')
      assert.deepEqual(ended.messages.at(-1).toolSteps, [
        { tool: 'edit_file', path: 'config.txt', status: 'rejected' },
      ])
    }
    await rename(workspace, join(directory, 'moved-project'))
    const unavailable = await send('/conversations', 'POST', { projectId }, 409)
    assert.equal(unavailable.error.code, 'workspace_unavailable')
    const unavailableRun = await send(
      `/conversations/${id}/runs`,
      'POST',
      { message: '再次读取配置', requestId: 'agent-workspace-missing', expectedTarget: target },
      409,
    )
    assert.equal(unavailableRun.error.code, 'workspace_unavailable')
    assert.deepEqual(await send('/conversations/' + id, 'GET', undefined, 200), snapshot)
  },
)

test(
  'Windows Agent waits for separate approvals before editing and running commands',
  { skip: process.platform !== 'win32', timeout: 40_000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'learn-electron-agent-approval-'))
    let server
    t.after(async () => {
      await server?.close()
      assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
      assert.ok(basename(directory).startsWith('learn-electron-agent-approval-'))
      await rm(directory, { recursive: true, force: true })
    })
    const workspace = join(directory, 'project')
    const config = join(workspace, 'src', 'config.txt')
    const marker = join(dirname(config), 'executions.jsonl')
    const original = 'mode = old\n'
    const updated = 'mode = new\n'
    await mkdir(dirname(config), { recursive: true })
    await writeFile(config, original)

    const script = [
      'const fs = require("node:fs");',
      `require("node:assert/strict").equal(fs.readFileSync("config.txt", "utf8"), ${JSON.stringify(updated)});`,
      'fs.appendFileSync("executions.jsonl", JSON.stringify([process.cwd(), process.argv[1]]) + "\\n");',
      'console.log("fixture verified the edit");',
    ].join(' ')
    const command = (arg) => ({
      program: process.execPath,
      cwd: 'src',
      args: ['-e', script, '--', arg],
    })
    const rejected = command('被拒的参数')
    const approved = command('中文 & 空格 "引号"')
    const remote = await modelProvider(t, (input) => {
      const results = input.messages.filter(({ role }) => role === 'tool')
      if (!results.length)
        return {
          tool: 'edit_file',
          args: { path: 'src/config.txt', oldText: 'mode = old', newText: 'mode = new' },
        }
      assert.equal(results[0].content, '已写入 src/config.txt')
      if (results.length === 1) return { tool: 'run_command', args: rejected }
      assert.match(results[1].content, /用户拒绝/)
      if (results.length === 2) return { tool: 'run_command', args: approved }
      assert.match(results[2].content, /退出码 0[\s\S]*fixture verified the edit/)
      return { text: '配置修改验证通过' }
    })
    server = await startServer({
      token: TOKEN,
      dataDir: join(directory, 'profile', 'agent'),
      desktop: true,
    })
    const request = client(server.url)
    const providers = await request('/model-providers', {
      method: 'POST',
      body: {
        name: 'Local model fixture',
        protocol: 'openai-chat',
        baseUrl: remote.url + '/v1',
        authentication: 'none',
        models: [{ id: 'custom-model' }],
      },
    })
    assert.equal(providers.status, 201)
    const { instances } = await providers.json()
    const target = { instanceId: instances[0].id, modelId: 'custom-model' }
    const projectId = await server.createProject(workspace)
    const conversation = await request('/conversations', {
      method: 'POST',
      body: { projectId, selection: target },
    })
    assert.equal(conversation.status, 201)
    const { id } = await conversation.json()
    const submission = await request(`/conversations/${id}/runs`, {
      method: 'POST',
      body: {
        message: '修改后运行测试',
        requestId: 'agent-edit-and-command',
        expectedTarget: target,
      },
    })
    assert.equal(submission.status, 202, await submission.clone().text())
    const run = await submission.json()

    const approvals = [
      { tool: 'edit_file', decision: 'approve' },
      { tool: 'run_command', decision: 'reject', args: rejected.args },
      { tool: 'run_command', decision: 'approve', args: approved.args },
    ]
    const ids = new Set()
    let diff
    for await (const event of events(
      await request(`/runs/${run.id}/events`, { signal: t.signal }),
    )) {
      const steps =
        event.type === 'snapshot' ? event.snapshot.messages.at(-1)?.toolSteps : event.toolSteps
      const step = steps?.at(-1)
      if (!step?.approval) continue
      const expected = approvals[ids.size]
      const { approval } = step
      assert.ok(expected)
      assert.equal(step.status, 'waiting_approval')
      assert.equal(step.tool, expected.tool)
      assert.ok(!ids.has(approval.id))
      ids.add(approval.id)
      if (expected.args) {
        assert.equal(step.path, 'src')
        assert.deepEqual(approval.args, expected.args)
        assert.equal(await readFile(config, 'utf8'), updated)
      } else {
        diff = approval.diff
        assert.match(diff, /-mode = old\n\+mode = new/)
        assert.equal(await readFile(config, 'utf8'), original)
      }
      await assert.rejects(readFile(marker), { code: 'ENOENT' })
      const response = await request(`/runs/${run.id}/approval`, {
        method: 'POST',
        body: { approvalId: approval.id, decision: expected.decision },
      })
      assert.equal(response.status, 204)
    }

    assert.equal(ids.size, approvals.length)
    const finished = await settled(request, id)
    assert.equal(finished.run.status, 'completed', finished.run.error)
    const result = finished.messages.at(-1)
    assert.equal(result.content, '配置修改验证通过')
    assert.deepEqual(result.toolSteps, [
      {
        tool: 'edit_file',
        path: 'src/config.txt',
        status: 'completed',
        summary: '已写入文件',
        appliedDiff: diff,
      },
      { tool: 'run_command', path: 'src', status: 'rejected' },
      { tool: 'run_command', path: 'src', status: 'completed', summary: '退出码 0' },
    ])
    assert.deepEqual(JSON.parse(await readFile(marker, 'utf8')), [
      await realpath(dirname(config)),
      approved.args.at(-1),
    ])
  },
)
