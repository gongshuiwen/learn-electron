import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { startServer } from '../../src/server.ts'
import { oauthFixture } from '../helpers/chatgpt.mjs'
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
        ...(windows ? ['create_file', 'edit_file'] : []),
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

    const { id } = await send('/conversations', 'POST', { projectId }, 201)
    const path = '/conversations/' + id + '/runs'
    const attachment = await send(
      path,
      'POST',
      {
        message: '',
        requestId: 'agent-attachment-test',
        expectedTarget: target,
        attachments: [{ name: 'note.txt', mimeType: 'text/plain', data: 'dGVzdA==' }],
      },
      422,
    )
    assert.equal(attachment.error.code, 'attachment_unsupported')
    assert.equal((await send('/conversations/' + id, 'GET', undefined, 200)).messages.length, 0)
    const run = await send(
      path,
      'POST',
      {
        message: '读取配置',
        requestId: 'agent-tool-test',
        expectedTarget: target,
      },
      202,
    )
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
    assert.deepEqual(await send('/conversations/' + id, 'GET', undefined, 200), snapshot)
  },
)
