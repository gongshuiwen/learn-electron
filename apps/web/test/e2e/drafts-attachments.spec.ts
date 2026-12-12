import type { Page } from '@playwright/test'
import { observeDraftSaves } from '../../../../test/helpers/draft-saves.mjs'
import { expect, send, test } from './fixtures'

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
  await page.evaluate(async () => {
    const base = '/api/v1/conversations'
    const headers = { 'Content-Type': 'application/json' }
    const { id } = (await (await fetch(base, { method: 'POST', headers, body: '{}' })).json()) as {
      id: string
    }
    await fetch(`${base}/${id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ title: '另一会话' }),
    })
  })
  await page.reload()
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
  expect(api.runCount, 'retrying unchanged draft must reuse the same submission key').toBe(1)
  await expect(sidebar.locator('.conversation-item')).toHaveCount(2)
  await expect(page.getByRole('article', { name: '你的消息' })).toHaveCount(1)

  const submitted = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/runs'),
  )
  await send(page, '网络中断后重试同一次提交')
  await submitted
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
  expect(api.lastRequest?.requestId).not.toBe(firstAttemptId)
  expect(api.runCount).toBe(2)

  await other.click()
  await page.reload()
  await expect(input).toHaveValue('另一会话的草稿')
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
  ])
  const draft = page.getByRole('list', { name: '待发送附件', exact: true })
  await expect(draft.getByText('资料.md', { exact: true })).toBeVisible()
  const sendMessage = page.getByRole('button', { name: '发送消息', exact: true })
  await observeDraftSaves(page)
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
