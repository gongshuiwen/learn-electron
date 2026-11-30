import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { ChatGPTInstanceView, ModelRef } from '@/api'
import {
  makeAccount,
  makeEndpoint,
  makeMeta,
  makeModel,
  makeProvidersState,
  renderApp,
} from './harness'

const btn = (name: string) => page.getByRole('button', { name, exact: true })
const link = (name: string) => page.getByRole('link', { name, exact: true })
const text = (value: string) => page.getByText(value, { exact: true })
const json = (body: unknown, status = 200) => HttpResponse.json(body as never, { status })

for (const operation of ['polling', 'cancelling'] as const) {
  test(`recovers a missing ChatGPT login while ${operation}`, async () => {
    const authUrl = `https://auth.openai.com/api/accounts/authorize?${new URLSearchParams({
      client_id: 'test-client',
      response_type: 'code',
      redirect_uri: 'http://127.0.0.1:12345/auth/callback',
      state: 'state',
      nonce: 'nonce',
      code_challenge: 'challenge',
      code_challenge_method: 'S256',
    })}`
    let pending: {
      id: string
      status: 'pending'
      authorizationUrl: string
      expiresAt: string
    } | null = {
      id: 'old-login',
      status: 'pending',
      authorizationUrl: authUrl,
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    }
    let oldReads = 0
    let cancelCalls = 0
    const starts: string[] = []
    const newPolled = Promise.withResolvers<void>()
    const accounts: ChatGPTInstanceView[] = [
      makeAccount('old-account', { name: 'Old', status: 'authorizing', planUsage: false }),
    ]
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null)
    const state = () =>
      makeProvidersState({
        instances: accounts,
        chatgpt: { enabled: true, ...(pending ? { pendingLogin: pending } : {}) },
      })
    const missing = () => {
      pending = null
      accounts[0]!.status = 'signed_out'
      return json(
        { error: { code: 'login_not_found', message: '登录请求不存在，请重新登录' } },
        404,
      )
    }

    try {
      await renderApp({
        handlers: [
          http.get('/api/v1/meta', () =>
            json(
              makeMeta({
                model: { provider: 'openai', id: 'unconfigured' },
                configured: false,
                authMode: 'chatgpt',
              }),
            ),
          ),
          http.get('/api/v1/model-providers', () => json(state())),
          http.post('/api/v1/model-providers', () => {
            accounts.push(
              makeAccount('new-account', { name: 'New', status: 'signed_out', planUsage: false }),
            )
            return json(state())
          }),
          http.post('/api/v1/model-providers/new-account/auth/attempts', () => {
            expect(pending).toBeNull()
            starts.push('POST')
            accounts.at(-1)!.status = 'authorizing'
            pending = {
              id: 'new-login',
              status: 'pending',
              authorizationUrl: authUrl,
              expiresAt: new Date(Date.now() + 900_000).toISOString(),
            }
            return json(pending, 201)
          }),
          http.get('/api/v1/model-auth-attempts/old-login', () => {
            oldReads++
            if (operation === 'polling') {
              return oldReads === 1
                ? json({ error: { code: 'unavailable', message: '服务暂不可用' } }, 503)
                : missing()
            }
            return pending ? json(pending) : missing()
          }),
          http.post('/api/v1/model-auth-attempts/old-login/cancel', () =>
            ++cancelCalls === 1
              ? json({ error: { code: 'unavailable', message: '取消暂不可用' } }, 503)
              : missing(),
          ),
          http.get('/api/v1/model-auth-attempts/new-login', () => {
            newPolled.resolve()
            return json(pending)
          }),
        ],
      })

      await link('设置').click()
      const cancel = btn('取消登录')
      await expect.element(cancel).toBeVisible()
      if (operation === 'polling') {
        await expect.element(text('登录状态暂不可用，正在重新连接…')).toBeVisible()
        await expect.element(btn('重新授权')).toBeDisabled()
        await expect.element(text('登录请求已失效，请重新登录。')).toBeVisible()
      } else {
        await cancel.click()
        await expect.element(text('取消暂不可用')).toBeVisible()
        await expect.element(btn('重新授权')).toBeDisabled()
        await cancel.click()
      }
      await expect.element(cancel).not.toBeInTheDocument()
      const readsAfterRecovery = oldReads

      await btn('添加提供商').click()
      await page.getByLabelText('提供商预设').selectOptions('chatgpt')
      await btn('Continue with ChatGPT').click()
      await newPolled.promise
      expect(openSpy).toHaveBeenCalledWith(authUrl, '_blank', 'noopener,noreferrer')
      expect(starts).toEqual(['POST'])
      await expect.element(cancel).toBeVisible()
      expect(oldReads).toBe(readsAfterRecovery)
    } finally {
      openSpy.mockRestore()
    }
  })
}

