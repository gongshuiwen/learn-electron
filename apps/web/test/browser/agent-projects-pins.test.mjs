import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { observeDraftSaves } from '../../../../scripts/test/helpers/draft-saves.mjs'
import {
  cacheDir,
  conversationAction,
  createBrowserHarness,
  rename,
  send,
} from '../helpers/browser.mjs'

const agentTimestamp = '2026-01-01T00:00:00.000Z'
const agentConversation = {
  id: 'approval-conversation',
  title: '审批回归',
  createdAt: agentTimestamp,
  updatedAt: agentTimestamp,
  pinned: false,
  agent: { projectId: 'sample-project', workspaceName: 'Sample project' },
}
const agentRun = {
  id: 'approval-run',
  conversationId: agentConversation.id,
  createdAt: agentTimestamp,
  updatedAt: agentTimestamp,
}
const agentMessageId = 'approval-message'
const agentEventsPath = `/api/v1/runs/${agentRun.id}/events`
const agentConversationPath = `/api/v1/conversations/${agentConversation.id}`

const { fixture, setEventStreamHandler } = createBrowserHarness({ eventsPath: agentEventsPath })

function agentView(sequence, toolSteps, status = 'running') {
  return {
    conversation: agentConversation,
    messages: [
      {
        id: agentMessageId,
        role: 'assistant',
        content: '',
        createdAt: agentTimestamp,
        status:
          status === 'completed' ? 'complete' : status === 'interrupted' ? status : 'streaming',
        ...(status === 'interrupted' ? { finishReason: status } : {}),
        toolSteps,
      },
    ],
    run: { ...agentRun, status },
    sequence,
  }
}

function agentEvent(event) {
  const data = { apiVersion: 1, conversationId: agentConversation.id, runId: agentRun.id, ...event }
  return `event: ${event.type}\ndata: ${JSON.stringify(data)}\n\n`
}

function agentSnapshotEvent(snapshot) {
  return agentEvent({ type: 'snapshot', snapshot, sequence: snapshot.sequence })
}

function agentToolsEvent(sequence, toolSteps) {
  return agentEvent({
    type: 'message.tools_updated',
    sequence,
    messageId: agentMessageId,
    toolSteps,
  })
}

async function agentPage(t, readSnapshot) {
  const { page } = await fixture(t)
  await page.route('**/api/v1/conversations', (route) =>
    route.fulfill({ json: [agentConversation] }),
  )
  await page.route(`**${agentConversationPath}`, (route) => route.fulfill({ json: readSnapshot() }))
  return page
}

