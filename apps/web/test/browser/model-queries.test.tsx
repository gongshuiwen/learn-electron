import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { ChatGPTInstanceView, ModelRef, StartConversationRunRequest } from '@/api'
import {
  makeAccount,
  makeEndpoint,
  makeMeta,
  makeModel,
  makeProvidersState,
  renderApp,
} from './harness'
import { worker } from './msw'

const catalogPath = '/api/v1/model-providers/account-a/models'
const btn = (name: string) => page.getByRole('button', { name, exact: true })
const link = (name: string) => page.getByRole('link', { name, exact: true })
const text = (value: string) => page.getByText(value, { exact: true })
const json = (body: unknown, status = 200) => HttpResponse.json(body as never, { status })

function spyAbortedFetch(path: string) {
  const realFetch = window.fetch.bind(window)
  const started = Promise.withResolvers<void>()
  const aborted = Promise.withResolvers<void>()
  const spy = vi.spyOn(window, 'fetch').mockImplementation((input, init) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (new URL(raw, window.location.origin).pathname === path) {
      started.resolve()
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
      if (signal?.aborted) aborted.resolve()
      else signal?.addEventListener('abort', () => aborted.resolve(), { once: true })
    }
    return realFetch(input, init)
  })
  return { started: started.promise, aborted: aborted.promise, restore: () => spy.mockRestore() }
}

async function openModelApp(viewport?: { width: number; height: number }) {
  const account = makeAccount('account-a', { name: 'Account A' })
  const model = makeModel('model-a', { name: 'Model A' })
  const selection: ModelRef = { instanceId: account.id, modelId: model.id }
  const catalog: { models: unknown } = { models: [model] }
  await renderApp({
    ...(viewport ? { viewport } : {}),
    selection,
    handlers: [
      http.get('/api/v1/meta', () =>
        json(
          makeMeta({
            model: { provider: 'test', id: model.id },
            configured: account.status === 'connected',
            selection,
            target: selection,
          }),
        ),
      ),
      http.get('/api/v1/model-providers', () =>
        json(makeProvidersState({ defaultSelection: selection, instances: [account] })),
      ),
      http.get(catalogPath, async () => json(await catalog.models)),
    ],
  })
  return { account, model, catalog }
}

test('cancels picker reads and recovers on reopen', async () => {
  const { model, catalog } = await openModelApp({ width: 390, height: 560 })
  const gate = Promise.withResolvers<unknown>()
  catalog.models = gate.promise
  const tracker = spyAbortedFetch(catalogPath)
  try {
    await btn('选择聊天模型').click()
    await tracker.started
    const panel = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    await expect
      .element(panel.getByRole('link', { name: '管理模型', exact: true }))
      .toHaveAttribute('href', '#/settings')
    const { x, y, width, height } = panel.element().getBoundingClientRect()
    expect(x >= 0 && x + width <= 390 && y >= 0 && y + height <= 560).toBe(true)

    await userEvent.keyboard('{Escape}')
    await tracker.aborted
    gate.resolve([model])

    await btn('选择聊天模型').click()
    await expect
      .element(panel.getByRole('tablist', { name: '提供商列表', exact: true }))
      .not.toBeInTheDocument()
    await expect
      .element(
        panel
          .getByRole('listbox', { name: '聊天模型列表', exact: true })
          .getByRole('option', { name: model.name, selected: true }),
      )
      .toBeVisible()
    await expect.element(panel.getByText(new RegExp(model.id))).toBeVisible()
  } finally {
    tracker.restore()
    gate.resolve([model])
  }
})

test('recovers model queries and shows refresh errors', async () => {
  const { model, catalog } = await openModelApp()
  worker.use(
    http.get(
      '/api/v1/model-providers',
      () => json({ error: { code: 'unavailable', message: '暂时无法读取供应商' } }, 503),
      { once: true },
    ),
  )
  await link('设置').click()
  await expect.element(text('无法读取供应商。')).toBeVisible()
  await link('返回对话').click()
  await link('设置').click()
  const cached = page
    .getByRole('group', { name: '可用模型目录' })
    .getByRole('radio', { name: new RegExp(model.name) })
  await expect.element(cached).toBeVisible()

  const gate = Promise.withResolvers<unknown>()
  const reading = Promise.withResolvers<void>()
  catalog.models = gate.promise
  worker.use(
    http.get(catalogPath, async () => {
      reading.resolve()
      return json(await catalog.models)
    }),
    http.post(
      '/api/v1/model-providers/account-a/test',
      () => new HttpResponse(null, { status: 204 }),
    ),
  )
  try {
    await link('返回对话').click()
    await link('设置').click()
    await reading.promise
    await btn('测试连接').click()
    await expect.element(text('连接正常')).toBeVisible()
    gate.resolve({ invalid: true })
    await expect.element(text('模型目录暂不可用，请点击刷新模型重试。')).toBeVisible()
    await expect.element(cached).toBeVisible()
    await expect.element(btn('刷新模型')).toBeEnabled()
    await expect.element(text('连接正常')).toBeVisible()

    await link('返回对话').click()
    await btn('选择聊天模型').click()
    const picker = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    await expect
      .element(picker.getByText('无法读取模型目录，请重试或前往设置。', { exact: true }))
      .toBeVisible()
    await expect.element(picker.getByRole('button', { name: '重试', exact: true })).toBeVisible()
    await expect
      .element(page.getByRole('listbox', { name: '聊天模型列表' }))
      .not.toBeInTheDocument()
  } finally {
    gate.resolve({ invalid: true })
  }
})

