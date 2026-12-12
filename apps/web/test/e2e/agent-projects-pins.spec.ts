import type { ServerResponse } from 'node:http'
import type { Locator, Page } from '@playwright/test'
import type { Conversation, Run } from '@/api'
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
import type { ProjectRegistration, ProjectSelection } from '@ashore/native-bridge'

interface AgentWindow extends Window {
  chooseFixtureProject?: () => Promise<ProjectSelection | null>
  confirmFixtureProject?: (selectionId: string, name: string) => Promise<ProjectRegistration>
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
    expect(await commandPreview.getByLabel('命令参数').locator('li').allTextContents()).toEqual(
      command.approval.args,
    )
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
    await expect(page.getByRole('button', { name: '展开随行审阅台', exact: true })).toHaveAttribute(
      'data-count',
      '3',
    )
    const assistantReply = page.getByRole('article', { name: '助手回复' })
    const processHeader = assistantReply.locator('[data-slot="process-header"]')
    await expect(processHeader).toHaveAttribute('aria-expanded', 'false')
    await processHeader.click()
    await expect(processHeader).toHaveAttribute('aria-expanded', 'true')
    const deletedChip = assistantReply.getByRole('button').filter({ hasText: '已删除' })
    await expect(deletedChip).toBeVisible()
    await deletedChip.click()
    await expect(
      page.getByLabel('已应用补丁').locator('.project-diff-line[data-change="−"] > span').last(),
    ).toHaveText('mode = old')
    expect(decisions).toBe(3)
  } finally {
    firstReply.resolve()
  }
})

test('pauses a file approval and clears it when the reconnect snapshot is interrupted', async ({
  openApp,
  setEventStreamHandler,
}) => {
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
  const page = await agentPage(openApp, () => initial)
  const [initialStream, reconnectedStream] = await agentStreams(setEventStreamHandler, page, 2)

  await page.reload()
  const first = await initialStream!
  first.write(agentSnapshotEvent(initial))
  const reply = page.getByRole('article', { name: '助手回复' })
  const patch = page.getByRole('region', { name: '补丁预览' })
  const approve = patch.getByRole('button', { name: '批准并创建', exact: true })
  await expect(approve).toBeEnabled()

  first.end()
  const resumed = await reconnectedStream!
  await expect(reply.getByRole('status').filter({ hasText: '审批已暂停' })).toBeVisible()
  await expect(
    patch.getByLabel('补丁差异').locator('.project-diff-line[data-change="+"] > span').last(),
  ).toHaveText('待审批内容')
  await expect(approve).toBeDisabled()
  await expect(patch.getByRole('button', { name: '拒绝', exact: true })).toBeDisabled()

  resumed.end(agentSnapshotEvent(interrupted))
  await expect(reply.getByText('服务中断，任务已结束', { exact: true })).toBeVisible()
  await expect(patch).toBeHidden()
  const processHeader = reply.locator('[data-slot="process-header"]')
  await expect(processHeader).toHaveAttribute('aria-expanded', 'false')
  await processHeader.click()
  await expect(reply.getByText('已中断', { exact: true })).toBeVisible()
  await expect(reply.getByText(file, { exact: true })).toBeVisible()
  await expect(reply).toHaveCount(1)
  await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('服务恢复后继续')
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled()
})

