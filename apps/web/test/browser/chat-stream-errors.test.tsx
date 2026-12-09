import { expect, test } from 'vitest'
import { page } from 'vitest/browser'
import { conversationAction, openChatApp, rename, send, spyFetch } from './chat-stream-helpers'

test('preserves a rejected draft and displays a subsequent generation failure', async () => {
  const { api, input, sidebar } = await openChatApp((mock) => mock.setBehavior('request-error'))
  await send('请求失败后保留草稿')
  await expect
    .element(page.getByRole('alert').filter({ hasText: '模型服务暂时不可用' }))
    .toBeVisible()
  await expect.element(input).toHaveValue('请求失败后保留草稿')
  expect(sidebar.element().querySelectorAll('.conversation-item')).toHaveLength(0)
  api.setBehavior('run-error')
  await send('生成中出错')
  await expect
    .element(page.getByRole('alert').filter({ hasText: '生成过程中发生错误' }))
    .toBeVisible()
  await expect
    .element(page.getByRole('article', { name: '助手回复' }).getByText('你好', { exact: true }))
    .toBeVisible()
})

test('isolates a delayed submission and unlocks navigation once it settles', async () => {
  const { api, sidebar, input } = await openChatApp()
  await send('原会话的消息')
  await rename('保存的想法')
  await page.getByRole('button', { name: '新建对话' }).click()
  await expect.element(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
  api.setBehavior('hold')
  const delayed = api.deferNextRun()
  try {
    await send('延迟请求隔离')
    await delayed.started
    await expect.element(input).toBeDisabled()
    await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click({ force: true })
    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('新对话')
    expect(sidebar.element().querySelectorAll('.conversation-item')).toHaveLength(1)
    delayed.resume()
    await expect
      .element(
        page.getByRole('article', { name: '你的消息' }).getByText('延迟请求隔离', { exact: true }),
      )
      .toBeVisible()
    await expect.element(page.getByRole('button', { name: '停止生成' })).toBeVisible()
    await expect.element(input).toBeEnabled()
    await expect.element(input).toHaveValue('')
    await input.fill('生成期间继续写的草稿')
    await expect
      .poll(
        () =>
          sidebar.element().querySelector('.conversation-item [data-slot="conversation-title"]')
            ?.textContent,
      )
      .toBe('新对话')
    await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click()
    await expect
      .element(page.getByRole('heading', { name: '保存的想法', exact: true }))
      .toBeVisible()
    expect(page.getByRole('article', { name: '你的消息' }).elements()).toHaveLength(1)
    await sidebar.getByRole('button', { name: '新对话', exact: true }).click()
    await expect
      .element(
        page.getByRole('article', { name: '你的消息' }).getByText('延迟请求隔离', { exact: true }),
      )
      .toBeVisible()
    await expect.element(input).toHaveValue('生成期间继续写的草稿')
    await page.getByRole('button', { name: '停止生成' }).click()
    await expect.element(page.getByText('回复已停止', { exact: true })).toBeVisible()
  } finally {
    delayed.resume()
  }
})

for (const behavior of ['incompatible-events', 'invalid-payload', 'event-errors'] as const) {
  test(`reports ${behavior} and resumes the same run only after retry`, async () => {
    const { api, sidebar } = await openChatApp((mock) => mock.setBehavior(behavior))
    const tracker = spyFetch()
    try {
      await send(`校验回复流 ${behavior}`)
      const alert = page.getByRole('alert').filter({ hasText: /服务端事件.*不兼容|任务不存在/ })
      await expect.element(alert).toBeVisible()
      if (behavior === 'invalid-payload') {
        await conversationAction('置顶会话')
        await expect
          .poll(() =>
            sidebar.element().querySelector('.conversation-item[aria-description="已置顶"]'),
          )
          .not.toBeNull()
        await expect.element(alert).toBeVisible()
      }
      // Exceed the initial reconnect delay to catch an unintended retry loop.
      await new Promise((resolve) => window.setTimeout(resolve, 1100))
      const attempts = behavior === 'event-errors' ? 2 : 1
      expect(api.eventReads).toBe(attempts)
      const streamUrls = tracker.urls.filter((url) => url.endsWith('/events'))
      const streamUrl = streamUrls[0]!

      api.setBehavior('complete')
      await alert.getByRole('button', { name: '重试', exact: true }).click()
      await expect
        .element(page.getByRole('article', { name: '助手回复' }).getByText('你好', { exact: true }))
        .toBeVisible()
      await expect
        .element(page.getByRole('button', { name: '发送消息', exact: true }))
        .toBeVisible()
      expect(tracker.urls.filter((url) => url.endsWith('/events'))).toEqual(
        Array(attempts + 1).fill(streamUrl),
      )
      expect(api.runCount).toBe(1)
    } finally {
      tracker.restore()
    }
  })
}