// Keep the HTTP streams open so each test controls when snapshots arrive.
async function agentStreams(t, page, count) {
  const connections = Array.from({ length: count }, () => Promise.withResolvers())
  let next = 0
  setEventStreamHandler((response) => {
    const connection = connections[next++]
    if (!connection) {
      response.writeHead(503).end()
      return
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.flushHeaders()
    connection.resolve(response)
  })
  t.after(() => {
    setEventStreamHandler(undefined)
  })
  await page.route(`**${agentEventsPath}`, (route) => route.continue())
  return connections.map(({ promise }) => promise)
}

test(
  'Web pauses Agent approvals until a reconnect snapshot and reconciles decisions with HTTP and SSE',
  { timeout: 30_000 },
  async (t) => {
    const file = 'src/config.txt'
    const diff = `--- ${file}\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-mode = old\n`
    const command = {
      tool: 'run_command',
      path: 'src',
      status: 'waiting_approval',
      approval: {
        id: '00000000-0000-4000-8000-000000000001',
        program: 'C:\\Program Files\\nodejs\\node.exe',
        args: ['--test', '中文 & 空格 "引号"'],
      },
    }
    const deletion = {
      tool: 'delete_file',
      path: file,
      status: 'waiting_approval',
      approval: { id: '00000000-0000-4000-8000-000000000002', diff },
    }
    const rejected = { tool: command.tool, path: command.path, status: 'rejected' }
    const nextSteps = [rejected, deletion]
    const previousSteps = [rejected, { tool: deletion.tool, path: file, status: 'rejected' }]
    const newDeletion = {
      ...deletion,
      approval: { ...deletion.approval, id: '00000000-0000-4000-8000-000000000003' },
    }
    const newSteps = [...previousSteps, newDeletion]
    const initial = agentView(1, [command])
    const next = agentView(2, nextSteps)
    const finished = agentView(
      4,
      [
        ...previousSteps,
        { tool: 'delete_file', path: file, status: 'completed', appliedDiff: diff },
      ],
      'completed',
    )

    let snapshot = initial
    let snapshotReads = 0
    let decisions = 0
    const firstReply = Promise.withResolvers()
    const approvalPath = `/api/v1/runs/${agentRun.id}/approval`
    const page = await agentPage(t, () => {
      snapshotReads++
      return snapshot
    })

    const [initialStream, reconnectedStream, reloadedStream] = await agentStreams(t, page, 3)
    await page.route(`**${approvalPath}`, async (route) => {
      decisions++
      if (decisions === 1) await firstReply.promise
      else if (decisions === 2) {
        await page.route(`**${agentConversationPath}`, (read) => read.fulfill({ status: 503 }), {
          times: 1,
        })
        return route.fulfill({
          status: 409,
          json: { error: { code: 'approval_unavailable', message: '审批已失效' } },
        })
      } else snapshot = finished
      await route.fulfill({ status: 204 })
    })
    const submitDecision = async (button) => {
      const [request] = await Promise.all([
        page.waitForRequest(
          (request) =>
            request.method() === 'POST' && new URL(request.url()).pathname === approvalPath,
        ),
        button.click(),
      ])
      return request.postDataJSON()
    }

    try {
      await page.reload()
      const commandPreview = page.getByRole('region', { name: '命令预览' })
      const approveCommand = commandPreview.getByRole('button', { name: '批准并执行', exact: true })
      const reject = commandPreview.getByRole('button', { name: '拒绝', exact: true })
      assert.equal(await commandPreview.getByLabel('程序').textContent(), command.approval.program)
      await commandPreview.getByText(command.path, { exact: true }).waitFor()
      assert.deepEqual(
        await commandPreview.getByLabel('命令参数').locator('li').allTextContents(),
        command.approval.args,
      )
      const first = await initialStream
      await approveCommand.and(page.locator(':disabled')).waitFor()
      first.write(agentSnapshotEvent(initial))
      await approveCommand.and(page.locator(':enabled')).waitFor()

      first.end()
      const [resumed] = await Promise.all([
        reconnectedStream,
        page.waitForResponse(`**${agentEventsPath}`),
      ])
      const paused = page.getByRole('status').filter({ hasText: '审批已暂停' })
      await paused.waitFor()
      assert.ok(await approveCommand.isDisabled())
      assert.ok(await reject.isDisabled())
      assert.deepEqual(
        await commandPreview.getByLabel('命令参数').locator('li').allTextContents(),
        command.approval.args,
      )
      resumed.write(agentSnapshotEvent(initial))
      await reject.and(page.locator(':enabled')).waitFor()
      assert.deepEqual(await submitDecision(reject), {
        approvalId: command.approval.id,
        decision: 'reject',
      })
      snapshot = next
      resumed.write(agentToolsEvent(next.sequence, nextSteps))

      const patch = page.getByRole('region', { name: '补丁预览' })
      const approve = patch.getByRole('button', { name: '批准并删除', exact: true })
      await commandPreview.waitFor({ state: 'hidden' })
      await patch.getByRole('heading', { name: '审批删除文件', exact: true }).waitFor()
      await patch.getByText(file, { exact: true }).waitFor()
      assert.equal(
        await patch
          .getByLabel('补丁差异')
          .locator('.project-diff-line[data-change="−"] > span')
          .last()
          .textContent(),
        'mode = old',
      )
      await approve.and(page.locator(':disabled')).waitFor()
      const readsBeforeReply = snapshotReads
      firstReply.resolve()
      await approve.and(page.locator(':enabled')).waitFor()
      assert.equal(snapshotReads, readsBeforeReply)

      await page.reload()
      const reloaded = await reloadedStream
      reloaded.write(agentSnapshotEvent(next))
      await approve.and(page.locator(':enabled')).waitFor()
      assert.equal(
        await patch
          .getByLabel('补丁差异')
          .locator('.project-diff-line[data-change="−"] > span')
          .last()
          .textContent(),
        'mode = old',
      )
      assert.deepEqual(await submitDecision(approve), {
        approvalId: deletion.approval.id,
        decision: 'approve',
      })
      await page.getByRole('alert').filter({ hasText: '审批已失效' }).waitFor()
      assert.ok(
        await approve.isDisabled(),
        'an expired approval stays disabled if its refresh fails',
      )
      reloaded.write(agentToolsEvent(3, newSteps))
      await approve.and(page.locator(':enabled')).waitFor()

      const readsBeforeApproval = snapshotReads
      assert.deepEqual(await submitDecision(approve), {
        approvalId: newDeletion.approval.id,
        decision: 'approve',
      })
      await patch.waitFor({ state: 'hidden' })
      assert.equal(snapshotReads, readsBeforeApproval + 1)

      await page.reload()
      await page.getByText('已执行 2 个前期步骤', { exact: true }).waitFor()
      await page.getByText('已删除', { exact: true }).waitFor()
      await page.getByText('查看补丁', { exact: true }).click()
      assert.equal(
        await page
          .getByLabel('已应用补丁')
          .locator('.project-diff-line[data-change="−"] > span')
          .last()
          .textContent(),
        'mode = old',
      )
      assert.equal(decisions, 3)
    } finally {
      firstReply.resolve()
    }
  },
)

test(
  'Web pauses a file approval and clears it when the reconnect snapshot is interrupted',
  { timeout: 30_000 },
  async (t) => {
    const file = 'recovery.txt'
    const diff = `--- /dev/null\n+++ ${file}\n@@ -0,0 +1,1 @@\n+待审批内容\n`
    const step = { tool: 'create_file', path: file }
    const initial = agentView(1, [
      {
        ...step,
        status: 'waiting_approval',
        approval: { id: '00000000-0000-4000-8000-000000000001', diff },
      },
    ])
    const interrupted = agentView(2, [{ ...step, status: 'interrupted' }], 'interrupted')
    const page = await agentPage(t, () => initial)
    const [initialStream, reconnectedStream] = await agentStreams(t, page, 2)

    await page.reload()
    const first = await initialStream
    first.write(agentSnapshotEvent(initial))
    const reply = page.getByRole('article', { name: '助手回复' })
    const patch = reply.getByRole('region', { name: '补丁预览' })
    const approve = patch.getByRole('button', { name: '批准并创建', exact: true })
    await approve.and(page.locator(':enabled')).waitFor()

    first.end()
    const resumed = await reconnectedStream
    await reply.getByRole('status').filter({ hasText: '审批已暂停' }).waitFor()
    assert.equal(
      await patch
        .getByLabel('补丁差异')
        .locator('.project-diff-line[data-change="+"] > span')
        .last()
        .textContent(),
      '待审批内容',
    )
    assert.ok(await approve.isDisabled())
    assert.ok(await patch.getByRole('button', { name: '拒绝', exact: true }).isDisabled())

    resumed.end(agentSnapshotEvent(interrupted))
    await reply.getByText('服务中断，任务已结束', { exact: true }).waitFor()
    await patch.waitFor({ state: 'hidden' })
    await reply.getByText('操作已中断', { exact: true }).waitFor()
    await reply.getByText(file, { exact: true }).waitFor()
    assert.equal(await reply.count(), 1)
    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('服务恢复后继续')
    await page
      .getByRole('button', { name: '发送消息', exact: true })
      .and(page.locator(':enabled'))
      .waitFor()
  },
)

for (const [status, commandLabel, result] of [
  ['completed', '执行完成', '退出码 0'],
  ['interrupted', '命令结果待核对', '命令结果待核对'],
]) {
  test(
    `Web restores an Agent command ${status} while disconnected`,
    { timeout: 30_000 },
    async (t) => {
      const command = { tool: 'run_command', path: '.', status: 'applying' }
      const initial = agentView(1, [command], status === 'interrupted' ? 'cancelling' : 'running')
      const ended = agentView(2, [{ ...command, status, summary: result }], status)
      const page = await agentPage(t, () => initial)
      const latest = Promise.withResolvers()
      let eventReads = 0
      await page.route(`**${agentEventsPath}`, async (route) => {
        const snapshot = eventReads++ === 0 ? initial : await latest.promise
        return route.fulfill({
          contentType: 'text/event-stream',
          body: agentSnapshotEvent(snapshot),
        })
      })
      try {
        await page.reload()
        const reply = page.getByRole('article', { name: '助手回复' })
        const waiting = status === 'interrupted' ? '停止状态待确认' : '执行状态待确认'
        await reply.getByText(waiting, { exact: true }).waitFor()
        assert.equal(await reply.getByText(result, { exact: false }).count(), 0)

        latest.resolve(ended)
        await reply.getByRole('status').filter({ hasText: commandLabel }).waitFor()
        if (status === 'completed') {
          await reply.getByRole('status').filter({ hasText: result }).waitFor()
        }
        await reply.getByRole('button', { name: '立即重连' }).waitFor({ state: 'hidden' })
        assert.equal(await reply.count(), 1)
        assert.equal(
          await reply.getByText('服务中断，任务已结束', { exact: true }).count(),
          status === 'interrupted' ? 1 : 0,
        )
      } finally {
        latest.resolve(ended)
      }
    },
  )
}

test('Web groups project conversations and restores them to the project after unpinning', async (t) => {
  const { page, api, sidebar, input } = await fixture(t, (api) => api.enableProjects())
  const canceled = Promise.withResolvers()
  let firstSelection = true
  await page.exposeFunction('chooseFixtureProject', () => {
    if (!firstSelection) return api.registerProject('sample-project', 'Sample project')
    firstSelection = false
    return canceled.promise
  })
  await page.addInitScript(() => {
    const win = globalThis.window
    win.electronAPI = {
      apiBaseUrl: win.location.origin,
      createProject: () => win.chooseFixtureProject(),
      getTheme: async () => 'system',
      setTheme: async (theme) => theme,
      copyText: async () => {},
      openExternalUrl: async () => {},
    }
  })
  await page.setViewportSize({ width: 1280, height: 760 })
  await page.reload()
  await input.fill('原对话草稿')
  const createProject = page.getByRole('button', { name: '新建项目', exact: true })
  const originalUrl = page.url()
  await createProject.click()
  await createProject.and(page.locator(':disabled')).waitFor()
  canceled.resolve(null)
  await createProject.and(page.locator(':enabled')).waitFor()
  assert.equal(await input.inputValue(), '原对话草稿')
  assert.equal(page.url(), originalUrl)

  await page.setViewportSize({ width: 390, height: 720 })
  await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
  await createProject.click()
  const project = sidebar.getByRole('group', { name: 'Sample project', exact: true })
  const add = project.getByRole('button', { name: '在「Sample project」中新建对话', exact: true })
  const toggle = project.getByRole('button', { name: 'Sample project', exact: true })
  await add.and(page.locator(':focus')).waitFor()
  assert.equal(await add.innerText(), '新建对话')
  assert.equal(await sidebar.locator('.conversation-item:not(.project-start)').count(), 0)
  await add.click()
  await page.getByRole('heading', { name: '你想在项目里做什么？', exact: true }).waitFor()
  assert.equal(await input.inputValue(), '')

  await page.setViewportSize({ width: 1280, height: 760 })
  assert.equal(await page.getByRole('button', { name: '添加附件' }).count(), 0)
  const projectStarter = page.getByRole('button', { name: '梳理项目结构', exact: true })
  await projectStarter.waitFor()
  const output = cacheDir
  await mkdir(output, { recursive: true })
  await page.screenshot({ path: join(output, 'athena-web-project-start.png') })
  await projectStarter.click()
  assert.equal(await input.inputValue(), '帮我梳理这个项目的目录结构和核心模块，')
  await observeDraftSaves(page)
  await input.fill('项目首条消息')
  await page.waitForFunction(() => window.savedChatDraft?.text === '项目首条消息')
  await add.click()
  await page.reload()
  await page.waitForFunction(
    () => window.document.querySelector('#message').value === '项目首条消息',
  )
  await add.waitFor()
  assert.equal(await project.locator('.conversation-item:not(.project-start)').count(), 0)
  assert.deepEqual(
    await page.evaluate(async () => (await fetch('/api/v1/conversations')).json()),
    [],
  )
  api.setBehavior('request-error')
  await send(page, '项目首条消息')
  const failure = page.getByRole('alert').filter({ hasText: '模型服务暂时不可用' })
  await failure.waitFor()
  assert.equal(await input.inputValue(), '项目首条消息')
  assert.equal(await project.locator('.conversation-item:not(.project-start)').count(), 0)
  const { requestId, draftId } = api.lastRequest
  api.setBehavior('complete')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await page.getByRole('article', { name: '你的消息' }).getByText('项目首条消息').waitFor()
  assert.notEqual(api.lastRequest.requestId, requestId)
  assert.equal(api.lastRequest.draftId, draftId)
  assert.equal(api.lastRequest.projectId, 'sample-project')
  await rename(page, '第一条会话')
  const first = project.getByRole('button', { name: '第一条会话', exact: true })
  await first.waitFor()
  assert.equal(await toggle.locator('.project-chevron').count(), 1)
  assert.notEqual(
    await first.evaluate((el) => window.getComputedStyle(el, '::before').content),
    'none',
  )
  await toggle.click()
  await first.waitFor({ state: 'hidden' })
  assert.equal(await toggle.getAttribute('aria-current'), 'location')
  const projects = sidebar.getByRole('button', { name: '项目', exact: true })
  const aligned = await projects.boundingBox()
  const newChat = await page.getByRole('button', { name: '新建对话', exact: true }).boundingBox()
  assert.equal(aligned.x, newChat.x)
  assert.equal(aligned.width, newChat.width)
  const lockedPicker = page.getByRole('button', { name: '选择聊天模型', exact: true })
  assert.equal(await lockedPicker.getAttribute('aria-disabled'), 'true')
  assert.equal(await lockedPicker.getAttribute('data-locked'), 'true')
  assert.equal(await lockedPicker.locator('svg').count(), 0)
  assert.match(await lockedPicker.getAttribute('title'), /项目会话已绑定该模型/)
  await page.screenshot({ path: join(output, 'athena-web-project-collapsed.png') })
  await projects.click()
  await project.waitFor({ state: 'hidden' })
  await projects.click()
  await add.click()
  await page.getByRole('heading', { name: '你想在项目里做什么？', exact: true }).waitFor()
  await send(page, '项目第二次提问')
  await rename(page, '第二条会话')
  const second = project.getByRole('button', { name: '第二条会话', exact: true })
  await second.waitFor()
  assert.deepEqual(
    await project.locator('.conversation-item:not(.project-start)').allTextContents(),
    ['第二条会话', '第一条会话'],
  )

  await conversationAction(page, '置顶会话')
  await sidebar.getByRole('button', { name: '置顶', exact: true }).waitFor()
  await second.waitFor({ state: 'hidden' })
  assert.equal(await sidebar.getByRole('button', { name: '第二条会话', exact: true }).count(), 1)
  await conversationAction(page, '取消置顶')
  await second.waitFor()

  await projects.click()
  await page.getByRole('button', { name: '搜索对话', exact: true }).click()
  const palette = page.getByRole('dialog', { name: '对话搜索', exact: true })
  const search = palette.getByRole('combobox', { name: '搜索项目或对话', exact: true })
  const results = palette.getByRole('listbox', { name: '对话搜索结果', exact: true })
  await search.fill('Sample')
  await results.getByRole('option', { name: /第一条会话/ }).waitFor()
  await results.getByRole('option', { name: /第二条会话/ }).waitFor()
  await search.fill('第一条')
  assert.equal(await results.getByRole('option', { name: /第二条会话/ }).count(), 0)
  await results.getByRole('option', { name: /第一条会话/ }).waitFor()
  await search.press('Escape')
  await palette.waitFor({ state: 'hidden' })
  await project.waitFor({ state: 'hidden' })
  await projects.click()
  await second.waitFor()

  // Sidebar hover menu acts on another conversation without leaving the current conversation.
  await first.hover()
  const firstTrigger = project.getByRole('button', { name: '更多操作：第一条会话', exact: true })
  await firstTrigger.click()
  const rowMenu = page.getByRole('menu', { name: '「第一条会话」的操作', exact: true })
  const renameItem = rowMenu.getByRole('menuitem', { name: '重命名', exact: true })
  const pinItem = rowMenu.getByRole('menuitem', { name: '置顶会话', exact: true })
  const deleteItem = rowMenu.getByRole('menuitem', { name: '删除对话', exact: true })
  await rowMenu.getByRole('separator').waitFor()
  await renameItem.and(page.locator(':focus')).waitFor()
  const [normalColor, dangerColor] = await Promise.all([
    renameItem.evaluate((el) => window.getComputedStyle(el).color),
    deleteItem.evaluate((el) => window.getComputedStyle(el).color),
  ])
  assert.notEqual(dangerColor, normalColor)
  await page.screenshot({ path: join(output, 'athena-web-conversation-menu.png') })
  await page.keyboard.press('ArrowDown')
  await pinItem.and(page.locator(':focus')).waitFor()
  await page.keyboard.press('End')
  await deleteItem.and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Home')
  await renameItem.and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Escape')
  await rowMenu.waitFor({ state: 'hidden' })
  await firstTrigger.and(page.locator(':focus')).waitFor()
  await page.keyboard.press('ArrowDown')
  await renameItem.and(page.locator(':focus')).waitFor()
  await page.keyboard.press('ArrowDown')
  await pinItem.and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Enter')
  const pinnedFirst = sidebar.getByRole('button', { name: '第一条会话', exact: true })
  await pinnedFirst.waitFor()
  await pinnedFirst.and(page.locator(':focus')).waitFor()
  await page.getByRole('heading', { name: '第二条会话', exact: true }).waitFor()
  await pinnedFirst.hover()
  await sidebar.getByRole('button', { name: '更多操作：第一条会话', exact: true }).click()
  await page.getByRole('menuitem', { name: '重命名', exact: true }).click()
  await page.getByRole('textbox', { name: '对话标题' }).fill('侧栏改名')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await sidebar.getByRole('button', { name: '侧栏改名', exact: true }).waitFor()
  await page.getByRole('heading', { name: '第二条会话', exact: true }).waitFor()
  await sidebar.getByRole('button', { name: '侧栏改名', exact: true }).hover()
  await sidebar.getByRole('button', { name: '更多操作：侧栏改名', exact: true }).click()
  await page.getByRole('menuitem', { name: '删除对话', exact: true }).click()
  await page
    .getByRole('dialog', { name: '删除对话', exact: true })
    .getByRole('button', { name: '删除对话', exact: true })
    .click()
  await sidebar.getByRole('button', { name: '侧栏改名', exact: true }).waitFor({ state: 'hidden' })
  await page.getByRole('heading', { name: '第二条会话', exact: true }).waitFor()

  await project.getByRole('button', { name: '第二条会话', exact: true }).click()
  await conversationAction(page, '删除对话')
  await page
    .getByRole('dialog', { name: '删除对话', exact: true })
    .getByRole('button', { name: '删除对话', exact: true })
    .click()
  await project
    .getByRole('button', { name: '第二条会话', exact: true })
    .waitFor({ state: 'hidden' })
  await add.waitFor()
  assert.equal(await project.locator('.conversation-item:not(.project-start)').count(), 0)
})

test('Web updates conversation order after a rename', { timeout: 30_000 }, async (t) => {
  const { page, sidebar } = await fixture(t)
  await send(page, '第一条消息')
  await rename(page, '保存的想法')
  await page.getByRole('button', { name: '新建对话' }).click()
  await send(page, '第二条消息')
  await page.getByRole('heading', { name: '新对话', exact: true }).waitFor()
  await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click()
  await page.getByRole('heading', { name: '保存的想法', exact: true }).waitFor()
  await rename(page, '保存的想法')
  assert.equal(await sidebar.locator('.conversation-item').first().textContent(), '保存的想法')
})

test(
  'Web keeps pins ordered across writes, reloads and conversation streams',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, sidebar } = await fixture(t)
    const create = page.getByRole('button', { name: '新建对话', exact: true })
    const rows = sidebar.locator('.conversation-item')
    const pinned = sidebar.locator('.history-group').filter({
      has: page.getByRole('button', { name: '置顶', exact: true }),
    })
    const older = sidebar.getByRole('button', { name: '较早的对话', exact: true })
    const heading = page.getByRole('heading', { level: 1 })
    await send(page, '较早的会话消息')
    await rename(page, '较早的对话')
    await create.click()
    await send(page, '最近的会话消息')
    await rename(page, '最近的对话')
    await older.click()
    await conversationAction(page, '置顶会话')
    await pinned.getByRole('button', { name: '较早的对话', exact: true }).waitFor()
    assert.deepEqual(await rows.allTextContents(), ['较早的对话', '最近的对话'])
    assert.equal(await older.getAttribute('aria-description'), '已置顶')

    await pinned.getByRole('button', { name: '置顶', exact: true }).click()
    await older.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: '搜索对话', exact: true }).click()
    const palette = page.getByRole('dialog', { name: '对话搜索', exact: true })
    const search = palette.getByRole('combobox', { name: '搜索对话标题', exact: true })
    const results = palette.getByRole('listbox', { name: '对话搜索结果', exact: true })
    await search.fill('较早')
    await results.getByRole('option', { name: '较早的对话', exact: true }).waitFor()
    assert.equal(await results.getByRole('option').count(), 1)
    await search.press('Escape')
    await palette.waitFor({ state: 'hidden' })
    await older.waitFor({ state: 'hidden' })
    await pinned.getByRole('button', { name: '置顶', exact: true }).click()

    await rows.last().click()
    await rename(page, '新的最近对话')
    assert.deepEqual(await rows.allTextContents(), ['较早的对话', '新的最近对话'])

    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await conversationAction(page, '取消置顶')
    await pinned.waitFor({ state: 'hidden' })
    assert.deepEqual(await rows.allTextContents(), ['新的最近对话', '较早的对话'])
    assert.equal(await heading.textContent(), '较早的对话')
    assert.equal(await older.getAttribute('aria-current'), 'page')

    api.setBehavior('hold')
    const submitted = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/runs'),
    )
    await send(page, '生成期间置顶')
    const run = await (await submitted).json()
    const oldEvents = api.deferNextRead(`/runs/${run.id}/events`)
    try {
      const oldRequest = await oldEvents.started
      const delivered = page.waitForResponse((response) => response.request() === oldRequest)
      await conversationAction(page, '置顶会话')
      await pinned.getByRole('button', { name: '较早的对话', exact: true }).waitFor()
      api.setBehavior('complete')
      oldEvents.resume()
      await delivered
      await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
      await pinned.getByRole('button', { name: '较早的对话', exact: true }).waitFor()
      assert.equal(await older.getAttribute('aria-description'), '已置顶')
    } finally {
      oldEvents.resume()
    }
  },
)

