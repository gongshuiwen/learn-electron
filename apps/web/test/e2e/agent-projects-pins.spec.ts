import type { ServerResponse } from 'node:http'
import type { Locator, Page } from '@playwright/test'
import type { Conversation } from '@/api'
import { observeDraftSaves } from '../../../../test/helpers/draft-saves.mjs'
import {
  conversationAction,
  expect,
  rename,
  send,
  test,
  type AppFixture,
  type EventStreamHandler,
  type OpenAppOptions,
} from './fixtures'

interface AgentWindow extends Window {
  savedChatDraft?: { text?: string }
}

const agentTimestamp = '2026-01-01T00:00:00.000Z'
const agentConversation: Conversation = {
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

type ToolStepFixture = Record<string, unknown>

function agentView(sequence: number, toolSteps: ToolStepFixture[], status = 'running') {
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

function agentEvent(event: Record<string, unknown>): string {
  const data = { apiVersion: 1, conversationId: agentConversation.id, runId: agentRun.id, ...event }
  return `event: ${String(event.type)}\ndata: ${JSON.stringify(data)}\n\n`
}

function agentSnapshotEvent(snapshot: ReturnType<typeof agentView>): string {
  return agentEvent({ type: 'snapshot', snapshot, sequence: snapshot.sequence })
}

function agentToolsEvent(sequence: number, toolSteps: ToolStepFixture[]): string {
  return agentEvent({
    type: 'message.tools_updated',
    sequence,
    messageId: agentMessageId,
    toolSteps,
  })
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  return box!
}

async function agentPage(
  openApp: (options?: OpenAppOptions) => Promise<AppFixture>,
  readSnapshot: () => ReturnType<typeof agentView>,
): Promise<Page> {
  const { page } = await openApp()
  await page.route('**/api/v1/conversations', (route) =>
    route.fulfill({ json: [agentConversation] }),
  )
  await page.route(`**${agentConversationPath}`, (route) => route.fulfill({ json: readSnapshot() }))
  return page
}

// Keep the HTTP streams open so each test controls when snapshots arrive.
async function agentStreams(
  setEventStreamHandler: (path: string, handler?: EventStreamHandler) => void,
  page: Page,
  count: number,
): Promise<Array<Promise<ServerResponse>>> {
  const connections = Array.from({ length: count }, () => Promise.withResolvers<ServerResponse>())
  let next = 0
  setEventStreamHandler(agentEventsPath, (response) => {
    const connection = connections[next++]
    if (!connection) {
      response.writeHead(503).end()
      return
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.flushHeaders()
    connection.resolve(response)
  })
  await page.route(`**${agentEventsPath}`, (route) => route.continue())
  return connections.map(({ promise }) => promise)
}

test('pauses Agent approvals until a reconnect snapshot and reconciles decisions with HTTP and SSE', async ({
  openApp,
  setEventStreamHandler,
}) => {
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
    [...previousSteps, { tool: 'delete_file', path: file, status: 'completed', appliedDiff: diff }],
    'completed',
  )

  let snapshot = initial
  let snapshotReads = 0
  let decisions = 0
  const firstReply = Promise.withResolvers<void>()
  const approvalPath = `/api/v1/runs/${agentRun.id}/approval`
  const page = await agentPage(openApp, () => {
    snapshotReads++
    return snapshot
  })

  const [initialStream, reconnectedStream, reloadedStream] = await agentStreams(
    setEventStreamHandler,
    page,
    3,
  )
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
  const submitDecision = async (button: Locator) => {
    const [request] = await Promise.all([
      page.waitForRequest(
        (request) =>
          request.method() === 'POST' && new URL(request.url()).pathname === approvalPath,
      ),
      button.click(),
    ])
    return request.postDataJSON() as unknown
  }

  try {
    await page.reload()
    const commandPreview = page.getByRole('region', { name: '命令预览' })
    const approveCommand = commandPreview.getByRole('button', { name: '批准并执行', exact: true })
    const reject = commandPreview.getByRole('button', { name: '拒绝', exact: true })
    await expect(commandPreview.getByLabel('程序')).toHaveText(command.approval.program)
    await expect(commandPreview.getByText(command.path, { exact: true })).toBeVisible()
    expect(await commandPreview.getByLabel('命令参数').locator('li').allTextContents()).toEqual(
      command.approval.args,
    )
    const first = await initialStream!
    await expect(approveCommand).toBeDisabled()
    first.write(agentSnapshotEvent(initial))
    await expect(approveCommand).toBeEnabled()

    first.end()
    const [resumed] = await Promise.all([
      reconnectedStream!,
      page.waitForResponse(`**${agentEventsPath}`),
    ])
    const paused = page.getByRole('status').filter({ hasText: '审批已暂停' })
    await expect(paused).toBeVisible()
    await expect(approveCommand).toBeDisabled()
    await expect(reject).toBeDisabled()
    resumed.write(agentSnapshotEvent(initial))
    await expect(reject).toBeEnabled()
    expect(await submitDecision(reject)).toEqual({
      approvalId: command.approval.id,
      decision: 'reject',
    })
    snapshot = next
    resumed.write(agentToolsEvent(next.sequence, nextSteps))

    const patch = page.getByRole('region', { name: '补丁预览' })
    const approve = patch.getByRole('button', { name: '批准并删除', exact: true })
    await expect(commandPreview).toBeHidden()
    await expect(patch.getByRole('heading', { name: '审批删除文件', exact: true })).toBeVisible()
    await expect(patch.getByText(file, { exact: true })).toBeVisible()
    await expect(
      patch.getByLabel('补丁差异').locator('.project-diff-line[data-change="−"] > span').last(),
    ).toHaveText('mode = old')
    await expect(approve).toBeDisabled()
    const readsBeforeReply = snapshotReads
    firstReply.resolve()
    await expect(approve).toBeEnabled()
    expect(snapshotReads).toBe(readsBeforeReply)

    await page.reload()
    const reloaded = await reloadedStream!
    reloaded.write(agentSnapshotEvent(next))
    await expect(approve).toBeEnabled()
    await expect(
      patch.getByLabel('补丁差异').locator('.project-diff-line[data-change="−"] > span').last(),
    ).toHaveText('mode = old')
    expect(await submitDecision(approve)).toEqual({
      approvalId: deletion.approval.id,
      decision: 'approve',
    })
    await expect(page.getByRole('alert').filter({ hasText: '审批已失效' })).toBeVisible()
    await expect(approve).toBeDisabled()
    reloaded.write(agentToolsEvent(3, newSteps))
    await expect(approve).toBeEnabled()

    const readsBeforeApproval = snapshotReads
    expect(await submitDecision(approve)).toEqual({
      approvalId: newDeletion.approval.id,
      decision: 'approve',
    })
    await expect(patch).toBeHidden()
    expect(snapshotReads).toBe(readsBeforeApproval + 1)

    await page.reload()
    await expect(page.getByRole('button', { name: '展开工作台', exact: true })).toHaveAttribute(
      'data-count',
      '3',
    )
    const assistantReply = page.getByRole('article', { name: '助手回复' })
    const processHeader = assistantReply.locator('[data-slot="process-header"]')
    await expect(processHeader).toHaveAttribute('aria-expanded', 'false')
    await processHeader.click()
    await expect(processHeader).toHaveAttribute('aria-expanded', 'true')
    const roundToggle = assistantReply.locator('[data-slot="process-round-past"] > button').first()
    await roundToggle.click()
    const deletedRow = assistantReply
      .locator('[data-slot="process-action-row"]')
      .filter({ hasText: '删除', hasNotText: '已拒绝' })
    await expect(deletedRow).toBeVisible()
    await deletedRow.click()
    await expect(
      page.getByLabel('已应用补丁').locator('.project-diff-line[data-change="−"] > span').last(),
    ).toHaveText('mode = old')
    expect(decisions).toBe(3)
  } finally {
    firstReply.resolve()
  }
})

test('persists project drafts and permission overrides across reloads and migrates legacy project badges', async ({
  openApp,
}) => {
  const { page, api, sidebar, input } = await openApp({
    configure: (fake) => {
      fake.enableProjects()
      fake.registerProject('sample-project', 'Sample project', 'sample-project')
    },
    preparePage: async (page) => {
      await page.addInitScript(() => {
        const menuState = {
          version: '1.0.0',
          zoomPercent: 100,
          fullScreen: false,
          alwaysOnTop: false,
          launchAtLogin: { available: false, enabled: false },
          wakeShortcut: { available: false, enabled: false, accelerator: 'Ctrl+Alt+E' },
        }
        window.electronAPI = {
          apiBaseUrl: window.location.origin,
          platform: 'win32',
          desktopMenu: {
            getState: () => Promise.resolve(menuState),
            runAction: () => Promise.resolve(menuState),
            onStateChange: () => () => {},
          },
          pickProjectDirectory: () => Promise.resolve(null),
          confirmProject: () => Promise.reject(new Error('unused')),
          discardProjectSelection: () => Promise.resolve(),
          getProjectDirectory: () => Promise.resolve('C:/fixtures/sample-project'),
          syncWindowTheme: () => Promise.resolve(),
          copyText: () => Promise.resolve(),
          openExternalUrl: () => Promise.resolve(),
        }
      })
    },
  })
  const rail = page.getByRole('navigation', { name: '空间导航', exact: true })
  const projectRailBtn = rail.getByRole('button', { name: 'Sample project', exact: true })
  const add = page.getByRole('button', { name: '在「Sample project」中新建对话', exact: true })

  await projectRailBtn.click()
  await add.click()
  await observeDraftSaves(page)
  const permissionTrigger = page.getByRole('button', { name: '选择会话执行权限', exact: true })
  await expect(permissionTrigger).toHaveText('自动编辑')
  await permissionTrigger.click()
  await page.getByRole('menuitemradio', { name: /只读/ }).click()
  await expect(permissionTrigger).toHaveText('只读')
  await input.fill('项目首条消息')
  await page.waitForFunction(() => (window as AgentWindow).savedChatDraft?.text === '项目首条消息')
  await expect(
    sidebar.getByRole('button', { name: '草稿（Sample project）：项目首条消息', exact: true }),
  ).toBeVisible()
  await page.evaluate(() =>
    localStorage.setItem(
      'ashore.project-badges.v1',
      JSON.stringify({ 'sample-project': { abbr: 'LX', hue: 'moss' } }),
    ),
  )

  await page.reload()
  await expect(input).toHaveValue('项目首条消息')
  await expect(permissionTrigger).toHaveText('只读')
  await expect(projectRailBtn.locator('.project-badge')).toHaveText('LX')
  await expect(projectRailBtn.locator('.project-badge')).toHaveAttribute('data-hue', 'moss')
  expect(await page.evaluate(() => localStorage.getItem('ashore.project-badges.v1'))).toBeNull()
  expect(
    await page.evaluate(async () => (await fetch('/api/v1/projects')).json() as Promise<unknown>),
  ).toEqual([
    {
      id: 'sample-project',
      name: 'Sample project',
      workspaceName: 'sample-project',
      shortName: 'LX',
      color: 'moss',
    },
  ])
  await expect(sidebar.locator('.conversation-item')).toHaveCount(0)

  api.setBehavior('request-error')
  await send(page, '项目首条消息')
  await expect(page.getByRole('alert').filter({ hasText: '模型服务暂时不可用' })).toBeVisible()
  await expect(input).toHaveValue('项目首条消息')
  await expect(sidebar.locator('.conversation-item')).toHaveCount(0)
  const { requestId, draftId } = api.lastRequest!

  api.setBehavior('complete')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await expect(
    page.getByRole('article', { name: '你的消息' }).getByText('项目首条消息'),
  ).toBeVisible()
  await expect(sidebar.getByRole('region', { name: '未发送草稿', exact: true })).toHaveCount(0)
  expect(api.lastRequest?.requestId).not.toBe(requestId)
  expect(api.lastRequest?.draftId).toBe(draftId)
  expect(api.lastRequest?.projectId).toBe('sample-project')
  expect(api.lastRequest?.executionMode).toBe('read_only')
  await expect(permissionTrigger).toHaveText('只读')
})

test('reorders only pinned chats across reloads and refreshes a stale drop target', async ({
  openApp,
}) => {
  const { page, input, sidebar } = await openApp()
  const rows = sidebar.locator('.conversation-item')
  const pinned = sidebar.locator('.pinned-conversation .conversation-item')
  const grip = sidebar.getByRole('button', { name: '排序「置顶甲」', exact: true })
  const c = sidebar.getByRole('button', { name: '置顶丙', exact: true })
  const requests: Array<{ targetId: string; position: string }> = []
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().endsWith('/pin-order'))
      requests.push(request.postDataJSON() as { targetId: string; position: string })
  })
  await page.evaluate(async () => {
    const base = '/api/v1/conversations'
    const headers = { 'Content-Type': 'application/json' }
    for (const [title, isPinned] of [
      ['置顶甲', true],
      ['置顶乙', true],
      ['置顶丙', true],
      ['普通会话', false],
    ] as const) {
      const { id } = (await (
        await fetch(base, { method: 'POST', headers, body: '{}' })
      ).json()) as {
        id: string
      }
      await fetch(`${base}/${id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ title, ...(isPinned ? { pinned: true } : {}) }),
      })
    }
  })
  await page.reload()
  await sidebar.getByRole('button', { name: '普通会话', exact: true }).click()
  await expect(grip).toBeVisible()
  expect(await rows.allTextContents()).toEqual(['置顶丙', '置顶乙', '置顶甲', '普通会话'])
  await input.fill('排序时保留当前草稿')

  async function startDrag() {
    const { x, y, width, height } = await boxOf(grip)
    await page.mouse.move(x + width / 2, y + height / 2)
    await page.mouse.down()
  }

  const target = await boxOf(c)
  await startDrag()
  await page.mouse.move(target.x + 40, target.y + 3, { steps: 6 })
  await expect(
    sidebar.locator('[data-drop="before"]').filter({
      has: page.getByRole('button', { name: '置顶丙', exact: true }),
    }),
  ).toBeVisible()
  await page.mouse.up()
  await expect(sidebar.getByText('「置顶甲」已移到置顶第 1 位', { exact: true })).toBeVisible()
  expect(await rows.allTextContents()).toEqual(['置顶甲', '置顶丙', '置顶乙', '普通会话'])
  expect(requests[0]?.position).toBe('before')
  await expect(input).toHaveValue('排序时保留当前草稿')
  await expect(page.getByRole('heading', { name: '普通会话', exact: true })).toBeVisible()

  const last = await boxOf(sidebar.getByRole('button', { name: '置顶乙', exact: true }))
  await startDrag()
  await page.mouse.move(last.x + 40, last.y + last.height - 3, { steps: 6 })
  await expect(sidebar.locator('[data-drop="after"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(sidebar.locator('[data-drop]')).toBeHidden()
  expect(requests).toHaveLength(1)

  const recent = await boxOf(sidebar.getByRole('button', { name: '普通会话', exact: true }))
  await startDrag()
  await page.mouse.move(recent.x + 40, recent.y + recent.height / 2, { steps: 6 })
  await page.mouse.up()
  expect(requests).toHaveLength(1)

  await grip.press('ArrowDown')
  await expect(sidebar.getByText('「置顶甲」已移到置顶第 2 位', { exact: true })).toBeVisible()
  expect(await pinned.allTextContents()).toEqual(['置顶丙', '置顶甲', '置顶乙'])
  await expect(grip).toBeFocused()
  await sidebar.getByRole('button', { name: '置顶乙', exact: true }).click()
  await rename(page, '置顶乙已改名')
  expect(await pinned.allTextContents()).toEqual(['置顶丙', '置顶甲', '置顶乙已改名'])

  await page.reload()
  await expect(grip).toBeVisible()
  expect(await pinned.allTextContents()).toEqual(['置顶丙', '置顶甲', '置顶乙已改名'])

  // Another client unpins the target while this sidebar still shows its old order.
  expect(
    await page.evaluate(async () => {
      const path = '/api/v1/conversations'
      const items = (await (await fetch(path)).json()) as Array<{ id: string; title: string }>
      const targetItem = items.find(({ title }) => title === '置顶丙')!
      return (
        await fetch(`${path}/${targetItem.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pinned: false }),
        })
      ).status
    }),
  ).toBe(200)
  await grip.press('ArrowUp')
  await expect(page.getByRole('alert').filter({ hasText: '置顶列表已变化' })).toBeVisible()
  expect(await pinned.allTextContents()).toEqual(['置顶甲', '置顶乙已改名'])

  // Unpinning after reload returns the active conversation to the unpinned list while keeping selection.
  await sidebar.getByRole('button', { name: '置顶乙已改名', exact: true }).click()
  await conversationAction(page, '取消置顶')
  await expect(sidebar.getByRole('button', { name: '置顶甲', exact: true })).toHaveAttribute(
    'aria-description',
    '已置顶',
  )
  await expect(
    sidebar.getByRole('button', { name: '置顶乙已改名', exact: true }),
  ).not.toHaveAttribute('aria-description', '已置顶')
  await expect(page.getByRole('heading', { name: '置顶乙已改名', exact: true })).toBeVisible()
  await expect(sidebar.getByRole('button', { name: '置顶乙已改名', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
})

test('touch dragging scrolls a narrow pinned list and saves the visible drop', async ({
  openApp,
}) => {
  const { page } = await openApp({
    contextOptions: {
      viewport: { width: 390, height: 500 },
      hasTouch: true,
      isMobile: true,
    },
  })
  await page.evaluate(async () => {
    const base = '/api/v1/conversations'
    for (let index = 1; index <= 14; index++) {
      const { id } = (await (await fetch(base, { method: 'POST' })).json()) as { id: string }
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
  await expect(grip).not.toHaveAttribute('aria-disabled', 'true')
  await drawer.evaluate(async (panel) => {
    await Promise.allSettled(panel.getAnimations().map((animation) => animation.finished))
  })
  const source = await boxOf(grip)
  const viewport = await boxOf(history)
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
  await expect(
    history.locator('[data-drop="after"]').filter({
      has: page.getByRole('button', { name: '置顶会话 1', exact: true }),
    }),
  ).toBeVisible()
  expect(await history.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(
    history.getByText('「置顶会话 14」已移到置顶第 14 位', { exact: true }),
  ).toBeVisible()
  await expect(history.locator('.conversation-item').last()).toHaveText('置顶会话 14')
})