for (const [status, commandLabel, result] of [
  ['completed', '执行完成', '退出码 0'],
  ['interrupted', '命令结果待核对', '命令结果待核对'],
] as const) {
  test(`restores an Agent command ${status} while disconnected`, async ({ openApp }) => {
    const command = { tool: 'run_command', path: '.', status: 'applying' }
    const initial = agentView(1, [command], status === 'interrupted' ? 'cancelling' : 'running')
    const ended = agentView(2, [{ ...command, status, summary: result }], status)
    const page = await agentPage(openApp, () => initial)
    const latest = Promise.withResolvers<ReturnType<typeof agentView>>()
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
      await expect(reply.getByText(waiting, { exact: true })).toBeVisible()
      await expect(reply.getByText(result, { exact: false })).toHaveCount(0)

      latest.resolve(ended)
      const processHeader = reply.locator('[data-slot="process-header"]')
      await expect(processHeader).toHaveAttribute('aria-expanded', 'false')
      await expect(reply.getByRole('button', { name: '立即重连' })).toBeHidden()
      await processHeader.click()
      if (status === 'completed') {
        await expect(reply.getByText(waiting, { exact: true })).toHaveCount(0)
        await reply.locator('[data-slot="process-artifact-chip"]').click()
        const commandRegion = page.getByRole('region', { name: '命令记录' })
        await expect(commandRegion.getByText(commandLabel, { exact: true })).toBeVisible()
        await expect(commandRegion.getByText(result, { exact: true })).toBeVisible()
      } else {
        await expect(reply.getByRole('status').filter({ hasText: commandLabel })).toBeVisible()
      }
      await expect(reply).toHaveCount(1)
      await expect(reply.getByText('服务中断，任务已结束', { exact: true })).toHaveCount(
        status === 'interrupted' ? 1 : 0,
      )
    } finally {
      latest.resolve(ended)
    }
  })
}

async function installDesktopProjectApi(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const win = window as AgentWindow
    const menuState = {
      version: '1.0.0',
      zoomPercent: 100,
      fullScreen: false,
      alwaysOnTop: false,
      launchAtLogin: { available: false, enabled: false },
      wakeShortcut: { available: true, enabled: false, accelerator: 'Ctrl+Alt+E' },
    }
    const stateListeners = new Set<(state: typeof menuState) => void>()
    const snapshotMenuState = () => ({
      ...menuState,
      launchAtLogin: { ...menuState.launchAtLogin },
      wakeShortcut: { ...menuState.wakeShortcut },
    })
    const broadcastState = () => {
      const next = snapshotMenuState()
      for (const listener of stateListeners) listener(next)
      return next
    }
    win.electronAPI = {
      apiBaseUrl: win.location.origin,
      platform: 'win32',
      desktopMenu: {
        getState: () => Promise.resolve(snapshotMenuState()),
        runAction: (action) => {
          if (action === 'toggle-fullscreen') {
            menuState.fullScreen = !menuState.fullScreen
          } else if (action === 'toggle-always-on-top') {
            menuState.alwaysOnTop = !menuState.alwaysOnTop
          } else if (action === 'zoom-in') {
            menuState.zoomPercent = Math.min(200, menuState.zoomPercent + 10)
          } else if (action === 'zoom-out') {
            menuState.zoomPercent = Math.max(50, menuState.zoomPercent - 10)
          } else if (action === 'reset-zoom') {
            menuState.zoomPercent = 100
          } else if (action === 'toggle-wake-shortcut') {
            menuState.wakeShortcut.enabled = !menuState.wakeShortcut.enabled
          }
          return Promise.resolve(broadcastState())
        },
        onStateChange: (listener) => {
          stateListeners.add(listener)
          return () => {
            stateListeners.delete(listener)
          }
        },
      },
      pickProjectDirectory: () =>
        win.chooseFixtureProject ? win.chooseFixtureProject() : Promise.resolve(null),
      confirmProject: (selectionId, name) =>
        win.confirmFixtureProject?.(selectionId, name) ??
        Promise.reject(new Error('Project was not selected')),
      discardProjectSelection: () => Promise.resolve(),
      getProjectDirectory: () => Promise.resolve('C:/fixtures/sample-project'),
      syncWindowTheme: () => Promise.resolve(),
      copyText: () => Promise.resolve(),
      openExternalUrl: () => Promise.resolve(),
    }
  })
}

