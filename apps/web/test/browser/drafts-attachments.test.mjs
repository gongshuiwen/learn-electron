import assert from 'node:assert/strict'
import { test } from 'node:test'
import { observeDraftSaves } from '../../../../scripts/test/helpers/draft-saves.mjs'
import { createBrowserHarness, rename, send } from '../helpers/browser.mjs'

const { fixture } = createBrowserHarness()

async function blockDraftStorageOnLoad(page) {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('draft-storage-restored')) return
    const open = window.indexedDB.open
    window.indexedDB.open = function (name, ...args) {
      if (name === 'learn-electron.chat-drafts')
        throw new DOMException('测试草稿存储不可用', 'InvalidStateError')
      return open.call(this, name, ...args)
    }
    window.restoreDraftStorage = () => {
      window.indexedDB.open = open
      window.sessionStorage.setItem('draft-storage-restored', 'true')
    }
  })
}

test(
  'Web keeps one ordinary draft and reuses its first submission after a lost response',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, input, sidebar } = await fixture(t)
    await send(page, '另一会话的消息')
    await rename(page, '另一会话')
    const create = page.getByRole('button', { name: '新建对话', exact: true })
    const other = sidebar.getByRole('button', { name: '另一会话', exact: true })
    await create.click()
    await create.click()
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
    api.setBehavior('lost-run-response')
    await send(page, '网络中断后重试同一次提交')
    await page.getByText('发送结果待确认', { exact: true }).waitFor()
    assert.equal(await input.inputValue(), '网络中断后重试同一次提交')
    const firstAttemptId = api.lastRequest.requestId
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
    await other.click()
    await page.getByRole('heading', { name: '另一会话', exact: true }).waitFor()
    assert.equal(await input.inputValue(), '')
    await input.fill('另一会话的草稿')
    await create.click()
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
    assert.equal(await input.inputValue(), '网络中断后重试同一次提交')
    await input.fill('确认原消息前编辑的草稿')
    api.setBehavior('complete')
    await page.getByRole('button', { name: '重试上次发送', exact: true }).click()
    await page
      .getByRole('article', { name: '你的消息' })
      .getByText('网络中断后重试同一次提交', { exact: true })
      .waitFor()
    await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
    assert.equal(await input.inputValue(), '确认原消息前编辑的草稿')
    assert.equal(api.lastRequest.requestId, firstAttemptId)
    assert.equal(api.runCount, 2, 'the UI must retry the same submission')
    assert.equal(await sidebar.locator('.conversation-item').count(), 2)
    assert.equal(await page.getByRole('article', { name: '你的消息' }).count(), 1)
    const submitted = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/runs'),
    )
    await send(page, '网络中断后重试同一次提交')
    await submitted
    await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
    assert.notEqual(api.lastRequest.requestId, firstAttemptId)
    assert.equal(api.runCount, 3)
    await other.click()
    await page.reload()
    await page.waitForFunction(
      () => window.document.querySelector('#message').value === '另一会话的草稿',
    )
  },
)

test('Web looks up an accepted first send once at the 15-second deadline', async (t) => {
  const { page, api, input, sidebar } = await fixture(t)
  await page.clock.install()
  const delayed = api.deferNextRun({ afterAcceptance: true })
  try {
    await send(page, '已接纳但响应迟到')
    await delayed.started
    await input.fill('等待期间编辑')
    assert.equal(await sidebar.locator('.conversation-item').count(), 0)
    await page.clock.fastForward(15_000)
    await page.getByRole('article', { name: '你的消息' }).getByText('已接纳但响应迟到').waitFor()
    assert.equal(api.recoveryReads, 1)
    assert.equal(api.runCount, 1)
    assert.equal(await input.inputValue(), '等待期间编辑')
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
  } finally {
    delayed.resume()
  }
})

