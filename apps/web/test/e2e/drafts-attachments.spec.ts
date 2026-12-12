import type { Page } from '@playwright/test'
import { observeDraftSaves } from '../../../../test/helpers/draft-saves.mjs'
import { expect, rename, send, test } from './fixtures'

interface DraftTestWindow extends Window {
  restoreDraftStorage?: () => void
  savedChatDraft?: { text?: string; files?: unknown[] }
}

async function blockDraftStorageOnLoad(page: Page) {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('draft-storage-restored')) return
    const open = window.indexedDB.open.bind(window.indexedDB)
    window.indexedDB.open = function (name: string, version?: number) {
      if (name === 'ashore.chat-drafts')
        throw new DOMException('测试草稿存储不可用', 'InvalidStateError')
      return version === undefined ? open(name) : open(name, version)
    }
    ;(window as DraftTestWindow).restoreDraftStorage = () => {
      window.indexedDB.open = open
      window.sessionStorage.setItem('draft-storage-restored', 'true')
    }
  })
}

test('Web keeps one ordinary draft and reuses its requestId on retry after a lost response', async ({
  openApp,
}) => {
  const { page, api, input, sidebar } = await openApp()
  await send(page, '另一会话的消息')
  await rename(page, '另一会话')
  const create = page.getByRole('button', { name: '新建对话', exact: true })
  const other = sidebar.getByRole('button', { name: '另一会话', exact: true })
  await create.click()
  await create.click()
  await expect(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
  await expect(sidebar.locator('.conversation-item')).toHaveCount(1)

  api.setBehavior('lost-run-response')
  await send(page, '网络中断后重试同一次提交')
  await expect(page.getByRole('alert').filter({ hasText: 'Failed to fetch' })).toBeVisible()
  await expect(input).toHaveValue('网络中断后重试同一次提交')
  await expect(input).toBeEnabled()
  const firstAttemptId = api.lastRequest?.requestId
  await expect(sidebar.locator('.conversation-item')).toHaveCount(1)

  await other.click()
  await expect(page.getByRole('heading', { name: '另一会话', exact: true })).toBeVisible()
  await expect(input).toHaveValue('')
  await input.fill('另一会话的草稿')
  await create.click()
  await expect(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
  await expect(input).toHaveValue('网络中断后重试同一次提交')

  api.setBehavior('complete')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await expect(
    page
      .getByRole('article', { name: '你的消息' })
      .getByText('网络中断后重试同一次提交', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
  await expect(input).toHaveValue('')
  expect(api.lastRequest?.requestId).toBe(firstAttemptId)
  expect(api.runCount, 'retrying unchanged draft must reuse the same submission key').toBe(2)
  await expect(sidebar.locator('.conversation-item')).toHaveCount(2)
  await expect(page.getByRole('article', { name: '你的消息' })).toHaveCount(1)

  const submitted = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/runs'),
  )
  await send(page, '网络中断后重试同一次提交')
  await submitted
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
  expect(api.lastRequest?.requestId).not.toBe(firstAttemptId)
  expect(api.runCount).toBe(3)

  await other.click()
  await page.reload()
  await expect(input).toHaveValue('另一会话的草稿')
})

test('Web aborts a stalled send at 15 seconds, unlocks the draft and retries idempotently', async ({
  openApp,
}) => {
  const { page, api, input, sidebar } = await openApp()
  await page.clock.install()
  const delayed = api.deferNextRun({ afterAcceptance: true })
  try {
    await send(page, '已接纳但响应超时')
    await delayed.started
    const first = api.lastRequest
    await expect(input).toBeDisabled()
    await expect(sidebar.locator('.conversation-item')).toHaveCount(0)
    await page.clock.fastForward(15_000)
    await expect(page.getByRole('alert').filter({ hasText: '发送超时，请重试。' })).toBeVisible()
    await expect(input).toBeEnabled()
    await expect(input).toHaveValue('已接纳但响应超时')

    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await expect(
      page.getByRole('article', { name: '你的消息' }).getByText('已接纳但响应超时'),
    ).toBeVisible()
    await expect(input).toHaveValue('')
    expect(api.lastRequest).toEqual(first)
    expect(api.runCount).toBe(1)
    await expect(sidebar.locator('.conversation-item')).toHaveCount(1)
  } finally {
    delayed.resume()
  }
})

test('Web checks a lost receipt on reload and only resubmits on explicit retry', async ({
  openApp,
}) => {
  const { page, api, input } = await openApp()

  api.setBehavior('lost-run-response')
  await send(page, '重启前已接纳')
  await expect(page.getByRole('alert').filter({ hasText: 'Failed to fetch' })).toBeVisible()
  const first = api.lastRequest
  api.setBehavior('complete')
  await page.reload()
  await expect(
    page.getByRole('article', { name: '你的消息' }).getByText('重启前已接纳'),
  ).toBeVisible()
  await expect(input).toHaveValue('')
  expect(api.recoveryReads).toBe(1)
  expect(api.runCount).toBe(1)
  expect(api.lastRequest).toBe(first)

  await page.getByRole('button', { name: '新建对话', exact: true }).click()
  api.setBehavior('lost-before-acceptance')
  await send(page, '重启前未接纳')
  await expect(page.getByRole('alert').filter({ hasText: 'Failed to fetch' })).toBeVisible()
  const unaccepted = api.lastRequest
  await page.reload()
  await expect(input).toHaveValue('重启前未接纳')
  expect(api.runCount).toBe(1)
  api.setBehavior('complete')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await expect(
    page.getByRole('article', { name: '你的消息' }).getByText('重启前未接纳'),
  ).toBeVisible()
  expect(api.lastRequest).toEqual(unaccepted)
  expect(api.runCount).toBe(2)

  api.setBehavior('lost-run-response')
  await send(page, '续聊响应丢失')
  await expect(page.getByRole('alert').filter({ hasText: 'Failed to fetch' })).toBeVisible()
  const followUp = api.lastRequest
  expect(followUp?.draftId).toBeUndefined()
  api.setBehavior('complete')
  await page.reload()
  await expect(
    page.getByRole('article', { name: '你的消息' }).getByText('续聊响应丢失'),
  ).toBeVisible()
  await expect(input).toHaveValue('')
  expect(api.lastRequest).toBe(followUp)
  expect(api.runCount).toBe(3)
})

test('Web windows in the same profile submit through the same new draft', async ({ openApp }) => {
  const { page, api } = await openApp()
  const other = await page.context().newPage()
  await other.route('**/api/v1/**', (route) => api.handle(route))
  await other.goto(page.url())
  await expect(other.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
  const delayed = api.deferNextRun()
  try {
    await send(page, '第一个窗口')
    await delayed.started
    const first = api.lastRequest
    await send(other, '第二个窗口')
    await expect(
      other.getByRole('article', { name: '你的消息' }).getByText('第二个窗口'),
    ).toBeVisible()
    expect(api.lastRequest?.draftId).toBe(first?.draftId)
    expect(api.lastRequest?.requestId).not.toBe(first?.requestId)
    delayed.resume()
    await expect(
      page.getByRole('article', { name: '你的消息' }).getByText('第二个窗口'),
    ).toBeVisible()
    expect(api.runCount).toBe(1)
  } finally {
    delayed.resume()
  }
})

test('Web saves a memory-only draft on the next edit after draft storage opens again', async ({
  openApp,
}) => {
  const { page, input } = await openApp({ preparePage: blockDraftStorageOnLoad })
  const failure = page.getByRole('alert').filter({ hasText: '草稿无法保存' })
  await expect(failure).toBeVisible()
  await input.fill('存储不可用时的输入')
  await page.getByLabel('选择附件', { exact: true }).setInputFiles({
    name: '待保存.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('local draft'),
  })
  await page.evaluate(() => (window as DraftTestWindow).restoreDraftStorage?.())
  await input.fill('存储不可用时的输入，继续编辑')
  await expect(failure).toBeHidden()

  await page.reload()
  await expect(page.getByRole('list', { name: '待发送附件' }).getByText('待保存.txt')).toBeVisible()
  await expect(input).toHaveValue('存储不可用时的输入，继续编辑')
})

test('Web retries saving a memory-only draft and keeps input previously saved for the same scope', async ({
  openApp,
}) => {
  const { page, input, api } = await openApp()
  await observeDraftSaves(page)
  await input.fill('原来已保存的输入')
  await page.waitForFunction(
    () => (window as DraftTestWindow).savedChatDraft?.text === '原来已保存的输入',
  )
  await blockDraftStorageOnLoad(page)
  await page.reload()
  const failure = page.getByRole('alert').filter({ hasText: '草稿无法保存' })
  await expect(failure).toBeVisible()
  await input.fill('存储不可用时的新输入')
  await page.evaluate(() => (window as DraftTestWindow).restoreDraftStorage?.())
  await failure.getByRole('button', { name: '重试', exact: true }).click()
  await expect(failure).toBeHidden()
  expect(api.lastRequest).toBeUndefined()

  await page.reload()
  await expect(input).toHaveValue('原来已保存的输入\n\n存储不可用时的新输入')
})

test('Web preserves the input and stops submission when saving the request fails', async ({
  openApp,
}) => {
  const { page, api, input } = await openApp()
  await page.evaluate(() => {
    // oxlint-disable-next-line typescript/unbound-method
    const put = window.IDBObjectStore.prototype.put
    window.IDBObjectStore.prototype.put = function (draft: unknown, ...args: [IDBValidKey?]) {
      if ((draft as { pendingRequestId?: string } | null)?.pendingRequestId)
        throw new DOMException('测试存储写入失败', 'QuotaExceededError')
      return put.call(this, draft, ...args)
    }
  })
  await send(page, '仍留在输入框')
  await expect(page.getByRole('alert').filter({ hasText: '测试存储写入失败' })).toBeVisible()
  await expect(input).toHaveValue('仍留在输入框')
  expect(api.lastRequest).toBeUndefined()
})

test('Web sends attachment bytes, keeps the draft on confirmation failure and renders the saved file', async ({
  openApp,
}) => {
  const { page, api, input } = await openApp()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '添加附件', exact: true }).click()
  const note = Buffer.from('附件正文\nweb fixture', 'utf8')
  await (
    await chooser
  ).setFiles([
    { name: '资料.md', mimeType: 'text/markdown', buffer: note },
    { name: '移除.txt', mimeType: 'text/plain', buffer: Buffer.from('discard') },
    { name: '图.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
  ])
  const draft = page.getByRole('list', { name: '待发送附件', exact: true })
  await expect(draft.getByText('资料.md', { exact: true })).toBeVisible()
  const sendMessage = page.getByRole('button', { name: '发送消息', exact: true })
  await expect(
    page.getByText('当前模型不支持图片附件，请移除图片或换一个支持图片的模型。'),
  ).toBeVisible()
  await expect(sendMessage).toBeDisabled()
  await observeDraftSaves(page)
  await draft.getByRole('button', { name: '移除 图.png', exact: true }).click()
  await draft.getByRole('button', { name: '移除 移除.txt', exact: true }).click()
  await expect(input).toBeFocused()
  await page.waitForFunction(() => (window as DraftTestWindow).savedChatDraft?.files?.length === 1)
  await page.reload()
  await expect(draft.getByText('资料.md', { exact: true })).toBeVisible()

  api.setBehavior('snapshot-error-once')
  await sendMessage.click()
  await expect(page.getByRole('alert').filter({ hasText: 'Failed to fetch' })).toBeVisible()
  expect(await draft.locator('[data-slot="attachment-name"]').allTextContents()).toEqual([
    '资料.md',
  ])
  const first = api.lastRequest
  expect(first?.message).toBe('')
  expect(first?.attachments).toEqual([
    { name: '资料.md', mimeType: 'text/plain', data: note.toString('base64') },
  ])

  api.setBehavior('complete')
  await sendMessage.click()
  const sent = page.getByRole('article', { name: '你的消息' }).getByRole('list', {
    name: '附件',
    exact: true,
  })
  await expect(sent.getByText('资料.md', { exact: true })).toBeVisible()
  await expect(draft).toHaveCount(0)
  await expect(input).toHaveValue('')
  expect(await sent.locator('[data-slot="attachment-name"]').allTextContents()).toEqual(['资料.md'])
  expect(api.lastRequest).toEqual(first)
  expect(api.runCount).toBe(1)

  await page.reload()
  await expect(sent.getByText('资料.md', { exact: true })).toBeVisible()
  await expect(page.getByRole('article', { name: '你的消息' })).toHaveCount(1)
})

test('Web regenerates the latest reply in place and reuses an unconfirmed request', async ({
  openApp,
}) => {
  const { page, api, input } = await openApp()
  const replies = page.getByRole('article', { name: '助手回复' })
  const questions = page.getByRole('article', { name: '你的消息' })
  const regenerate = replies.last().getByRole('button', { name: '重新生成', exact: true })
  await send(page, '保留的前文')
  await expect(regenerate).toBeVisible()
  api.setBehavior('run-error')
  await send(page, '需要重新生成')
  await expect(replies.last().getByText('生成过程中发生错误', { exact: true })).toBeVisible()
  await expect(replies.first().getByRole('button', { name: '重新生成' })).toHaveCount(0)

  await input.fill('保留尚未发送的草稿')
  api.setBehavior('snapshot-error-once')
  await replies.last().hover()
  await regenerate.click()
  await expect(page.getByRole('alert').filter({ hasText: 'Failed to fetch' })).toBeVisible()
  const first = api.lastRequest
  expect(Object.keys(first ?? {})).toEqual(['requestId'])
  api.setBehavior('complete')
  api.appendNextDelta('重新生成的答案')
  await replies.last().hover()
  await regenerate.click()
  await expect(replies.last().getByText('重新生成的答案', { exact: true })).toBeVisible()
  await expect(regenerate).toBeVisible()

  const [olderActions, latestActions] = await Promise.all([
    replies
      .first()
      .locator('.message-actions')
      .evaluate((el) => {
        const style = window.getComputedStyle(el)
        return { opacity: Number(style.opacity), pointerEvents: style.pointerEvents }
      }),
    replies
      .last()
      .locator('.message-actions')
      .evaluate((el) => {
        const style = window.getComputedStyle(el)
        return { opacity: Number(style.opacity), pointerEvents: style.pointerEvents }
      }),
  ])
  expect(olderActions.opacity).toBe(0)
  expect(latestActions.opacity).toBeGreaterThanOrEqual(0.7)
  expect(latestActions.pointerEvents).toBe('auto')
  expect(api.lastRequest).toEqual(first)
  expect(api.runCount).toBe(3)
  expect(await questions.locator('.message-content').allTextContents()).toEqual([
    '保留的前文',
    '需要重新生成',
  ])
  await expect(replies).toHaveCount(2)
  await expect(input).toHaveValue('保留尚未发送的草稿')

  await page.reload()
  await expect(replies.last().getByText('重新生成的答案', { exact: true })).toBeVisible()
  expect(await questions.locator('.message-content').allTextContents()).toEqual([
    '保留的前文',
    '需要重新生成',
  ])
  await expect(replies).toHaveCount(2)
})