test('creates projects, persists project drafts across reloads and scopes chats on the rail', async ({
  openApp,
}) => {
  const { page, api, sidebar, input } = await openApp({
    configure: (fake) => fake.enableProjects(),
  })
  const canceled = Promise.withResolvers<ProjectSelection | null>()
  const directorySelection: ProjectSelection = {
    selectionId: 'fixture-selection',
    directory: 'C:/fixtures/sample-project',
    workspaceName: 'sample-project',
  }
  let firstSelection = true
  await page.exposeFunction('chooseFixtureProject', () => {
    if (!firstSelection) return directorySelection
    firstSelection = false
    return canceled.promise
  })
  await page.exposeFunction('confirmFixtureProject', (id: string, name: string) => {
    expect(id).toBe(directorySelection.selectionId)
    return {
      project: api.registerProject('sample-project', name, directorySelection.workspaceName),
      created: true,
    }
  })
  await installDesktopProjectApi(page)
  await page.setViewportSize({ width: 1280, height: 760 })
  await page.reload()
  await input.fill('原对话草稿')
  const createProject = page.getByRole('button', { name: '添加项目', exact: true })
  const originalUrl = page.url()
  await createProject.click()
  await expect(createProject).toBeDisabled()
  canceled.resolve(null)
  await expect(createProject).toBeEnabled()
  await expect(input).toHaveValue('原对话草稿')
  expect(page.url()).toBe(originalUrl)

  await page.setViewportSize({ width: 390, height: 720 })
  await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
  await createProject.click()
  const confirmation = page.getByRole('dialog', { name: '添加项目', exact: true })
  await expect(confirmation.getByRole('textbox', { name: '项目名称' })).toHaveValue(
    'sample-project',
  )
  await confirmation.getByRole('button', { name: '取消', exact: true }).click()
  await expect(createProject).toBeFocused()
  await createProject.click()
  await confirmation.getByRole('textbox', { name: '项目名称' }).fill('Sample project')
  await confirmation.getByRole('button', { name: '添加项目', exact: true }).click()
  const rail = page.getByRole('navigation', { name: '空间导航', exact: true })
  const projectRailBtn = rail.getByRole('button', { name: 'Sample project', exact: true })
  const add = page.getByRole('button', { name: '在「Sample project」中新建对话', exact: true })
  await expect(
    page.getByRole('heading', { name: '你想在项目里做什么？', exact: true }),
  ).toBeVisible()
  await expect(input).toHaveValue('')
  await expect(input).toBeFocused()

  await page.setViewportSize({ width: 1280, height: 760 })
  await expect(projectRailBtn).toHaveAttribute('aria-current', 'page')
  await expect(add).toHaveAttribute('data-active', 'true')
  await expect(page.locator('.sidebar-primary-action')).toHaveCount(0)
  await expect(sidebar.locator('.conversation-item')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '添加附件' })).toHaveCount(0)
  const projectStarter = page.getByRole('button', { name: '梳理项目结构', exact: true })
  await expect(projectStarter).toBeVisible()
  await projectStarter.click()
  await expect(input).toHaveValue('帮我梳理这个项目的目录结构和核心模块，')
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
  await add.click()
  await page.evaluate(() =>
    localStorage.setItem(
      'ashore.project-badges.v1',
      JSON.stringify({ 'sample-project': { abbr: 'LX', hue: 'moss' } }),
    ),
  )
  await page.reload()
  await expect(input).toHaveValue('项目首条消息')
  await expect(permissionTrigger).toHaveText('只读')
  await expect(add).toBeVisible()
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
  expect(
    await page.evaluate(
      async () => (await fetch('/api/v1/conversations')).json() as Promise<unknown[]>,
    ),
  ).toEqual([])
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
  await rename(page, '第一条会话')
  const first = sidebar.getByRole('button', { name: '第一条会话', exact: true })
  await expect(first).toBeVisible()
  await expect(first).toHaveAttribute('aria-current', 'page')
  expect(
    await first.evaluate((element) => ({
      beforeContent: window.getComputedStyle(element, '::before').content,
      boxShadow: window.getComputedStyle(element).boxShadow,
      backgroundColor: window.getComputedStyle(element).backgroundColor,
    })),
  ).toEqual({
    beforeContent: 'none',
    boxShadow: 'none',
    backgroundColor: expect.not.stringMatching(/^rgba\(0,\s*0,\s*0,\s*0\)$/),
  })
  const lockedPicker = page.getByRole('button', { name: '选择聊天模型', exact: true })
  await expect(lockedPicker).toHaveAttribute('aria-disabled', 'true')
  await expect(lockedPicker).toHaveAttribute('data-locked', 'true')
  await expect(lockedPicker.locator('[data-slot="model-lock-icon"]')).toHaveCount(1)
  await expect(lockedPicker.locator('svg:not([data-slot="model-lock-icon"])')).toHaveCount(0)
  await expect(lockedPicker).toHaveAttribute('title', /项目会话已绑定该模型/)

  // Desktop renders the unified 40px global symmetric top bar, keeps it mounted in fullscreen (hiding Pin with 0px vertical jump),
  // keeps DesktopAppMenu focused on window actions, and consolidates persistent desktop preferences into SettingsDialog.
  const topBar = page.locator('[data-slot="app-topbar"]')
  await expect(topBar).toBeVisible()
  expect((await topBar.boundingBox())!.height).toBe(40)
  await expect(topBar.locator('.chat-title')).toHaveText('第一条会话')
  await expect(page).toHaveTitle('第一条会话 · Ashore')
  const appMenuTrigger = topBar.getByRole('button', { name: '应用菜单', exact: true })
  await expect(appMenuTrigger).toBeVisible()
  await expect(topBar.locator('.ashore-mark')).toHaveCount(0)

  // Always-on-top pin toggles in place and non-100% zoom badge appears only when zoomed.
  const pinButton = topBar.getByRole('button', { name: '窗口置顶', exact: true })
  await expect(pinButton).toHaveAttribute('aria-pressed', 'false')
  await pinButton.click()
  const unpinButton = topBar.getByRole('button', { name: '取消窗口置顶', exact: true })
  await expect(unpinButton).toHaveAttribute('aria-pressed', 'true')
  await unpinButton.click()
  await expect(pinButton).toHaveAttribute('aria-pressed', 'false')

  await expect(topBar.locator('.desktop-bar-zoom-reset')).toHaveCount(0)
  await appMenuTrigger.click()
  const appMenu = page.getByRole('menu', { name: '应用菜单', exact: true })
  await expect(appMenu.getByRole('menuitemcheckbox')).toHaveCount(0)
  for (const [name, keys] of [
    ['进入全屏', ['F11']],
    ['重新加载', ['Ctrl', 'R']],
    ['开发者工具', ['Ctrl', 'Shift', 'I']],
    ['退出', ['Alt', 'F4']],
  ] as const) {
    const item = appMenu.getByRole('menuitem', { name, exact: true })
    await expect(item).toBeVisible()
    await expect(item.locator('[data-slot="kbd"]')).toHaveText([...keys])
  }
  const longestLabel = appMenu.getByText('开发者工具', { exact: true })
  expect(await longestLabel.evaluate((label) => label.scrollWidth <= label.clientWidth)).toBe(true)
  await expect(appMenu.getByRole('menuitem', { name: /更多|检查更新/ })).toHaveCount(0)
  await appMenu.getByRole('menuitem', { name: '放大', exact: true }).click()
  const zoomBadge = topBar.getByRole('button', { name: '重置缩放，当前 110%', exact: true })
  await expect(zoomBadge).toBeVisible()
  await page.keyboard.press('Escape')
  await zoomBadge.click()
  await expect(topBar.locator('.desktop-bar-zoom-reset')).toHaveCount(0)

  await appMenuTrigger.click()
  await appMenu.getByRole('menuitem', { name: '进入全屏', exact: true }).click()
  await expect(page.locator('.app-shell')).toHaveAttribute('data-window-fullscreen', 'true')
  await expect(topBar).toBeVisible()
  expect((await topBar.boundingBox())!.height).toBe(40)
  await expect(pinButton).toHaveCount(0)
  await page.evaluate(() => window.electronAPI!.desktopMenu.runAction('toggle-fullscreen'))
  await expect(pinButton).toBeVisible()

  await page.keyboard.press('Control+,')
  await expect(topBar.locator('[data-slot="app-topbar-title"]')).toHaveText('设置 · Ashore')
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await settingsDialog.getByRole('link', { name: '关于', exact: true }).click()
  await expect(settingsDialog.getByText('版本 v1.0.0', { exact: true })).toHaveCount(1)
  await expect(settingsDialog.getByRole('button', { name: '检查更新', exact: true })).toBeVisible()
  await expect(settingsDialog.getByRole('button', { name: '配置目录', exact: true })).toBeVisible()
  await settingsDialog.getByRole('link', { name: '快捷键', exact: true }).click()
  for (const [label, keys] of [
    ['Ctrl+N', ['Ctrl', 'N']],
    ['F11', ['F11']],
    ['Ctrl +/-/0', ['Ctrl', '+', '-', '0']],
    ['Ctrl+Alt+E', ['Ctrl', 'Alt', 'E']],
  ] as const) {
    const group = settingsDialog.getByRole('group', { name: label, exact: true })
    await expect(group.locator('[data-slot="kbd"]')).toHaveText([...keys])
  }
  const wakeSwitch = settingsDialog.getByRole('switch', { name: '全局唤起窗口', exact: true })
  await expect(wakeSwitch).toHaveAttribute('aria-checked', 'false')
  await wakeSwitch.click()
  await expect(wakeSwitch).toHaveAttribute('aria-checked', 'true')
  await settingsDialog.getByRole('button', { name: '关闭设置', exact: true }).click()
  await expect(settingsDialog).toBeHidden()

  const projectChip = page.getByRole('button', { name: '定位项目「Sample project」', exact: true })
  await expect(projectChip).toBeHidden()
  await topBar.getByRole('button', { name: '收起侧栏', exact: true }).click()
  await expect(projectChip).toBeVisible()
  await projectChip.click()
  await expect(projectChip).toBeHidden()
  await rail.getByRole('button', { name: '普通对话', exact: true }).click()
  await expect(first).toBeHidden()
  await expect(projectChip).toBeVisible()
  await rail.getByRole('button', { name: '全部对话', exact: true }).click()
  await expect(first).toBeVisible()
  await expect(projectChip).toBeVisible()
  await projectChip.click()
  await expect(projectRailBtn).toHaveAttribute('aria-current', 'page')
  await expect(projectChip).toBeHidden()
})