test('Web keeps one conversation when a modified draft wins and the original arrives late', async (t) => {
  const { page, api, sidebar } = await fixture(t)
  await page.clock.install()
  const original = api.deferNextRun()
  try {
    await send(page, '迟到的原稿')
    await original.started
    const first = api.lastRequest
    await page.clock.fastForward(15_000)
    await page.getByText('发送结果待确认', { exact: true }).waitFor()
    assert.equal(api.recoveryReads, 1)
    assert.equal(api.runCount, 0)
    await send(page, '修改稿先接纳')
    const messages = page.getByRole('article', { name: '你的消息' })
    await messages.getByText('修改稿先接纳', { exact: true }).waitFor()
    assert.equal(await messages.count(), 1)
    assert.equal(api.lastRequest.draftId, first.draftId)
    assert.notEqual(api.lastRequest.requestId, first.requestId)
    await page.getByRole('button', { name: '新建对话', exact: true }).click()
    const input = page.getByRole('textbox', { name: '发送消息', exact: true })
    await input.fill('下一份草稿')
    const response = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith('/runs') &&
        response.request().postDataJSON().requestId === first.requestId,
    )
    original.resume()
    assert.equal((await (await response).json()).requestId, api.lastRequest.requestId)
    assert.equal(api.runCount, 1)
    assert.equal(await input.inputValue(), '下一份草稿')
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
  } finally {
    original.resume()
  }
})

test('Web checks a lost first receipt on reload and only resubmits on explicit retry', async (t) => {
  const { page, api, input } = await fixture(t)
  api.setBehavior('lost-run-response')
  await send(page, '重启前已接纳')
  await page.getByText('发送结果待确认', { exact: true }).waitFor()
  const first = api.lastRequest
  api.setBehavior('complete')
  await page.reload()
  await page.getByRole('article', { name: '你的消息' }).getByText('重启前已接纳').waitFor()
  assert.equal(await input.inputValue(), '')
  assert.equal(api.recoveryReads, 1)
  assert.equal(api.runCount, 1)
  assert.equal(api.lastRequest, first)

  await page.getByRole('button', { name: '新建对话', exact: true }).click()
  api.setBehavior('lost-before-acceptance')
  await send(page, '重启前未接纳')
  await page.getByText('发送结果待确认', { exact: true }).waitFor()
  const unaccepted = api.lastRequest
  await page.reload()
  await page.getByText('发送结果待确认', { exact: true }).waitFor()
  assert.equal(await input.inputValue(), '重启前未接纳')
  assert.equal(api.runCount, 1)
  api.setBehavior('complete')
  await page.getByRole('button', { name: '重试上次发送', exact: true }).click()
  await page.getByRole('article', { name: '你的消息' }).getByText('重启前未接纳').waitFor()
  assert.deepEqual(api.lastRequest, unaccepted)
  assert.equal(api.runCount, 2)

  api.setBehavior('lost-run-response')
  await send(page, '续聊响应丢失')
  await page.getByText('发送结果待确认', { exact: true }).waitFor()
  const followUp = api.lastRequest
  assert.equal(followUp.draftId, undefined)
  api.setBehavior('complete')
  await page.reload()
  await page.getByRole('article', { name: '你的消息' }).getByText('续聊响应丢失').waitFor()
  await page.getByText('发送结果待确认', { exact: true }).waitFor({ state: 'hidden' })
  assert.equal(await input.inputValue(), '')
  assert.equal(api.lastRequest, followUp)
  assert.equal(api.runCount, 3)
})

test('Web windows in the same profile submit through the same new draft', async (t) => {
  const { page, api } = await fixture(t)
  const other = await page.context().newPage()
  other.setDefaultTimeout(8000)
  await other.route('**/api/v1/**', (route) => api.handle(route))
  await other.goto(page.url())
  await other.getByRole('heading', { name: '从哪里开始？' }).waitFor()
  const delayed = api.deferNextRun()
  try {
    await send(page, '第一个窗口')
    await delayed.started
    const first = api.lastRequest
    await send(other, '第二个窗口')
    await other.getByRole('article', { name: '你的消息' }).getByText('第二个窗口').waitFor()
    assert.equal(api.lastRequest.draftId, first.draftId)
    assert.notEqual(api.lastRequest.requestId, first.requestId)
    delayed.resume()
    await page.getByRole('article', { name: '你的消息' }).getByText('第二个窗口').waitFor()
    assert.equal(api.runCount, 1)
  } finally {
    delayed.resume()
  }
})