test('reuses the newly created ChatGPT account after login startup fails', async () => {
  const accounts: ChatGPTInstanceView[] = []
  const attempts: string[] = []
  let createFailures = 1
  const retryStarted = Promise.withResolvers<void>()
  const retryGate = Promise.withResolvers<void>()
  const retryDone = Promise.withResolvers<void>()

  await renderApp({
    handlers: [
      http.get('/api/v1/meta', () =>
        json(
          makeMeta({ model: { provider: 'unconfigured', id: 'unconfigured' }, configured: false }),
        ),
      ),
      http.get('/api/v1/model-providers', () => json(makeProvidersState({ instances: accounts }))),
      http.post('/api/v1/model-providers', () => {
        if (createFailures-- > 0)
          return json({ error: { code: 'unavailable', message: '创建暂不可用' } }, 503)
        accounts.push(
          makeAccount(`account-${accounts.length + 1}`, {
            name: `未完成的连接 ${accounts.length + 1}`,
            status: 'signed_out',
            planUsage: false,
          }),
        )
        return json(makeProvidersState({ instances: accounts }))
      }),
      http.post('/api/v1/model-providers/:id/auth/attempts', async ({ request }) => {
        attempts.push(new URL(request.url).pathname.replace('/api/v1', ''))
        if (attempts.length === 2) {
          retryStarted.resolve()
          await retryGate.promise
          retryDone.resolve()
        }
        return json({ error: { code: 'unavailable', message: '授权暂不可用' } }, 503)
      }),
    ],
  })

  await link('设置').click()
  const addProvider = page.getByRole('navigation', { name: '供应商实例' }).getByRole('button', {
    name: '添加提供商',
    exact: true,
  })
  await addProvider.click()
  await page.getByLabelText('提供商预设').selectOptions('chatgpt')
  await btn('Continue with ChatGPT').click()
  await expect.element(page.getByRole('alert').filter({ hasText: '创建暂不可用' })).toBeVisible()
  expect(accounts).toHaveLength(0)

  await btn('Continue with ChatGPT').click()
  await expect.element(page.getByRole('alert').filter({ hasText: '授权暂不可用' })).toBeVisible()
  await expect.element(btn('选择 ChatGPT · 未完成的连接 1')).toBeVisible()

  try {
    await btn('重新授权').click()
    await retryStarted.promise
    await addProvider.click()
    await expect.element(btn('保存连接')).toBeDisabled()
    await btn('取消').click()
    await expect.element(btn('保存连接')).not.toBeInTheDocument()
  } finally {
    retryGate.resolve()
  }
  await retryDone.promise
  await expect.element(page.getByRole('alert').filter({ hasText: '授权暂不可用' })).toBeVisible()
  expect(attempts).toEqual([
    '/model-providers/account-1/auth/attempts',
    '/model-providers/account-1/auth/attempts',
  ])
  expect(accounts).toHaveLength(1)
})