test('pins project conversations, searches across scopes and acts via sidebar row menus', async ({
  openApp,
}) => {
  const { page, sidebar } = await openApp({
    configure: (fake) => {
      fake.enableProjects()
      fake.registerProject('sample-project', 'Sample project')
    },
    preparePage: installDesktopProjectApi,
  })
  await page.setViewportSize({ width: 1280, height: 760 })
  const rail = page.getByRole('navigation', { name: '空间导航', exact: true })
  const projectRailBtn = rail.getByRole('button', { name: 'Sample project', exact: true })
  const add = page.getByRole('button', { name: '在「Sample project」中新建对话', exact: true })

  await projectRailBtn.click()
  await add.click()
  await send(page, '项目首条消息')
  await rename(page, '第一条会话')
  const first = sidebar.getByRole('button', { name: '第一条会话', exact: true })
  await expect(first).toBeVisible()

  await add.click()
  await expect(
    page.getByRole('heading', { name: '你想在项目里做什么？', exact: true }),
  ).toBeVisible()
  await send(page, '项目第二次提问')
  await rename(page, '第二条会话')
  const second = sidebar.getByRole('button', { name: '第二条会话', exact: true })
  await expect(second).toBeVisible()
  expect(await sidebar.locator('.conversation-item').allTextContents()).toEqual([
    '第二条会话',
    '第一条会话',
  ])

  await conversationAction(page, '置顶会话')
  await expect(sidebar.getByRole('button', { name: '置顶', exact: true })).toBeVisible()
  await expect(second).toHaveAttribute('aria-description', '已置顶')
  await expect(sidebar.getByRole('button', { name: '第二条会话', exact: true })).toHaveCount(1)
  await conversationAction(page, '取消置顶')
  await expect(sidebar.getByRole('button', { name: '置顶', exact: true })).toBeHidden()
  await expect(second).toBeVisible()

  await rail.getByRole('button', { name: '普通对话', exact: true }).click()
  await page.getByRole('button', { name: '搜索对话', exact: true }).click()
  const palette = page.getByRole('dialog', { name: '对话搜索', exact: true })
  const search = palette.getByRole('combobox', { name: '搜索项目或对话', exact: true })
  const results = palette.getByRole('listbox', { name: '对话搜索结果', exact: true })
  await search.fill('Sample')
  await expect(results.getByRole('option', { name: /第一条会话/ })).toBeVisible()
  await expect(results.getByRole('option', { name: /第二条会话/ })).toBeVisible()
  await search.fill('第一条')
  await expect(results.getByRole('option', { name: /第二条会话/ })).toHaveCount(0)
  await expect(results.getByRole('option', { name: /第一条会话/ })).toBeVisible()
  await search.press('Escape')
  await expect(palette).toBeHidden()
  await projectRailBtn.click()
  await expect(second).toBeVisible()

  // Sidebar hover menu acts on another conversation without leaving the current conversation.
  await first.hover()
  const firstTrigger = sidebar.getByRole('button', { name: '更多操作：第一条会话', exact: true })
  await firstTrigger.click()
  const rowMenu = page.getByRole('menu', { name: '「第一条会话」的操作', exact: true })
  const renameItem = rowMenu.getByRole('menuitem', { name: '重命名', exact: true })
  const pinItem = rowMenu.getByRole('menuitem', { name: '置顶会话', exact: true })
  const deleteItem = rowMenu.getByRole('menuitem', { name: '删除对话', exact: true })
  await expect(rowMenu.getByRole('separator')).toBeVisible()
  await expect(rowMenu).toBeFocused()
  const [normalColor, dangerColor] = await Promise.all([
    renameItem.evaluate((element) => window.getComputedStyle(element).color),
    deleteItem.evaluate((element) => window.getComputedStyle(element).color),
  ])
  expect(dangerColor).not.toBe(normalColor)
  await page.keyboard.press('ArrowDown')
  await expect(renameItem).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(pinItem).toBeFocused()
  await page.keyboard.press('End')
  await expect(deleteItem).toBeFocused()
  await page.keyboard.press('Home')
  await expect(renameItem).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(rowMenu).toBeHidden()
  await expect(firstTrigger).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(renameItem).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(pinItem).toBeFocused()
  await page.keyboard.press('Enter')
  const pinnedFirst = sidebar.getByRole('button', { name: '第一条会话', exact: true })
  await expect(pinnedFirst).toBeVisible()
  await expect(pinnedFirst).toBeFocused()
  await expect(page.getByRole('heading', { name: '第二条会话', exact: true })).toBeVisible()
  await pinnedFirst.hover()
  await sidebar.getByRole('button', { name: '更多操作：第一条会话', exact: true }).click()
  await page.getByRole('menuitem', { name: '重命名', exact: true }).click()
  await page.getByRole('textbox', { name: '对话标题' }).fill('侧栏改名')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(sidebar.getByRole('button', { name: '侧栏改名', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '第二条会话', exact: true })).toBeVisible()
  await sidebar.getByRole('button', { name: '侧栏改名', exact: true }).hover()
  await sidebar.getByRole('button', { name: '更多操作：侧栏改名', exact: true }).click()
  await page.getByRole('menuitem', { name: '删除对话', exact: true }).click()
  await page
    .getByRole('alertdialog', { name: '删除对话', exact: true })
    .getByRole('button', { name: '删除对话', exact: true })
    .click()
  await expect(sidebar.getByRole('button', { name: '侧栏改名', exact: true })).toBeHidden()
  await expect(page.getByRole('heading', { name: '第二条会话', exact: true })).toBeVisible()

  await sidebar.getByRole('button', { name: '第二条会话', exact: true }).click()
  await conversationAction(page, '删除对话')
  await page
    .getByRole('alertdialog', { name: '删除对话', exact: true })
    .getByRole('button', { name: '删除对话', exact: true })
    .click()
  await expect(sidebar.getByRole('button', { name: '第二条会话', exact: true })).toBeHidden()
  await expect(add).toBeVisible()
  await expect(sidebar.locator('.conversation-item')).toHaveCount(0)
})