test('Web merges unsent text and files from both windows when the first send confirms', async (t) => {
  const { page, api, input, sidebar } = await fixture(t)
  const delayed = api.deferNextRun({ afterAcceptance: true })
  try {
    await send(page, '已经接纳的首条消息')
    await delayed.started
    await input.fill('首发窗口的补充')
    await page.getByLabel('选择附件', { exact: true }).setInputFiles({
      name: '首发窗口.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('first window'),
    })

    const other = await page.context().newPage()
    other.setDefaultTimeout(8000)
    await other.route('**/api/v1/**', (route) => api.handle(route))
    await other.route('**/api/v1/runs/drafts/**', (route) => route.abort())
    await other.goto(page.url())
    await other.getByRole('navigation', { name: '对话列表' }).locator('.conversation-item').click()
    await observeDraftSaves(other)
    await other.getByRole('textbox', { name: '发送消息', exact: true }).fill('会话窗口的补充')
    await other.getByLabel('选择附件', { exact: true }).setInputFiles({
      name: '会话窗口.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('conversation window'),
    })
    await other.waitForFunction(
      () =>
        window.savedChatDraft?.text === '会话窗口的补充' &&
        window.savedChatDraft.files.some(({ file }) => file.name === '会话窗口.txt'),
    )

    delayed.resume()
    const message = page.getByRole('article', { name: '你的消息' }).getByText('已经接纳的首条消息')
    await message.waitFor()
    assert.equal(await input.inputValue(), '会话窗口的补充\n\n首发窗口的补充')
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
    assert.equal(api.runCount, 1)

    await page.reload()
    await message.waitFor()
    const files = page.getByRole('list', { name: '待发送附件', exact: true })
    await files.getByText('首发窗口.txt', { exact: true }).waitFor()
    assert.deepEqual(await files.getByRole('listitem').allTextContents(), [
      '会话窗口.txt',
      '首发窗口.txt',
    ])
    assert.equal(await input.inputValue(), '会话窗口的补充\n\n首发窗口的补充')
  } finally {
    delayed.resume()
  }
})

test('Web saves a memory-only draft on the next edit after draft storage opens again', async (t) => {
  const { page, input } = await fixture(t, undefined, undefined, blockDraftStorageOnLoad)
  const failure = page.getByRole('alert').filter({ hasText: '草稿无法保存' })
  await failure.waitFor()
  await input.fill('存储不可用时的输入')
  await page.getByLabel('选择附件', { exact: true }).setInputFiles({
    name: '待保存.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('local draft'),
  })
  await page.evaluate(() => window.restoreDraftStorage())
  await input.fill('存储不可用时的输入，继续编辑')
  await failure.waitFor({ state: 'hidden' })

  await page.reload()
  await page.getByRole('list', { name: '待发送附件' }).getByText('待保存.txt').waitFor()
  assert.equal(await input.inputValue(), '存储不可用时的输入，继续编辑')
})

test('Web retries saving a memory-only draft and keeps input previously saved for the same scope', async (t) => {
  const { page, input, api } = await fixture(t)
  await observeDraftSaves(page)
  await input.fill('原来已保存的输入')
  await page.waitForFunction(() => window.savedChatDraft?.text === '原来已保存的输入')
  await blockDraftStorageOnLoad(page)
  await page.reload()
  const failure = page.getByRole('alert').filter({ hasText: '草稿无法保存' })
  await failure.waitFor()
  await input.fill('存储不可用时的新输入')
  await page.evaluate(() => window.restoreDraftStorage())
  await failure.getByRole('button', { name: '重试', exact: true }).click()
  await failure.waitFor({ state: 'hidden' })
  assert.equal(api.lastRequest, undefined)

  await page.reload()
  await page.waitForFunction(
    () =>
      window.document.querySelector('#message')?.value ===
      '原来已保存的输入\n\n存储不可用时的新输入',
  )
})

test('Web preserves the input and stops submission when saving the request fails', async (t) => {
  const { page, api, input } = await fixture(t)
  await page.evaluate(() => {
    const put = window.IDBObjectStore.prototype.put
    window.IDBObjectStore.prototype.put = function (draft, ...args) {
      if (draft.pending?.length) throw new DOMException('测试存储写入失败', 'QuotaExceededError')
      return put.call(this, draft, ...args)
    }
  })
  await send(page, '仍留在输入框')
  await page.getByRole('alert').filter({ hasText: '测试存储写入失败' }).waitFor()
  assert.equal(await input.inputValue(), '仍留在输入框')
  assert.equal(api.lastRequest, undefined)
})

