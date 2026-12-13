import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { loginHttpAccount, mockOpenAIOrigin, oauthFixture } from '../helpers/chatgpt.mjs'
import { modelProvider, saveEndpoint } from '../helpers/model-provider.mjs'
import { events, integrationServer, settled, TOKEN } from '../helpers/server.mjs'
import { startServer } from '../../src/server.ts'

async function tempDirectory(t, prefix, onCleanup) {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  t.after(async () => {
    await onCleanup()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith(prefix))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })
  return directory
}

test(
  'ChatGPT Responses returns workspace tool results and honors a deletion rejection',
  { timeout: 30_000 },
  async (t) => {
    let server
    const directory = await tempDirectory(t, 'ashore-agent-responses-', () => server?.close())
    const workspace = join(directory, 'project')
    await mkdir(workspace)
    const config = join(workspace, 'config.txt')
    await writeFile(config, 'fixture-value\n')
    const windows = process.platform === 'win32'
    let proposeDelete = false
    let expectReadOnlyTools = false
    let toolOutput
    const remote = await oauthFixture(t, (input) => {
      if (!input.tools?.length) return
      const writeEnabled = windows && !expectReadOnlyTools
      assert.deepEqual(input.tools.map(({ name }) => name).sort(), [
        ...(writeEnabled ? ['create_file', 'delete_file', 'edit_file'] : []),
        'find_files',
        'list_files',
        'read_file',
        ...(writeEnabled ? ['run_command'] : []),
        'search_text',
      ])
      const result = input.input.find(({ type }) => type === 'function_call_output')
      if (!result)
        return proposeDelete
          ? {
              name: 'delete_file',
              args: { path: 'config.txt' },
            }
          : { name: 'read_file', args: { path: 'config.txt' } }
      toolOutput = result
    })
    mockOpenAIOrigin(t, remote.issuer)
    server = await integrationServer(t, {
      dataDir: join(directory, 'profile', 'agent'),
      chatgptOAuth: remote.oauth,
      desktop: true,
    })
    async function expectStatus(path, method, body, status) {
      const response = await server.request(path, method, body)
      assert.equal(response.status, status, await response.clone().text())
      return response.json()
    }

    const ordinary = await expectStatus('/conversations', 'POST', { workspaceRoot: workspace }, 201)
    assert.equal(ordinary.agent, undefined)
    const [projectId, sameProject] = await Promise.all([
      server.createProject(workspace),
      server.createProject(workspace),
    ])
    assert.equal(sameProject, projectId)
    assert.deepEqual(await server.json('/projects'), [
      { id: projectId, name: 'project', workspaceName: 'project' },
    ])
    const projectPath = `/projects/${projectId}`
    const project = await expectStatus(
      projectPath,
      'PATCH',
      { name: ' 工作台 ', shortName: '工台', color: 'plum' },
      200,
    )
    assert.deepEqual(project, {
      id: projectId,
      name: '工作台',
      workspaceName: 'project',
      shortName: '工台',
      color: 'plum',
    })
    assert.equal(
      (
        await expectStatus(
          projectPath,
          'PATCH',
          { name: '其他名称', workspaceRoot: workspace },
          400,
        )
      ).error.code,
      'invalid_request',
    )
    assert.equal(
      (await expectStatus('/projects/missing-project', 'PATCH', { name: '其他名称' }, 404)).error
        .code,
      'project_not_found',
    )
    assert.deepEqual(await server.json('/projects'), [project])
    assert.deepEqual(await server.json('/conversations'), [ordinary])
    const unknown = await expectStatus(
      '/conversations',
      'POST',
      { projectId: 'missing-project' },
      404,
    )
    assert.equal(unknown.error.code, 'project_not_found')
    const invalidId = await expectStatus('/conversations', 'POST', { projectId: workspace }, 400)
    assert.equal(invalidId.error.code, 'invalid_request')

    const instanceId = await loginHttpAccount(server, remote)
    const target = { instanceId, modelId: remote.modelId }
    await server.json('/model', 'PUT', target)

    const attachment = await expectStatus(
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
    assert.deepEqual(await server.json('/conversations'), [ordinary])
    const body = {
      message: '读取配置',
      requestId: 'agent-tool-test',
      projectId,
      expectedTarget: target,
    }
    const run = await expectStatus('/runs', 'POST', body, 202)
    const id = run.conversationId
    assert.equal((await expectStatus('/runs', 'POST', body, 202)).id, run.id)
    const received = []
    for await (const event of events(await server.request(`/runs/${run.id}/events`)))
      received.push(event)
    assert.equal(
      received.some(({ type }) => type === 'message.delta'),
      false,
    )
    assert.equal(toolOutput?.call_id, 'call_fixture')
    assert.match(toolOutput?.output, /config\.txt:1: fixture-value/)
    const snapshot = await settled((path) => server.request(path), id)
    assert.equal(snapshot.run.status, 'completed', snapshot.run.error)
    assert.equal(snapshot.run.executionMode, windows ? 'auto_edit' : 'read_only')
    assert.deepEqual(snapshot.conversation.agent, {
      projectId,
      workspaceName: 'project',
      executionMode: windows ? 'auto_edit' : 'read_only',
    })
    assert.equal(snapshot.messages.at(-1).toolSteps.length, 1)
    const [readStep] = snapshot.messages.at(-1).toolSteps
    assert.equal(typeof readStep.durationMs, 'number')
    assert.deepEqual(
      {
        tool: readStep.tool,
        path: readStep.path,
        input: readStep.input,
        status: readStep.status,
        summary: readStep.summary,
      },
      {
        tool: 'read_file',
        path: 'config.txt',
        input: { startLine: 1, lineCount: 120 },
        status: 'completed',
        summary: '1 行',
      },
    )
    const rejected = await expectStatus(
      `/runs/${run.id}/regenerate`,
      'POST',
      { requestId: 'agent-regen-test', expectedTarget: target },
      409,
    )
    assert.equal(rejected.error.code, 'reply_not_regenerable')
    assert.equal(remote.requests.length, 2)

    const {
      id: second,
      agent,
      selection,
    } = await expectStatus(
      '/conversations',
      'POST',
      { projectId, selection: { ...target, modelId: ` ${target.modelId} ` } },
      201,
    )
    assert.notEqual(second, id)
    assert.deepEqual(agent, snapshot.conversation.agent)
    assert.deepEqual(selection, target)
    const empty = await server.json(`/conversations/${second}`)
    assert.deepEqual(empty.messages, [])
    assert.equal(empty.run, null)

    if (windows) {
      proposeDelete = true
      const deleting = await expectStatus(
        `/conversations/${second}/runs`,
        'POST',
        { message: '删除配置', requestId: 'agent-delete-test', expectedTarget: target },
        202,
      )
      for await (const event of events(await server.request(`/runs/${deleting.id}/events`))) {
        const steps =
          event.type === 'snapshot' ? event.snapshot.messages.at(-1).toolSteps : event.toolSteps
        const approval = steps?.at(-1)?.approval
        if (!approval) continue
        assert.equal(await readFile(config, 'utf8'), 'fixture-value\n')
        assert.match(approval.diff, /-fixture-value/)
        assert.equal(
          (await expectStatus(projectPath, 'DELETE', undefined, 409)).error.code,
          'project_busy',
        )
        const route = `/runs/${deleting.id}/approval`
        const decide = (approvalId) =>
          server.request(route, 'POST', { approvalId, decision: 'reject' })
        const stale = await decide(randomUUID())
        assert.equal(stale.status, 409)
        assert.equal((await stale.json()).error.code, 'approval_unavailable')
        assert.equal((await decide(approval.id)).status, 204)
        assert.equal((await decide(approval.id)).status, 409)
      }
      assert.match(toolOutput.output, /用户拒绝/)
      assert.equal(await readFile(config, 'utf8'), 'fixture-value\n')
      const ended = await settled((path) => server.request(path), second)
      assert.equal(ended.run.status, 'completed')
      assert.equal(ended.messages.at(-1).toolSteps.length, 1)
      assert.deepEqual(
        {
          tool: ended.messages.at(-1).toolSteps[0].tool,
          path: ended.messages.at(-1).toolSteps[0].path,
          status: ended.messages.at(-1).toolSteps[0].status,
        },
        { tool: 'delete_file', path: 'config.txt', status: 'rejected' },
      )

      // Switching the project conversation to read_only removes write/command tools from the model.
      const downgraded = await expectStatus(
        `/conversations/${second}`,
        'PATCH',
        { executionMode: 'read_only' },
        200,
      )
      assert.equal(downgraded.agent.executionMode, 'read_only')
      proposeDelete = false
      expectReadOnlyTools = true
      const readOnlyRun = await expectStatus(
        `/conversations/${second}/runs`,
        'POST',
        {
          message: '只读再看一眼',
          requestId: 'agent-readonly-test',
          expectedTarget: target,
          expectedExecutionMode: 'read_only',
        },
        202,
      )
      assert.equal(readOnlyRun.executionMode, 'read_only')
      const readOnlyEnded = await settled((path) => server.request(path), second)
      assert.equal(readOnlyEnded.run.status, 'completed', readOnlyEnded.run.error)
      assert.equal(readOnlyEnded.run.executionMode, 'read_only')
      expectReadOnlyTools = false

      // Project default executionMode is persisted via PATCH and inherited by new project conversations.
      const withDefaultMode = await expectStatus(
        projectPath,
        'PATCH',
        { executionMode: 'auto_edit' },
        200,
      )
      assert.equal(withDefaultMode.executionMode, 'auto_edit')
      const inherited = await expectStatus('/conversations', 'POST', { projectId }, 201)
      assert.equal(inherited.agent.executionMode, 'auto_edit')
      const resetDefaultMode = await expectStatus(
        projectPath,
        'PATCH',
        { executionMode: null },
        200,
      )
      assert.equal(resetDefaultMode.executionMode, undefined)
    }
    await rename(workspace, join(directory, 'moved-project'))
    const restored = await expectStatus(projectPath, 'PATCH', { shortName: null, color: null }, 200)
    assert.deepEqual(restored, { id: projectId, name: '工作台', workspaceName: 'project' })
    const unavailable = await expectStatus('/conversations', 'POST', { projectId }, 409)
    assert.equal(unavailable.error.code, 'workspace_unavailable')
    const unavailableRun = await expectStatus(
      `/conversations/${id}/runs`,
      'POST',
      { message: '再次读取配置', requestId: 'agent-workspace-missing', expectedTarget: target },
      409,
    )
    assert.equal(unavailableRun.error.code, 'workspace_unavailable')
    assert.deepEqual(await server.json(`/conversations/${id}`), snapshot)

    assert.equal(
      (await expectStatus(projectPath, 'POST', {}, 405)).error.code,
      'method_not_allowed',
    )
    const removedProject = await server.request(projectPath, 'DELETE')
    assert.equal(removedProject.status, 204)
    assert.equal(
      (await expectStatus(projectPath, 'DELETE', undefined, 404)).error.code,
      'project_not_found',
    )
    assert.deepEqual(await server.json('/projects'), [])
    assert.deepEqual(await server.json('/conversations'), [ordinary])
    assert.equal(
      (await expectStatus(`/conversations/${id}`, 'GET', undefined, 404)).error.code,
      'conversation_not_found',
    )
    assert.equal(
      await readFile(join(directory, 'moved-project', 'config.txt'), 'utf8'),
      'fixture-value\n',
    )
  },
)

test(
  'Windows Agent waits for separate approvals before editing and running commands',
  { skip: process.platform !== 'win32', timeout: 40_000 },
  async (t) => {
    let server
    const directory = await tempDirectory(t, 'ashore-agent-approval-', () => server?.close())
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
    server = await integrationServer(t, {
      dataDir: join(directory, 'profile', 'agent'),
      desktop: true,
    })
    const instance = await saveEndpoint(server, `${remote.url}/v1`, {
      name: 'Local model fixture',
      authentication: 'none',
      apiKey: undefined,
      headers: undefined,
      models: [{ id: 'custom-model' }],
    })
    const target = { instanceId: instance.id, modelId: 'custom-model' }
    const projectId = await server.createProject(workspace)
    const { id } = await server.json('/conversations', 'POST', { projectId, selection: target })
    const submission = await server.request(`/conversations/${id}/runs`, 'POST', {
      message: '修改后运行测试',
      requestId: 'agent-edit-and-command',
      expectedTarget: target,
    })
    assert.equal(submission.status, 202, await submission.clone().text())
    const run = await submission.json()

    const approvals = [
      { tool: 'run_command', decision: 'reject', args: rejected.args },
      { tool: 'run_command', decision: 'approve', args: approved.args },
    ]
    const ids = new Set()
    const commandPrograms = []
    for await (const event of events(await server.request(`/runs/${run.id}/events`))) {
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
      assert.equal(step.path, 'src')
      assert.deepEqual(approval.args, expected.args)
      commandPrograms.push(approval.program)
      assert.equal(await readFile(config, 'utf8'), updated)
      await assert.rejects(readFile(marker), { code: 'ENOENT' })
      const response = await server.request(`/runs/${run.id}/approval`, 'POST', {
        approvalId: approval.id,
        decision: expected.decision,
      })
      assert.equal(response.status, 204)
    }

    assert.equal(ids.size, approvals.length)
    const finished = await settled((path) => server.request(path), id)
    assert.equal(finished.run.status, 'completed', finished.run.error)
    const result = finished.messages.at(-1)
    assert.equal(result.content, '配置修改验证通过')
    const editStep = result.toolSteps[0]
    assert.match(editStep.appliedDiff ?? '', /-mode = old\n\+mode = new/)
    assert.deepEqual(
      result.toolSteps.map(({ durationMs, startedAt, ...step }) => {
        assert.equal(typeof durationMs, 'number')
        assert.equal(typeof startedAt, 'string')
        return step
      }),
      [
        {
          tool: 'edit_file',
          path: 'src/config.txt',
          status: 'completed',
          summary: '已写入文件',
          appliedDiff: editStep.appliedDiff,
        },
        {
          tool: 'run_command',
          path: 'src',
          status: 'rejected',
          command: { program: commandPrograms[0], args: rejected.args, via: 'exe' },
        },
        {
          tool: 'run_command',
          path: 'src',
          status: 'completed',
          summary: '退出码 0',
          command: { program: commandPrograms[1], args: approved.args, via: 'exe' },
          output: 'fixture verified the edit',
        },
      ],
    )
    assert.deepEqual(JSON.parse(await readFile(marker, 'utf8')), [
      await realpath(dirname(config)),
      approved.args.at(-1),
    ])
  },
)

test(
  'desktop server protects explicit dataDir and profileDir without blocking siblings under dirname(dataDir)',
  { timeout: 15_000 },
  async (t) => {
    let server
    const directory = await tempDirectory(t, 'ashore-agent-protected-', () => server?.close())
    const sharedParent = join(directory, 'workspace')
    const siblingProject = join(sharedParent, 'repo')
    const dataDir = join(sharedParent, 'custom-data')
    const profileDir = join(directory, 'appdata', 'ashore-dev')
    await Promise.all([
      mkdir(siblingProject, { recursive: true }),
      mkdir(profileDir, { recursive: true }),
    ])

    server = await startServer({
      token: TOKEN,
      dataDir,
      profileDir,
      desktop: true,
    })

    const preview = await server.inspectProject(siblingProject)
    assert.equal(preview.workspaceName, 'repo')

    for (const overlapping of [dataDir, sharedParent, profileDir]) {
      await assert.rejects(server.inspectProject(overlapping), /重叠/)
    }
  },
)