test('cancels reads when an account signs out', async () => {
  const { account, model, catalog } = await openModelApp()
  const gate = Promise.withResolvers<unknown>()
  catalog.models = gate.promise
  const tracker = spyAbortedFetch(catalogPath)
  worker.use(
    http.post('/api/v1/model-providers/account-a/auth/logout', () => {
      account.status = 'signed_out'
      account.planUsage = false
      return json({ revoked: true })
    }),
  )
  try {
    await link('设置').click()
    await tracker.started
    await btn('退出登录').click()
    await page
      .getByRole('dialog', { name: '退出「Account A」？', exact: true })
      .getByRole('button', { name: '退出登录', exact: true })
      .click()
    await tracker.aborted
    gate.resolve([model])
    await expect.element(text('请先完成 ChatGPT 授权，再选择模型。')).toBeVisible()
    expect(
      page.getByRole('group', { name: '可用模型目录' }).getByRole('radio').elements(),
    ).toHaveLength(0)
    await expect.element(page.getByRole('button', { name: '设为默认' })).not.toBeInTheDocument()
  } finally {
    tracker.restore()
    gate.resolve([model])
  }
})

test('preserves a refreshed catalog against older reads', async () => {
  const { model, catalog } = await openModelApp()
  const refreshed = makeModel('model-refreshed', { name: 'Model refreshed' })
  const gate = Promise.withResolvers<unknown>()
  catalog.models = gate.promise
  const tracker = spyAbortedFetch(catalogPath)
  worker.use(
    http.post('/api/v1/model-providers/account-a/models/refresh', () => {
      catalog.models = [refreshed]
      return json([refreshed])
    }),
  )
  try {
    await link('设置').click()
    await tracker.started
    await btn('获取模型').click()
    await tracker.aborted
    gate.resolve([model])
    const select = page.getByRole('group', { name: '可用模型目录' })
    await expect.element(select.getByRole('radio', { name: /Model refreshed/ })).toBeVisible()
    expect(select.getByRole('radio', { checked: true }).elements()).toHaveLength(0)
    await expect.element(btn('设为默认')).toBeDisabled()
  } finally {
    tracker.restore()
    gate.resolve([model])
  }
})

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