test(
  'Web sends attachment bytes, keeps the draft on uncertain writes and renders the saved file',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, input } = await fixture(t)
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
    await draft.getByText('资料.md', { exact: true }).waitFor()
    const sendMessage = page.getByRole('button', { name: '发送消息', exact: true })
    await page.getByText('当前模型不支持图片附件，请移除图片或换一个支持图片的模型。').waitFor()
    assert.equal(await sendMessage.isDisabled(), true)
    await draft.getByRole('button', { name: '移除 图.png', exact: true }).click()
    await draft.getByRole('button', { name: '移除 移除.txt', exact: true }).click()
    assert.equal(await input.evaluate((field) => field === field.ownerDocument.activeElement), true)
    await page.reload()
    await draft.getByText('资料.md', { exact: true }).waitFor()

    api.setBehavior('snapshot-error-once')
    await sendMessage.click()
    await page.getByText('发送结果待确认', { exact: true }).waitFor()
    assert.deepEqual(await draft.getByRole('listitem').allTextContents(), ['资料.md'])
    const first = api.lastRequest
    assert.equal(first.message, '')
    assert.deepEqual(first.attachments, [
      { name: '资料.md', mimeType: 'text/plain', data: note.toString('base64') },
    ])
    const picker = page.getByLabel('选择附件', { exact: true })
    api.setBehavior('complete')
    const delayed = api.deferNextRead('/conversations/conversation-1')
    try {
      await page.getByRole('button', { name: '重试上次发送', exact: true }).click()
      await delayed.started
      await draft.getByRole('button', { name: '移除 资料.md', exact: true }).click()
      await picker.setInputFiles({
        name: '资料.md',
        mimeType: 'text/plain',
        buffer: Buffer.from('new copy'),
      })
      await draft.getByText('资料.md', { exact: true }).waitFor()
      await input.fill('下一条消息')
    } finally {
      delayed.resume()
    }
    const sent = page.getByRole('article', { name: '你的消息' }).getByRole('list', {
      name: '附件',
      exact: true,
    })
    await sent.getByText('资料.md', { exact: true }).waitFor()
    assert.deepEqual(await draft.getByRole('listitem').allTextContents(), ['资料.md'])
    assert.equal(await input.inputValue(), '下一条消息')
    assert.deepEqual(await sent.getByRole('listitem').allTextContents(), ['资料.md'])
    assert.equal(api.lastRequest, first)
    assert.equal(api.runCount, 1)

    await page.reload()
    await sent.getByText('资料.md', { exact: true }).waitFor()
    assert.equal(await page.getByRole('article', { name: '你的消息' }).count(), 1)
  },
)

test(
  'Web regenerates the latest reply in place and reuses an unconfirmed request',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, input } = await fixture(t)
    const replies = page.getByRole('article', { name: '助手回复' })
    const questions = page.getByRole('article', { name: '你的消息' })
    const regenerate = replies.last().getByRole('button', { name: '重新生成', exact: true })
    await send(page, '保留的前文')
    await regenerate.waitFor()
    api.setBehavior('run-error')
    await send(page, '需要重新生成')
    await replies.last().getByText('生成过程中发生错误', { exact: true }).waitFor()
    assert.equal(await replies.first().getByRole('button', { name: '重新生成' }).count(), 0)

    await input.fill('保留尚未发送的草稿')
    api.setBehavior('snapshot-error-once')
    await replies.last().hover()
    await regenerate.click()
    await page.getByRole('alert').filter({ hasText: 'Failed to fetch' }).waitFor()
    const first = api.lastRequest
    assert.deepEqual(Object.keys(first), ['requestId'])
    api.setBehavior('complete')
    api.appendNextDelta('重新生成的答案')
    await replies.last().hover()
    await regenerate.click()
    await replies.last().getByText('重新生成的答案', { exact: true }).waitFor()
    await regenerate.waitFor()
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
    assert.equal(olderActions.opacity, 0)
    assert.ok(latestActions.opacity >= 0.7)
    assert.equal(latestActions.pointerEvents, 'auto')
    assert.deepEqual(api.lastRequest, first)
    assert.equal(api.runCount, 3)
    assert.deepEqual(await questions.allTextContents(), ['保留的前文', '需要重新生成'])
    assert.equal(await replies.count(), 2)
    assert.equal(await input.inputValue(), '保留尚未发送的草稿')

    await page.reload()
    await replies.last().getByText('重新生成的答案', { exact: true }).waitFor()
    assert.deepEqual(await questions.allTextContents(), ['保留的前文', '需要重新生成'])
    assert.equal(await replies.count(), 2)
  },
)