test(
  'Web reorders only pinned chats and refreshes a stale drop target',
  { timeout: 30_000 },
  async (t) => {
    const { page, input, sidebar } = await fixture(t)
    const create = page.getByRole('button', { name: '新建对话', exact: true })
    const rows = sidebar.locator('.conversation-item')
    const pinned = sidebar.locator('.pinned-conversation .conversation-item')
    const grip = sidebar.getByRole('button', { name: '排序「置顶甲」', exact: true })
    const c = sidebar.getByRole('button', { name: '置顶丙', exact: true })
    const requests = []
    page.on('request', (request) => {
      if (request.method() === 'PUT' && request.url().endsWith('/pin-order'))
        requests.push(request.postDataJSON())
    })
    for (const title of ['置顶甲', '置顶乙', '置顶丙', '普通会话']) {
      await create.click()
      await send(page, title)
      await rename(page, title)
      if (title !== '普通会话') {
        await conversationAction(page, '置顶会话')
        await sidebar
          .getByRole('button', { name: title, exact: true })
          .and(page.locator('[aria-description="已置顶"]'))
          .waitFor()
      }
    }
    await grip.waitFor()
    assert.deepEqual(await rows.allTextContents(), ['置顶丙', '置顶乙', '置顶甲', '普通会话'])
    await input.fill('排序时保留当前草稿')

    async function startDrag() {
      const { x, y, width, height } = await grip.boundingBox()
      await page.mouse.move(x + width / 2, y + height / 2)
      await page.mouse.down()
    }

    const target = await c.boundingBox()
    await startDrag()
    await page.mouse.move(target.x + 40, target.y + 3, { steps: 6 })
    await sidebar
      .locator('[data-drop="before"]')
      .filter({
        has: page.getByRole('button', { name: '置顶丙', exact: true }),
      })
      .waitFor()
    await page.mouse.up()
    await sidebar.getByText('「置顶甲」已移到置顶第 1 位', { exact: true }).waitFor()
    assert.deepEqual(await rows.allTextContents(), ['置顶甲', '置顶丙', '置顶乙', '普通会话'])
    assert.equal(requests[0].position, 'before')
    assert.equal(await input.inputValue(), '排序时保留当前草稿')
    await page.getByRole('heading', { name: '普通会话', exact: true }).waitFor()

    const last = await sidebar.getByRole('button', { name: '置顶乙', exact: true }).boundingBox()
    await startDrag()
    await page.mouse.move(last.x + 40, last.y + last.height - 3, { steps: 6 })
    await sidebar.locator('[data-drop="after"]').waitFor()
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await sidebar.locator('[data-drop]').waitFor({ state: 'hidden' })
    assert.equal(requests.length, 1)

    const recent = await sidebar
      .getByRole('button', { name: '普通会话', exact: true })
      .boundingBox()
    await startDrag()
    await page.mouse.move(recent.x + 40, recent.y + recent.height / 2, { steps: 6 })
    await page.mouse.up()
    assert.equal(requests.length, 1)

    await grip.press('ArrowDown')
    await sidebar.getByText('「置顶甲」已移到置顶第 2 位', { exact: true }).waitFor()
    assert.deepEqual(await pinned.allTextContents(), ['置顶丙', '置顶甲', '置顶乙'])
    await page.waitForFunction(
      () => window.document.activeElement?.getAttribute('aria-label') === '排序「置顶甲」',
    )
    await sidebar.getByRole('button', { name: '置顶乙', exact: true }).click()
    await rename(page, '置顶乙已改名')
    assert.deepEqual(await pinned.allTextContents(), ['置顶丙', '置顶甲', '置顶乙已改名'])

    await page.getByRole('button', { name: '搜索对话', exact: true }).click()
    const palette = page.getByRole('dialog', { name: '对话搜索', exact: true })
    const search = palette.getByRole('combobox', { name: '搜索对话标题' })
    const results = palette.getByRole('listbox', { name: '对话搜索结果', exact: true })
    await search.fill('置顶')
    assert.equal(await results.getByRole('option').count(), 3)
    await search.press('Escape')
    await palette.waitFor({ state: 'hidden' })
    await grip.waitFor()
    await page.reload()
    await grip.waitFor()
    assert.deepEqual(await pinned.allTextContents(), ['置顶丙', '置顶甲', '置顶乙已改名'])

    // Another client unpins the target while this sidebar still shows its old order.
    assert.equal(
      await page.evaluate(async () => {
        const path = '/api/v1/conversations'
        const items = await (await fetch(path)).json()
        const c = items.find(({ title }) => title === '置顶丙')
        return (
          await fetch(`${path}/${c.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pinned: false }),
          })
        ).status
      }),
      200,
    )
    await grip.press('ArrowUp')
    await page.getByRole('alert').filter({ hasText: '置顶列表已变化' }).waitFor()
    assert.deepEqual(await pinned.allTextContents(), ['置顶甲', '置顶乙已改名'])
  },
)

test(
  'Web touch dragging scrolls a narrow pinned list and saves the visible drop',
  { timeout: 25_000 },
  async (t) => {
    const { page } = await fixture(t, undefined, {
      viewport: { width: 390, height: 500 },
      hasTouch: true,
      isMobile: true,
    })
    await page.evaluate(async () => {
      const base = '/api/v1/conversations'
      for (let index = 1; index <= 14; index++) {
        const { id } = await (await fetch(base, { method: 'POST' })).json()
        await fetch(`${base}/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: `置顶会话 ${index}`, pinned: true }),
        })
      }
    })
    await page.reload()
    await page.getByRole('button', { name: '展开侧栏', exact: true }).tap()
    const drawer = page.getByRole('dialog', { name: '会话导航' })
    const history = drawer.getByRole('navigation', { name: '对话列表' })
    const grip = history.getByRole('button', { name: '排序「置顶会话 14」', exact: true })
    await grip.and(page.locator(':not([aria-disabled="true"])')).waitFor()
    await drawer.evaluate(async (panel) => {
      await Promise.allSettled(panel.getAnimations().map((animation) => animation.finished))
    })
    const source = await grip.boundingBox()
    const viewport = await history.boundingBox()
    const x = Math.round(source.x + source.width / 2)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y: Math.round(source.y + source.height / 2) }],
    })
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: Math.round(viewport.y + viewport.height - 18) }],
    })
    await history
      .locator('[data-drop="after"]')
      .filter({
        has: page.getByRole('button', { name: '置顶会话 1', exact: true }),
      })
      .waitFor()
    assert.ok((await history.evaluate((element) => element.scrollTop)) > 0)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await history.getByText('「置顶会话 14」已移到置顶第 14 位', { exact: true }).waitFor()
    assert.equal(await history.locator('.conversation-item').last().textContent(), '置顶会话 14')
  },
)