test('browses provider instances without selecting a default and scopes account logout', async () => {
  let defaultSelection: ModelRef = { instanceId: 'account-a', modelId: 'model-account-a' }
  let connectionReads = 0
  const signedOut = new Set<string>()
  const selections: ModelRef[] = []
  const profiles = ['account-a', 'account-b'].map((id) => makeAccount(id))
  const keyConnection = makeEndpoint('api-connection', {
    name: 'API gateway',
    authentication: 'api-key',
    hasCredential: true,
    models: [makeModel('api-model', { name: 'API model' })],
  })
  const providersPayload = () =>
    makeProvidersState({
      defaultSelection,
      instances: [
        keyConnection,
        ...profiles.map((p) =>
          signedOut.has(p.id) ? { ...p, status: 'signed_out' as const, planUsage: false } : p,
        ),
      ],
    })

  await renderApp({
    handlers: [
      http.get('/api/v1/meta', () =>
        json(
          makeMeta({
            model: { provider: 'test', id: defaultSelection.modelId },
            configured: !signedOut.has(defaultSelection.instanceId),
          }),
        ),
      ),
      http.get('/api/v1/model-providers', () => {
        connectionReads++
        return json(providersPayload())
      }),
      http.get('/api/v1/model-providers/:id/models', ({ params }) => {
        const id = String(params.id)
        return json([makeModel(`model-${id}`, { name: `Model ${id}` })])
      }),
      http.put('/api/v1/model', async ({ request }) => {
        defaultSelection = (await request.json()) as ModelRef
        selections.push(defaultSelection)
        return json(providersPayload())
      }),
      http.post('/api/v1/model-providers/account-b/auth/logout', () => {
        signedOut.add('account-b')
        return json({ revoked: true })
      }),
    ],
  })

  window.dispatchEvent(new Event('offline'))
  await link('设置').click()
  const models = page.getByRole('group', { name: '可用模型目录' })
  await expect.element(models.getByRole('radio', { name: /Model account-a/ })).toBeVisible()
  expect(connectionReads).toBe(1)

  await btn('选择 ChatGPT · account-b').click()
  await expect.element(models.getByRole('radio', { name: /Model account-b/ })).toBeVisible()
  expect(defaultSelection.instanceId).toBe('account-a')
  expect(selections).toEqual([])

  await btn('设为默认').click()
  await expect.element(text('已设为新对话的默认模型')).toBeVisible()
  expect(connectionReads).toBe(2)

  await btn('选择 API gateway').click()
  await btn('设为默认').click()
  await expect.element(text('已设为新对话的默认模型')).toBeVisible()

  await btn('选择 ChatGPT · account-b').click()
  await expect.element(page.getByRole('tablist')).not.toBeInTheDocument()
  await btn('退出登录').click()
  const logoutDialog = page.getByRole('dialog', { name: '退出「account-b」？', exact: true })
  await logoutDialog.getByRole('button', { name: '取消', exact: true }).click()
  expect(signedOut.has('account-b')).toBe(false)

  await btn('退出登录').click()
  await logoutDialog.getByRole('button', { name: '退出登录', exact: true }).click()
  await expect.element(btn('退出登录')).not.toBeInTheDocument()
  expect(defaultSelection.instanceId).toBe('api-connection')
  expect(connectionReads).toBe(4)
  expect(selections).toEqual([
    { instanceId: 'account-b', modelId: 'model-account-b' },
    { instanceId: 'api-connection', modelId: 'api-model' },
  ])

  await link('返回对话').click()
  await expect.element(page.getByRole('textbox', { name: '发送消息', exact: true })).toBeEnabled()

  const started = Promise.withResolvers<void>()
  const gate = Promise.withResolvers<void>()
  const done = Promise.withResolvers<void>()
  worker.use(
    http.get(catalogPath, async () => {
      started.resolve()
      await gate.promise
      done.resolve()
      return json([makeModel('late-a', { name: 'Late A' })])
    }),
  )
  try {
    await btn('选择聊天模型').click()
    const picker = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    const rail = picker.getByRole('tablist', { name: '提供商列表', exact: true })
    const options = picker.getByRole('listbox', { name: '聊天模型列表' }).getByRole('option')
    await rail.getByRole('tab', { name: 'ChatGPT · account-a', exact: true }).click()
    await started.promise
    await expect.element(options.filter({ hasText: 'Model account-a' })).toBeVisible()
    await rail.getByRole('tab', { name: 'ChatGPT · account-b', exact: true }).click()
    await expect
      .element(picker.getByText('该实例尚未授权，请前往设置更新凭据。', { exact: true }))
      .toBeVisible()
    gate.resolve()
    await done.promise
    expect(options.elements()).toHaveLength(0)
    expect(selections).toHaveLength(2)
  } finally {
    gate.resolve()
  }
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

test('ignores stale model status and sends the visible selection when the default changes', async () => {
  const a: ModelRef = { instanceId: 'provider-a', modelId: 'model-a' }
  const b: ModelRef = { instanceId: 'provider-b', modelId: 'model-b' }
  let selected = a
  let phase: 'initial' | 'old' | 'return' = 'initial'
  let oldHeld = false
  let returnHeld = false
  let lostRunResponse = true
  let runCount = 0
  let lastRequest: StartConversationRunRequest | undefined
  const oldStarted = Promise.withResolvers<void>()
  const oldGate = Promise.withResolvers<void>()
  const oldDone = Promise.withResolvers<void>()
  const newDone = Promise.withResolvers<void>()
  const returnStarted = Promise.withResolvers<void>()
  const returnGate = Promise.withResolvers<void>()
  const submitted = Promise.withResolvers<StartConversationRunRequest>()
  const instances = [
    makeEndpoint('provider-a', { name: 'Gateway A', models: [makeModel('model-a')] }),
    makeEndpoint('provider-b', { name: 'Gateway B', models: [makeModel('model-b')] }),
  ]
  const statusOf = (t: ModelRef) => ({
    model: { provider: t.instanceId === a.instanceId ? 'Gateway A' : 'Gateway B', id: t.modelId },
    configured: true,
    selection: t,
    target: t,
  })
  const stamp = '2026-01-01T00:00:00.000Z'
  const conversation = {
    id: 'c1',
    title: '新对话',
    createdAt: stamp,
    updatedAt: stamp,
    pinned: false,
  }
  const run = {
    id: 'r1',
    conversationId: 'c1',
    status: 'completed' as const,
    createdAt: stamp,
    updatedAt: stamp,
  }
  const savedSnapshot = () => ({
    conversation,
    messages: [
      {
        id: 'u1',
        role: 'user',
        content: lastRequest?.message ?? '',
        createdAt: stamp,
        status: 'complete',
      },
      { id: 'a1', role: 'assistant', content: '回复完成', createdAt: stamp, status: 'complete' },
    ],
    run,
    sequence: 3,
  })

  try {
    await renderApp({
      selection: a,
      handlers: [
        http.get('/api/v1/meta', async () => {
          const snapshot = makeMeta(statusOf(selected))
          if (phase === 'old' && !oldHeld) {
            oldHeld = true
            oldStarted.resolve()
            await oldGate.promise
            oldDone.resolve()
            return json(snapshot)
          }
          if (phase === 'return' && !returnHeld) {
            returnHeld = true
            returnStarted.resolve()
            await returnGate.promise
            return json(snapshot)
          }
          if (phase === 'old' && selected.instanceId === b.instanceId) newDone.resolve()
          return json(snapshot)
        }),
        http.get('/api/v1/model-providers', () =>
          json(makeProvidersState({ defaultSelection: selected, instances })),
        ),
        http.put('/api/v1/model', async ({ request }) => {
          selected = (await request.json()) as ModelRef
          return json(makeProvidersState({ defaultSelection: selected, instances }))
        }),
        http.get('/api/v1/model', ({ request }) => {
          const p = new URL(request.url).searchParams
          return json(
            statusOf({ instanceId: p.get('instanceId') ?? '', modelId: p.get('modelId') ?? '' }),
          )
        }),
        http.get('/api/v1/conversations', () => json(runCount ? [conversation] : [])),
        http.get('/api/v1/conversations/c1', () => json(savedSnapshot())),
        http.post('/api/v1/runs', async ({ request }) => {
          const body = (await request.json()) as StartConversationRunRequest
          if (!lastRequest) {
            submitted.resolve(body)
            runCount = 1
          }
          lastRequest = body
          return lostRunResponse
            ? HttpResponse.error()
            : json({ ...run, requestId: body.requestId }, 202)
        }),
        http.get('/api/v1/runs/r1/events', () => {
          const payload = {
            apiVersion: 1,
            conversationId: 'c1',
            runId: 'r1',
            sequence: 3,
            type: 'snapshot',
            snapshot: savedSnapshot(),
          }
          return new HttpResponse(`event: snapshot\ndata: ${JSON.stringify(payload)}\n\n`, {
            headers: { 'Content-Type': 'text/event-stream' },
          })
        }),
      ],
    })

    await expect.element(page.getByTitle('Gateway A / model-a', { exact: true })).toBeVisible()
    phase = 'old'
    await link('设置').click()
    await oldStarted.promise
    await btn('选择 Gateway B').click()
    await btn('设为默认').click()
    await expect.element(text('已设为新对话的默认模型')).toBeVisible()
    await newDone.promise
    oldGate.resolve()
    await oldDone.promise
    await new Promise<void>((r) =>
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => r())),
    )

    phase = 'return'
    await link('返回对话').click()
    await returnStarted.promise
    await expect.element(page.getByTitle('Gateway B / model-b', { exact: true })).toBeVisible()
    selected = a
    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('发送给当前显示的模型')
    await btn('发送消息').click()
    const first = await submitted.promise
    expect(first.expectedTarget).toEqual(b)
    await expect
      .element(page.getByRole('alert').filter({ hasText: 'Failed to fetch' }))
      .toBeVisible()

    returnGate.resolve()
    await link('设置').click()
    await link('返回对话').click()
    await expect.element(page.getByTitle('Gateway B / model-b', { exact: true })).toBeVisible()
    lostRunResponse = false
    await btn('发送消息').click()
    await expect
      .element(page.getByRole('article', { name: '你的消息' }).getByText('发送给当前显示的模型'))
      .toBeVisible()
    expect(lastRequest).toEqual(first)
    expect(runCount).toBe(1)
  } finally {
    oldGate.resolve()
    returnGate.resolve()
  }
})