test('updates conversation order after a rename', async ({ openApp }) => {
  const { page, sidebar } = await openApp()
  await send(page, '第一条消息')
  await rename(page, '保存的想法')
  await page.getByRole('button', { name: '新建对话' }).click()
  await send(page, '第二条消息')
  await expect(page.getByRole('heading', { name: '新对话', exact: true })).toBeVisible()
  await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click()
  await expect(page.getByRole('heading', { name: '保存的想法', exact: true })).toBeVisible()
  await rename(page, '保存的想法')
  await expect(sidebar.locator('.conversation-item').first()).toHaveText('保存的想法')
})

test('keeps pins ordered across writes, reloads and conversation streams', async ({ openApp }) => {
  const { page, api, sidebar } = await openApp()
  const create = page.getByRole('button', { name: '新建对话', exact: true })
  const rows = sidebar.locator('.conversation-item')
  const pinned = sidebar.locator('[data-slot="history-group"]').filter({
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
  await expect(pinned.getByRole('button', { name: '较早的对话', exact: true })).toBeVisible()
  expect(await rows.allTextContents()).toEqual(['较早的对话', '最近的对话'])
  await expect(older).toHaveAttribute('aria-description', '已置顶')

  await pinned.getByRole('button', { name: '置顶', exact: true }).click()
  await expect(older).toBeHidden()
  await page.getByRole('button', { name: '搜索对话', exact: true }).click()
  const palette = page.getByRole('dialog', { name: '对话搜索', exact: true })
  const search = palette.getByRole('combobox', { name: '搜索对话标题', exact: true })
  const results = palette.getByRole('listbox', { name: '对话搜索结果', exact: true })
  await search.fill('较早')
  await expect(results.getByRole('option', { name: '较早的对话', exact: true })).toBeVisible()
  await expect(results.getByRole('option')).toHaveCount(1)
  await search.press('Escape')
  await expect(palette).toBeHidden()
  await expect(older).toBeHidden()
  await pinned.getByRole('button', { name: '置顶', exact: true }).click()

  await rows.last().click()
  await rename(page, '新的最近对话')
  expect(await rows.allTextContents()).toEqual(['较早的对话', '新的最近对话'])

  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await conversationAction(page, '取消置顶')
  await expect(pinned).toBeHidden()
  expect(await rows.allTextContents()).toEqual(['新的最近对话', '较早的对话'])
  await expect(heading).toHaveText('较早的对话')
  await expect(older).toHaveAttribute('aria-current', 'page')

  api.setBehavior('hold')
  const submitted = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/runs'),
  )
  await send(page, '生成期间置顶')
  const run = (await (await submitted).json()) as Run
  const oldEvents = api.deferNextRead(`/runs/${run.id}/events`)
  try {
    const oldRequest = await oldEvents.started
    const delivered = page.waitForResponse((response) => response.request() === oldRequest)
    await conversationAction(page, '置顶会话')
    await expect(older).toHaveAttribute('aria-description', '已置顶')
    api.setBehavior('complete')
    oldEvents.resume()
    await delivered
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
    await expect(pinned.getByRole('button', { name: '较早的对话', exact: true })).toBeVisible()
    await expect(older).toHaveAttribute('aria-description', '已置顶')
  } finally {
    oldEvents.resume()
  }
})

test('reorders only pinned chats and refreshes a stale drop target', async ({ openApp }) => {
  const { page, input, sidebar } = await openApp()
  const create = page.getByRole('button', { name: '新建对话', exact: true })
  const rows = sidebar.locator('.conversation-item')
  const pinned = sidebar.locator('.pinned-conversation .conversation-item')
  const grip = sidebar.getByRole('button', { name: '排序「置顶甲」', exact: true })
  const c = sidebar.getByRole('button', { name: '置顶丙', exact: true })
  const requests: Array<{ targetId: string; position: string }> = []
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().endsWith('/pin-order'))
      requests.push(request.postDataJSON() as { targetId: string; position: string })
  })
  for (const title of ['置顶甲', '置顶乙', '置顶丙', '普通会话']) {
    await create.click()
    await send(page, title)
    await rename(page, title)
    if (title !== '普通会话') {
      await conversationAction(page, '置顶会话')
      await expect(sidebar.getByRole('button', { name: title, exact: true })).toHaveAttribute(
        'aria-description',
        '已置顶',
      )
    }
  }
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

  await page.getByRole('button', { name: '搜索对话', exact: true }).click()
  const palette = page.getByRole('dialog', { name: '对话搜索', exact: true })
  const search = palette.getByRole('combobox', { name: '搜索对话标题' })
  const results = palette.getByRole('listbox', { name: '对话搜索结果', exact: true })
  await search.fill('置顶')
  await expect(results.getByRole('option')).toHaveCount(3)
  await search.press('Escape')
  await expect(palette).toBeHidden()
  await expect(grip).toBeVisible()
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