test('shows availability for each ChatGPT account without disabling other models', async () => {
  const endpoint = makeEndpoint('gateway', {
    name: 'Gateway',
    models: [makeModel('gateway-model', { name: 'Gateway model' })],
  })
  const needsKey = makeEndpoint('needs-key', { name: 'Needs key', authentication: 'api-key' })
  const noModels = makeEndpoint('no-models', { name: 'Empty catalog', models: [] })
  const profiles: ChatGPTInstanceView[] = [
    makeAccount('account-a', { status: 'authorizing' }),
    makeAccount('account-b', { status: 'busy' }),
    makeAccount('account-c', { status: 'connected' }),
  ]
  const selection: ModelRef = { instanceId: endpoint.id, modelId: 'gateway-model' }
  const pendingLogin = {
    id: 'pending-login',
    status: 'pending' as const,
    authorizationUrl: 'https://auth.openai.com/api/accounts/authorize',
    expiresAt: new Date(Date.now() + 900_000).toISOString(),
  }
  let completed = false
  let polls = 0
  let holdNextPoll = false
  const loginRead = Promise.withResolvers<void>()
  const releaseLogin = Promise.withResolvers<void>()

  try {
    await renderApp({
      selection,
      handlers: [
        http.get('/api/v1/meta', () =>
          json(
            makeMeta({
              model: { provider: endpoint.name, id: selection.modelId },
              selection,
              target: selection,
            }),
          ),
        ),
        http.get('/api/v1/model-providers', () =>
          json(
            makeProvidersState({
              defaultSelection: selection,
              instances: [endpoint, needsKey, noModels, ...profiles],
              chatgpt: { enabled: true, ...(!completed ? { pendingLogin } : {}) },
            }),
          ),
        ),
        http.get('/api/v1/model-providers/:id/models', ({ params }) =>
          json(
            Array.from({ length: params.id === 'account-c' ? 25 : 1 }, (_, i) =>
              makeModel(`chat-model-${i + 1}`, { name: `Chat model ${i + 1}` }),
            ),
          ),
        ),
        http.get('/api/v1/model-auth-attempts/pending-login', async () => {
          polls++
          if (holdNextPoll) {
            holdNextPoll = false
            loginRead.resolve()
            await releaseLogin.promise
          }
          if (!completed) return json(pendingLogin)
          profiles[0]!.status = 'connected'
          return json({ ...pendingLogin, status: 'completed', instanceId: 'account-a' })
        }),
      ],
    })

    await btn('选择聊天模型').click()
    const picker = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    const rail = picker.getByRole('tablist', { name: '提供商列表', exact: true })
    const search = picker.getByRole('combobox', { name: '搜索聊天模型或提供商' })
    const result = picker.getByRole('listbox', { name: '聊天模型列表' }).getByRole('option')
    await search.fill('gateway-model')
    await expect.element(result.filter({ hasText: 'Gateway model' })).toBeVisible()
    expect(result.elements()).toHaveLength(1)
    await search.fill('')
    await rail.getByRole('tab', { name: 'ChatGPT · account-a', exact: true }).click()
    await expect
      .element(picker.getByText('该账号正在授权，请完成或取消登录。', { exact: true }))
      .toBeVisible()
    expect(result.elements()).toHaveLength(0)
    await rail.getByRole('tab', { name: 'ChatGPT · account-b', exact: true }).click()
    await expect
      .element(picker.getByText('该账号正在更新，请稍后再试。', { exact: true }))
      .toBeVisible()
    await rail.getByRole('tab', { name: 'ChatGPT · account-c', exact: true }).click()
    await expect.element(result.filter({ hasText: 'Chat model 25' })).toBeVisible()
    expect(result.elements()).toHaveLength(25)
    await userEvent.keyboard('{Escape}')

    await link('设置').click()
    await btn('选择 Needs key').click()
    await expect.element(text('请先在「连接配置」中补充 API Key。')).toBeVisible()
    await expect.element(btn('刷新模型')).toBeDisabled()
    await btn('选择 Empty catalog').click()
    await expect
      .element(text('可点击「获取模型」，或在「连接配置」中手动填写模型 ID。'))
      .toBeVisible()
    await expect.element(btn('获取模型')).toBeEnabled()
    await page.getByRole('tab', { name: '连接配置', exact: true }).click()
    await expect.element(btn('测试连接')).toBeDisabled()
    await page.getByRole('tab', { name: '可用模型', exact: true }).click()

    await btn('选择 ChatGPT · account-a').click()
    await expect.element(text('请在系统浏览器中完成此账号的授权…')).toBeVisible()
    const authPrompt = text('请先完成 ChatGPT 授权，再选择模型。')
    await expect.element(authPrompt).toBeVisible()
    holdNextPoll = true
    await loginRead.promise
    const accountBox = page
      .getByRole('region', { name: 'ChatGPT 连接' })
      .element()
      .getBoundingClientRect()
    expect(accountBox.y + accountBox.height).toBeLessThanOrEqual(
      authPrompt.element().getBoundingClientRect().y,
    )

    await btn('选择 ChatGPT · account-b').click()
    await expect.element(text('此账号正在更新，请稍后再试。')).toBeVisible()
    await btn('选择 ChatGPT · account-c').click()
    await expect.element(text('已授权 · 可使用 ChatGPT 计划')).toBeVisible()
    const gateway = btn('选择 Gateway')
    await gateway.click()
    await expect.element(page.getByRole('region', { name: 'ChatGPT 连接' })).not.toBeInTheDocument()

    completed = true
    releaseLogin.resolve()
    await expect
      .element(btn('选择 ChatGPT · account-a').getByText('ChatGPT · 已授权', { exact: true }))
      .toBeVisible()
    expect(polls).toBeGreaterThan(0)
    await expect.element(gateway).toHaveAttribute('aria-pressed', 'true')
    await expect.element(text('ChatGPT 登录成功，可在提供商列表中查看账号。')).toBeVisible()
    await btn('选择 ChatGPT · account-c').click()
    await expect.element(btn('知道了')).not.toBeInTheDocument()
    await btn('选择 ChatGPT · account-a').click()
    await expect.element(btn('知道了')).toBeVisible()
  } finally {
    releaseLogin.resolve()
  }
})
