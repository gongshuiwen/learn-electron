import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { ProtectedFile } from '../../../../server/src/infra/index.ts'
import { oauthFixture } from '../../../../server/test/helpers/chatgpt.mjs'
import { startWebWithBackend } from './harness'

test('browser recovers login after backend restart without reloading, chats through Pi and signs out', async ({
  browser,
}) => {
  const cleanups: Array<() => void | Promise<void>> = []
  const remote = await oauthFixture({
    after(fn) {
      cleanups.push(fn)
    },
  })
  remote.oauth.authorization = (params) =>
    `https://auth.openai.com/api/accounts/authorize?${params}`
  const originalFetch = globalThis.fetch
  // oxlint-disable-next-line typescript/unbound-method
  const originalSave = ProtectedFile.prototype.save
  globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    )
    return url.origin === 'https://api.openai.com'
      ? originalFetch(`${remote.issuer}${url.pathname}${url.search}`, init)
      : originalFetch(input, init)
  }

  let env: Awaited<ReturnType<typeof startWebWithBackend>> | undefined
  try {
    env = await startWebWithBackend({
      browser,
      prefix: 'learn-electron-browser-oauth-',
      token: 'browser-oauth-service-token',
      serverOptions: { chatgptOAuth: remote.oauth },
    })
    const { page, context, errors } = env
    const authorizations: URLSearchParams[] = []
    await context.route('https://auth.openai.com/api/accounts/authorize?**', async (route) => {
      const params = new URL(route.request().url()).searchParams
      authorizations.push(params)
      const code = randomUUID()
      remote.codes.set(code, params)
      const clientId =
        params.get('client_id') === 'dynamic_agent_client'
          ? `oaiapp_${randomUUID()}`
          : (params.get('client_id') ?? '')
      await route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html>
      <title>测试授权服务</title><p>允许 Pi Chat 使用测试账户的计划？</p>
      <form action="${params.get('redirect_uri') ?? ''}" method="get">
      <input type="hidden" name="state" value="${params.get('state') ?? ''}">
      <input type="hidden" name="code" value="${code}">
      <input type="hidden" name="client_id" value="${clientId}">
      <button>允许 Pi Chat</button></form>`,
      })
    })
    await page.goto(env.url)
    const sendButton = page.getByRole('button', { name: '发送消息', exact: true })
    await expect(page.getByText('会话模型不可用，请先配置模型。', { exact: true })).toBeVisible()
    await expect(sendButton).toBeDisabled()
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page
      .getByRole('navigation', { name: '供应商实例' })
      .getByRole('button', { name: '添加提供商', exact: true })
      .click()
    const form = page.locator('.connection-form')
    await form.getByLabel('提供商预设').selectOption('chatgpt')
    const popupEvent = context.waitForEvent('page')
    const loginResponse = page.waitForResponse((response) =>
      response.url().endsWith('/auth/attempts'),
    )
    await form.getByRole('button', { name: 'Continue with ChatGPT', exact: true }).click()
    expect((await loginResponse).status()).toBe(201)
    const popup = await popupEvent
    await page.reload()
    await expect(page.getByRole('button', { name: '取消登录', exact: true })).toBeVisible()
    expect(authorizations).toHaveLength(1)
    await popup.getByRole('button', { name: '允许 Pi Chat' }).click()
    await expect(page.getByText('已授权 · 可使用 ChatGPT 计划', { exact: true })).toBeVisible()
    await popup.close()
    await expect(page.getByRole('group', { name: '可用模型目录' })).toBeVisible()
    expect(
      await page.evaluate(
        async () =>
          ((await (await fetch('/api/v1/meta')).json()) as { configured: boolean }).configured,
      ),
    ).toBe(false)
    await page.getByRole('button', { name: '设为默认', exact: true }).click()
    await page.getByRole('button', { name: '知道了', exact: true }).click()
    await page.setViewportSize({ width: 700, height: 800 })
    await expect(page.getByRole('button', { name: '管理用量', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    expect(
      await page
        .locator('.composer')
        .evaluate((element) => element.getBoundingClientRect().bottom <= window.innerHeight),
    ).toBe(true)
    await page.setViewportSize({ width: 1280, height: 900 })
    const input = page.getByRole('textbox', { name: '发送消息', exact: true })
    const draft = '你好，请记住这个问候'
    await input.fill(draft)
    const timeOrigin = await page.evaluate(() => performance.timeOrigin)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    const interruptedPopup = context.waitForEvent('page')
    const interruptedLogin = page.waitForResponse((response) =>
      response.url().endsWith('/auth/attempts'),
    )
    await page.getByRole('button', { name: '重新授权', exact: true }).click()
    const pendingLogin = (await (await interruptedLogin).json()) as { id: string }
    await expect(page.getByRole('button', { name: '取消登录', exact: true })).toBeVisible()
    await expect(page.getByText('ChatGPT · 授权中', { exact: true })).toBeVisible()
    await (await interruptedPopup).close()
    const missingLogin = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/model-auth-attempts/${pendingLogin.id}`) &&
        response.status() === 404,
      { timeout: 30_000 },
    )
    void missingLogin.catch(() => {})
    await env.restartBackend()
    expect(((await (await missingLogin).json()) as { error: { code: string } }).error.code).toBe(
      'login_not_found',
    )
    await expect(page.getByText('登录请求已失效，请重新登录。', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '取消登录', exact: true })).toBeHidden()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await expect(input).toHaveValue(draft)
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(timeOrigin)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    const repeatPopup = context.waitForEvent('page')
    await page.getByRole('button', { name: '重新授权', exact: true }).click()
    const repeat = await repeatPopup
    await repeat.getByRole('button', { name: '允许 Pi Chat' }).click()
    expect(authorizations.at(-1)?.get('client_id')).not.toBe('dynamic_agent_client')
    expect(authorizations.at(-1)?.get('ext_agent_host_id')).toBe(
      authorizations[0]?.get('ext_agent_host_id'),
    )
    await expect(page.getByText('已授权 · 可使用 ChatGPT 计划', { exact: true })).toBeVisible()
    await repeat.close()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await expect(input).toHaveValue(draft)
    async function sendDraft(reply: string) {
      await page.getByRole('button', { name: '发送消息', exact: true }).click()
      await expect(page.getByText(reply, { exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeHidden()
      await expect(page.getByRole('alert')).toHaveCount(0)
    }
    await sendDraft('你好，我记住了。')
    await input.fill('我刚才说了什么？')
    await sendDraft('你刚才说了你好。')
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(timeOrigin)
    expect(remote.calls).toBe(2)
    expect(JSON.stringify(remote.requests[1]?.body.input)).toMatch(/你好，请记住这个问候/)
    await page.reload()
    await expect(page.getByText('你好，我记住了。', { exact: true })).toBeVisible()
    await expect(page.getByText('你刚才说了你好。', { exact: true })).toBeVisible()
    const clientStorage = await page.evaluate(() => JSON.stringify({ ...localStorage }))
    expect(clientStorage).not.toMatch(/plan-access|plan-refresh|idToken|refreshToken/)
    const account = await page.evaluate(async () => {
      const state = (await (await fetch('/api/v1/model-providers')).json()) as {
        instances: Array<{ id: string; kind: string; name: string }>
      }
      return state.instances.find((instance) => instance.kind === 'chatgpt')!
    })
    const pickerButton = page.getByRole('button', { name: '选择聊天模型', exact: true })
    expect(await pickerButton.getAttribute('title')).toContain(account.name)
    await pickerButton.click()
    const picker = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    await expect(picker.getByRole('tablist', { name: '提供商列表', exact: true })).toHaveCount(0)
    await picker
      .getByRole('listbox', { name: '聊天模型列表' })
      .getByRole('option', { name: /Fixture model/, selected: true })
      .click()
    await expect(picker).toBeHidden()
    await expect(page.getByText('你刚才说了你好。', { exact: true })).toBeVisible()
    expect(remote.calls).toBe(2)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('link', { name: '账户', exact: true }).click()
    await expect(page.getByRole('region', { name: '账户设置', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '添加账户', exact: true }).click()
    const accountForm = page.getByRole('dialog', { name: '添加 ChatGPT 账户' })
    await expect(accountForm.getByLabel('提供商预设')).toHaveCount(0)
    const addPopup = context.waitForEvent('page')
    const addRequest = page.waitForRequest((request) => request.url().endsWith('/auth/attempts'))
    await accountForm.getByRole('button', { name: 'Continue with ChatGPT', exact: true }).click()
    const added = await addPopup
    await expect(added.getByRole('button', { name: '允许 Pi Chat' })).toBeVisible()
    expect((await addRequest).method()).toBe('POST')
    expect(authorizations.at(-1)?.get('client_id')).toBe('dynamic_agent_client')
    await page.getByRole('button', { name: '取消登录', exact: true }).click()
    await added.close()
    await page.getByRole('button', { name: `${account.name}的账户操作`, exact: true }).click()
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await page
      .getByRole('dialog', { name: `退出「${account.name}」？`, exact: true })
      .getByRole('button', { name: '退出登录', exact: true })
      .click()
    await expect(
      page.getByRole('button', { name: `为 ${account.name} 重新授权`, exact: true }),
    ).toBeVisible()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    const repair = page.getByRole('link', { name: '检查授权', exact: true })
    await expect(repair).toBeVisible()
    await input.fill('准备在授权恢复后继续')
    await expect(sendButton).toBeDisabled()
    expect(remote.revoked).toHaveLength(1)
    remote.tokenError = { code: 'unsupported_country_region_territory' }
    remote.tokenErrorStatus = 403
    await repair.click()
    expect(new URL(page.url()).hash).toMatch(/^#\/settings\/accounts\?/)
    expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('instance')).toBe(
      account.id,
    )
    const repairRow = page.locator(`#account-row-${account.id}`)
    await expect(repairRow).toBeVisible()
    const deniedPopup = context.waitForEvent('page')
    await repairRow
      .getByRole('button', { name: `为 ${account.name} 重新授权`, exact: true })
      .click()
    const denied = await deniedPopup
    await expect(denied.getByRole('button', { name: '允许 Pi Chat' })).toBeVisible()
    expect(authorizations.at(-1)?.get('client_id')).not.toBe('dynamic_agent_client')
    await denied.getByRole('button', { name: '允许 Pi Chat' }).click()
    await expect(
      page.getByRole('alert').filter({ hasText: 'unsupported_country_region_territory' }),
    ).toBeVisible()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await expect(repair).toBeVisible()
    await expect(sendButton).toBeDisabled()
    await expect(input).toHaveValue('准备在授权恢复后继续')
    expect(remote.calls).toBe(2)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: `选择 ChatGPT · ${account.name}`, exact: true }).click()
    ProtectedFile.prototype.save = function (this: ProtectedFile<unknown>, value: unknown) {
      const state = value as { version?: number; profiles?: Array<{ id?: string }> }
      return state.version === 2 && !state.profiles?.some(({ id }) => id === account.id)
        ? Promise.reject(new Error('injected account save failure'))
        : originalSave.call(this, value)
    }
    await page.getByRole('button', { name: '删除连接', exact: true }).click()
    await page.getByRole('button', { name: '确认删除连接', exact: true }).click()
    await expect(page.getByText('服务处理请求失败', { exact: true })).toBeVisible()
    expect(
      await page.evaluate(
        async () =>
          ((await (await fetch('/api/v1/model-providers')).json()) as { defaultSelection: unknown })
            .defaultSelection,
      ),
    ).toBeNull()
    ProtectedFile.prototype.save = originalSave
    await page.getByRole('button', { name: '确认删除连接', exact: true }).click()
    await expect(
      page.getByRole('button', { name: `选择 ChatGPT · ${account.name}`, exact: true }),
    ).toBeHidden()
    expect(errors).toEqual([])
  } finally {
    ProtectedFile.prototype.save = originalSave
    globalThis.fetch = originalFetch
    await env?.close()
    for (const cleanup of cleanups.reverse()) await cleanup()
  }
})
