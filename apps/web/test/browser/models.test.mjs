import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBrowserHarness } from '../helpers/browser.mjs'

const { fixture } = createBrowserHarness()

const catalogPath = '/api/v1/model-providers/account-a/models'

async function modelFixture(t) {
  const account = {
    id: 'account-a',
    kind: 'chatgpt',
    vendor: 'openai',
    name: 'Account A',
    status: 'connected',
    planUsage: true,
  }
  const model = { id: 'model-a', name: 'Model A', contextWindow: 32768, maxOutputTokens: 4096 }
  const catalog = { models: [model] }
  const selection = { instanceId: account.id, modelId: model.id }
  const { page } = await fixture(t, (api) => {
    const handle = api.handle.bind(api)
    api.handle = async (route) => {
      if (route.request().method() !== 'GET') return handle(route)
      const path = new URL(route.request().url()).pathname
      if (path === '/api/v1/meta')
        return route.fulfill({
          json: {
            apiVersion: 1,
            engine: 'pi',
            model: { provider: 'test', id: model.id },
            configured: account.status === 'connected',
            selection,
            target: selection,
            capabilities: { tools: false },
          },
        })
      if (path === '/api/v1/model-providers')
        return route.fulfill({
          json: {
            defaultSelection: selection,
            chatgpt: { enabled: true },
            instances: [account],
          },
        })
      if (path === catalogPath) return route.fulfill({ json: await catalog.models })
      return handle(route)
    }
  })
  return { page, account, model, catalog }
}

test('Web cancels picker reads and recovers on reopen', { timeout: 20_000 }, async (t) => {
  const { page, model, catalog } = await modelFixture(t)
  await page.setViewportSize({ width: 390, height: 560 })
  const gate = Promise.withResolvers()
  catalog.models = gate.promise
  try {
    const reading = page.waitForRequest('**' + catalogPath)
    await page.getByRole('button', { name: '选择聊天模型', exact: true }).click()
    await reading
    const panel = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    assert.equal(
      await panel.getByRole('link', { name: '管理模型', exact: true }).getAttribute('href'),
      '#/settings',
    )
    const bounds = await panel.boundingBox()
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390)
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 560)
    const cancelled = page.waitForEvent('requestfailed', {
      predicate: (request) => request.url().endsWith(catalogPath),
    })
    await page.keyboard.press('Escape')
    await cancelled
    gate.resolve([model])
    await page.getByRole('button', { name: '选择聊天模型', exact: true }).click()
    assert.equal(await panel.getByRole('tablist', { name: '提供商列表', exact: true }).count(), 0)
    await panel
      .getByRole('listbox', { name: '聊天模型列表', exact: true })
      .getByRole('option', { name: model.name, selected: true })
      .waitFor()
    await panel.getByText(new RegExp(model.id)).waitFor()
  } finally {
    gate.resolve([model])
  }
})

test('Web recovers model queries and shows refresh errors', { timeout: 20_000 }, async (t) => {
  const { page, model, catalog } = await modelFixture(t)
  await page.route(
    '**/api/v1/model-providers',
    (route) =>
      route.fulfill({
        status: 503,
        json: { error: { code: 'unavailable', message: '暂时无法读取供应商' } },
      }),
    { times: 1 },
  )
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await page.getByText('无法读取供应商。', { exact: true }).waitFor()
  await page.getByRole('link', { name: '返回对话', exact: true }).click()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const cachedModel = page
    .getByRole('group', { name: '可用模型目录' })
    .getByRole('radio', { name: new RegExp(model.name) })
  await cachedModel.waitFor()
  const gate = Promise.withResolvers()
  catalog.models = gate.promise
  await page.route('**/api/v1/model-providers/account-a/test', (route) =>
    route.fulfill({ status: 204 }),
  )
  try {
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    const reading = page.waitForRequest('**' + catalogPath)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await reading
    await page.getByRole('button', { name: '测试连接', exact: true }).click()
    await page.getByText('连接正常', { exact: true }).waitFor()
    gate.resolve({ invalid: true })
    await page.getByText('模型目录暂不可用，请点击刷新模型重试。', { exact: true }).waitFor()
    assert.equal(await cachedModel.isVisible(), true)
    assert.equal(
      await page.getByRole('button', { name: '刷新模型', exact: true }).isEnabled(),
      true,
    )
    assert.equal(await page.getByText('连接正常', { exact: true }).isVisible(), true)
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await page.getByRole('button', { name: '选择聊天模型', exact: true }).click()
    const picker = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    await picker.getByText('无法读取模型目录，请重试或前往设置。', { exact: true }).waitFor()
    assert.equal(await picker.getByRole('button', { name: '重试', exact: true }).isVisible(), true)
    assert.equal(await page.getByRole('listbox', { name: '聊天模型列表' }).count(), 0)
  } finally {
    gate.resolve({ invalid: true })
  }
})

test('Web cancels reads when an account signs out', { timeout: 20_000 }, async (t) => {
  const { page, account, model, catalog } = await modelFixture(t)
  const gate = Promise.withResolvers()
  catalog.models = gate.promise
  await page.route('**/api/v1/model-providers/account-a/auth/logout', (route) => {
    account.status = 'signed_out'
    account.planUsage = false
    return route.fulfill({ json: { revoked: true } })
  })
  try {
    const reading = page.waitForRequest('**' + catalogPath)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await reading
    const cancelled = page.waitForEvent('requestfailed', {
      predicate: (request) => request.url().endsWith(catalogPath),
    })
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await page
      .getByRole('dialog', { name: '退出「Account A」？', exact: true })
      .getByRole('button', { name: '退出登录', exact: true })
      .click()
    await cancelled
    gate.resolve([model])
    await page.getByText('请先完成 ChatGPT 授权，再选择模型。', { exact: true }).waitFor()
    assert.equal(
      await page.getByRole('group', { name: '可用模型目录' }).getByRole('radio').count(),
      0,
    )
    assert.equal(await page.getByRole('button', { name: '设为默认' }).count(), 0)
  } finally {
    gate.resolve([model])
  }
})

test('Web preserves a refreshed catalog against older reads', { timeout: 20_000 }, async (t) => {
  const { page, model, catalog } = await modelFixture(t)
  const refreshed = { ...model, id: 'model-refreshed', name: 'Model refreshed' }
  const gate = Promise.withResolvers()
  catalog.models = gate.promise
  await page.route('**/api/v1/model-providers/account-a/models/refresh', (route) => {
    catalog.models = [refreshed]
    return route.fulfill({ json: catalog.models })
  })
  try {
    const reading = page.waitForRequest('**' + catalogPath)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await reading
    const cancelled = page.waitForEvent('requestfailed', {
      predicate: (request) => request.url().endsWith(catalogPath),
    })
    await page.getByRole('button', { name: '获取模型', exact: true }).click()
    await cancelled
    gate.resolve([model])
    const select = page.getByRole('group', { name: '可用模型目录' })
    await select.getByRole('radio', { name: /Model refreshed/ }).waitFor()
    assert.equal(
      await select.getByRole('radio', { checked: true }).count(),
      0,
      'A missing default model is not silently replaced',
    )
    assert.equal(
      await page.getByRole('button', { name: '设为默认', exact: true }).isDisabled(),
      true,
    )
  } finally {
    gate.resolve([model])
  }
})

for (const operation of ['polling', 'cancelling']) {
  test(
    `Web recovers a missing ChatGPT login while ${operation}`,
    { timeout: 30_000 },
    async (t) => {
      const authorizationUrl = `https://auth.openai.com/api/accounts/authorize?${new URLSearchParams(
        {
          client_id: 'test-client',
          response_type: 'code',
          redirect_uri: 'http://127.0.0.1:12345/auth/callback',
          state: 'state',
          nonce: 'nonce',
          code_challenge: 'challenge',
          code_challenge_method: 'S256',
        },
      )}`
      let pendingLogin = {
        id: 'old-login',
        status: 'pending',
        authorizationUrl,
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      }
      let oldReads = 0
      let cancelCalls = 0
      const starts = []
      const accounts = [
        {
          id: 'old-account',
          kind: 'chatgpt',
          vendor: 'openai',
          name: 'Old',
          status: 'authorizing',
          planUsage: false,
        },
      ]
      const { page } = await fixture(t, (api) => {
        const handle = api.handle.bind(api)
        api.handle = async (route) => {
          const request = route.request()
          const path = new URL(request.url()).pathname.replace('/api/v1', '')
          const json = (body, status = 200) =>
            route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
          const missing = () => {
            pendingLogin = null
            accounts[0].status = 'signed_out'
            return json(
              { error: { code: 'login_not_found', message: '登录请求不存在，请重新登录' } },
              404,
            )
          }
          if (path === '/meta')
            return json({
              apiVersion: 1,
              engine: 'pi',
              model: { provider: 'openai', id: 'unconfigured' },
              configured: false,
              selection: null,
              target: null,
              capabilities: { tools: false },
              authMode: 'chatgpt',
            })
          if (path === '/model-providers') {
            if (request.method() === 'POST')
              accounts.push({
                id: 'new-account',
                kind: 'chatgpt',
                vendor: 'openai',
                name: 'New',
                status: 'signed_out',
                planUsage: false,
              })
            return json({
              defaultSelection: null,
              instances: accounts,
              chatgpt: { enabled: true, ...(pendingLogin ? { pendingLogin } : {}) },
            })
          }
          if (
            path === '/model-providers/new-account/auth/attempts' &&
            request.method() === 'POST'
          ) {
            assert.equal(pendingLogin, null)
            starts.push(request.method())
            accounts.at(-1).status = 'authorizing'
            pendingLogin = {
              id: 'new-login',
              status: 'pending',
              authorizationUrl,
              expiresAt: new Date(Date.now() + 900_000).toISOString(),
            }
            return json(pendingLogin, 201)
          }
          if (
            path === '/model-auth-attempts/old-login' ||
            path === '/model-auth-attempts/old-login/cancel'
          ) {
            if (request.method() === 'POST') {
              if (++cancelCalls === 1)
                return json({ error: { code: 'unavailable', message: '取消暂不可用' } }, 503)
              return missing()
            }
            oldReads++
            if (operation === 'polling') {
              if (oldReads === 1)
                return json({ error: { code: 'unavailable', message: '服务暂不可用' } }, 503)
              return missing()
            }
            return pendingLogin ? json(pendingLogin) : missing()
          }
          if (path === '/model-auth-attempts/new-login') return json(pendingLogin)
          return handle(route)
        }
      })
      await page
        .context()
        .route('https://auth.openai.com/api/accounts/authorize?**', (route) =>
          route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<p>新的登录请求</p>' }),
        )
      await page.getByRole('link', { name: '设置', exact: true }).click()
      const reauthorize = page.getByRole('button', { name: '重新授权', exact: true })
      const cancel = page.getByRole('button', { name: '取消登录', exact: true })
      await cancel.waitFor()
      if (operation === 'polling') {
        await page.getByText('登录状态暂不可用，正在重新连接…', { exact: true }).waitFor()
        assert.equal(await reauthorize.isDisabled(), true)
        assert.equal(await cancel.isVisible(), true)
        await page.getByText('登录请求已失效，请重新登录。', { exact: true }).waitFor()
      } else {
        await cancel.click()
        await page.getByText('取消暂不可用', { exact: true }).waitFor()
        assert.equal(await reauthorize.isDisabled(), true)
        assert.equal(await cancel.isVisible(), true)
        await cancel.click()
      }
      await cancel.waitFor({ state: 'hidden' })
      const readsAfterRecovery = oldReads
      await page.getByRole('button', { name: '添加提供商', exact: true }).click()
      const form = page.locator('.connection-form')
      await form.getByLabel('提供商预设').selectOption('chatgpt')
      const popupEvent = page.context().waitForEvent('page')
      const newPoll = page.waitForResponse((response) =>
        response.url().endsWith('/model-auth-attempts/new-login'),
      )
      await form.getByRole('button', { name: 'Continue with ChatGPT', exact: true }).click()
      await (await popupEvent).getByText('新的登录请求', { exact: true }).waitFor()
      await newPoll
      assert.deepEqual(starts, ['POST'])
      assert.equal(await cancel.isVisible(), true)
      assert.equal(oldReads, readsAfterRecovery)
    },
  )
}

test(
  'Web reuses the newly created ChatGPT account after login startup fails',
  { timeout: 20_000 },
  async (t) => {
    const accounts = []
    const attempts = []
    let createFailures = 1
    const retryStarted = Promise.withResolvers()
    const retryGate = Promise.withResolvers()
    const { page } = await fixture(t, (api) => {
      const handle = api.handle.bind(api)
      api.handle = async (route) => {
        const request = route.request()
        const path = new URL(request.url()).pathname.replace('/api/v1', '')
        const json = (body, status = 200) =>
          route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
        if (path === '/meta')
          return json({
            apiVersion: 1,
            engine: 'pi',
            model: { provider: 'unconfigured', id: 'unconfigured' },
            configured: false,
            selection: null,
            target: null,
            capabilities: { tools: false },
          })
        if (path === '/model-providers') {
          if (request.method() === 'POST') {
            if (createFailures-- > 0)
              return json({ error: { code: 'unavailable', message: '创建暂不可用' } }, 503)
            accounts.push({
              id: 'account-' + (accounts.length + 1),
              kind: 'chatgpt',
              vendor: 'openai',
              name: '未完成的连接 ' + (accounts.length + 1),
              status: 'signed_out',
              planUsage: false,
            })
          }
          return json({ defaultSelection: null, instances: accounts, chatgpt: { enabled: true } })
        }
        if (path.endsWith('/auth/attempts')) {
          attempts.push(path)
          if (attempts.length === 2) {
            retryStarted.resolve()
            await retryGate.promise
          }
          return json({ error: { code: 'unavailable', message: '授权暂不可用' } }, 503)
        }
        return handle(route)
      }
    })
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page
      .getByRole('navigation', { name: '供应商实例' })
      .getByRole('button', { name: '添加提供商', exact: true })
      .click()
    const form = page.locator('.connection-form')
    await form.getByLabel('提供商预设').selectOption('chatgpt')
    await form.getByRole('button', { name: 'Continue with ChatGPT', exact: true }).click()
    await form.getByRole('alert').filter({ hasText: '创建暂不可用' }).waitFor()
    assert.equal(accounts.length, 0)
    await form.getByRole('button', { name: 'Continue with ChatGPT', exact: true }).click()
    await page.getByRole('alert').filter({ hasText: '授权暂不可用' }).waitFor()
    await page.getByRole('button', { name: '选择 ChatGPT · 未完成的连接 1', exact: true }).waitFor()
    const retry = page.waitForResponse((response) => response.url().endsWith('/auth/attempts'))
    try {
      await page.getByRole('button', { name: '重新授权', exact: true }).click()
      await retryStarted.promise
      await page
        .getByRole('navigation', { name: '供应商实例' })
        .getByRole('button', { name: '添加提供商', exact: true })
        .click()
      assert.equal(
        await form.getByRole('button', { name: '保存连接', exact: true }).isDisabled(),
        true,
      )
      await form.getByRole('button', { name: '取消', exact: true }).click()
      await form.waitFor({ state: 'hidden' })
    } finally {
      retryGate.resolve()
    }
    await retry
    await page.getByRole('alert').filter({ hasText: '授权暂不可用' }).waitFor()
    assert.deepEqual(attempts, [
      '/model-providers/account-1/auth/attempts',
      '/model-providers/account-1/auth/attempts',
    ])
    assert.equal(accounts.length, 1)
  },
)

test(
  'Web browses provider instances without selecting a default and scopes account logout',
  { timeout: 20_000 },
  async (t) => {
    let defaultSelection = { instanceId: 'account-a', modelId: 'model-account-a' }
    let connectionReads = 0
    const signedOut = new Set()
    const selections = []
    const profiles = ['account-a', 'account-b'].map((id) => ({
      id,
      kind: 'chatgpt',
      vendor: 'openai',
      name: id,
      status: 'connected',
      planUsage: true,
    }))
    const keyConnection = {
      id: 'api-connection',
      kind: 'endpoint',
      vendor: 'custom',
      revision: 1,
      name: 'API gateway',
      protocol: 'openai-chat',
      baseUrl: 'https://gateway.example/v1',
      authentication: 'api-key',
      compatibility: {},
      models: [{ id: 'api-model', name: 'API model', contextWindow: 32768, maxOutputTokens: 4096 }],
      hasCredential: true,
      hasHeaders: false,
    }
    const { page } = await fixture(t, (api) => {
      const handle = api.handle.bind(api)
      api.handle = (route) => {
        const request = route.request()
        const path = new URL(request.url()).pathname.replace('/api/v1', '')
        const json = (body) =>
          route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
        const meta = () => ({
          apiVersion: 1,
          engine: 'pi',
          model: { provider: 'test', id: defaultSelection.modelId },
          configured: !signedOut.has(defaultSelection.instanceId),
          selection: null,
          target: null,
          capabilities: { tools: false },
        })
        if (path === '/meta') return json(meta())
        api.handleModelState = () =>
          json({
            defaultSelection,
            chatgpt: { enabled: true },
            instances: [
              keyConnection,
              ...profiles.map((profile) =>
                signedOut.has(profile.id)
                  ? { ...profile, status: 'signed_out', planUsage: false }
                  : profile,
              ),
            ],
          })
        if (path === '/model-providers') {
          connectionReads++
          return api.handleModelState()
        }
        const models = /^\/model-providers\/(account-[ab])\/models$/.exec(path)
        if (models)
          return json([
            {
              id: 'model-' + models[1],
              name: 'Model ' + models[1],
              contextWindow: 32768,
              maxOutputTokens: 4096,
            },
          ])
        if (path === '/model' && request.method() === 'PUT') {
          defaultSelection = request.postDataJSON()
          assert.equal(
            defaultSelection.modelId,
            defaultSelection.instanceId === 'api-connection'
              ? 'api-model'
              : 'model-' + defaultSelection.instanceId,
          )
          selections.push(defaultSelection)
          return api.handleModelState()
        }
        if (path === '/model-providers/account-b/auth/logout') {
          assert.equal(request.method(), 'POST')
          signedOut.add('account-b')
          return json({ revoked: true })
        }
        return handle(route)
      }
    })
    await page.evaluate(() => window.dispatchEvent(new Event('offline')))
    await page.getByRole('link', { name: '设置', exact: true }).click()
    const models = page.getByRole('group', { name: '可用模型目录' })
    await models.getByRole('radio', { name: /Model account-a/ }).waitFor()
    assert.equal(connectionReads, 1, 'One authoritative initial connection read')
    await page.getByRole('button', { name: '选择 ChatGPT · account-b', exact: true }).click()
    await models.getByRole('radio', { name: /Model account-b/ }).waitFor()
    assert.equal(
      defaultSelection.instanceId,
      'account-a',
      'Browsing an account does not activate it',
    )
    assert.deepEqual(selections, [])
    await page.getByRole('button', { name: '设为默认', exact: true }).click()
    await page.getByText('已设为新对话的默认模型', { exact: true }).waitFor()
    assert.equal(connectionReads, 2)
    await page.getByRole('button', { name: '选择 API gateway', exact: true }).click()
    await page.getByRole('button', { name: '设为默认', exact: true }).click()
    await page.getByText('已设为新对话的默认模型', { exact: true }).waitFor()
    await page.getByRole('button', { name: '选择 ChatGPT · account-b', exact: true }).click()
    assert.equal(await page.getByRole('tablist').count(), 0)
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    const logoutDialog = page.getByRole('dialog', { name: '退出「account-b」？', exact: true })
    await logoutDialog.getByRole('button', { name: '取消', exact: true }).click()
    assert.equal(signedOut.has('account-b'), false)
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await logoutDialog.getByRole('button', { name: '退出登录', exact: true }).click()
    await page.getByRole('button', { name: '退出登录', exact: true }).waitFor({ state: 'hidden' })
    assert.equal(defaultSelection.instanceId, 'api-connection')
    assert.equal(connectionReads, 4)
    assert.deepEqual(selections, [
      { instanceId: 'account-b', modelId: 'model-account-b' },
      { instanceId: 'api-connection', modelId: 'api-model' },
    ])
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    assert.equal(
      await page.getByRole('textbox', { name: '发送消息', exact: true }).isDisabled(),
      false,
    )
    const gate = Promise.withResolvers()
    let reply
    await page.route('**' + catalogPath, (route) => {
      reply = gate.promise.then(() =>
        route.fulfill({
          json: [{ id: 'late-a', name: 'Late A', contextWindow: 32768, maxOutputTokens: 4096 }],
        }),
      )
      return reply
    })
    try {
      const reading = page.waitForRequest('**' + catalogPath)
      await page.getByRole('button', { name: '选择聊天模型', exact: true }).click()
      const picker = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
      const rail = picker.getByRole('tablist', { name: '提供商列表', exact: true })
      const options = picker.getByRole('listbox', { name: '聊天模型列表' }).getByRole('option')
      await rail.getByRole('tab', { name: 'ChatGPT · account-a', exact: true }).click()
      await reading
      await options.filter({ hasText: 'Model account-a' }).waitFor()
      await picker.getByText(/model-account-a/).waitFor()
      await rail.getByRole('tab', { name: 'ChatGPT · account-b', exact: true }).click()
      await picker.getByText('该实例尚未授权，请前往设置更新凭据。', { exact: true }).waitFor()
      gate.resolve()
      await reply
      assert.equal(await options.count(), 0)
      assert.equal(selections.length, 2, 'Offline browsing and late catalogs never change defaults')
    } finally {
      gate.resolve()
      await reply
    }
  },
)

test(
  'Web shows availability for each ChatGPT account without disabling other models',
  { timeout: 20_000 },
  async (t) => {
    const endpoint = {
      id: 'gateway',
      kind: 'endpoint',
      revision: 1,
      vendor: 'custom',
      name: 'Gateway',
      protocol: 'openai-chat',
      baseUrl: 'https://gateway.example/v1',
      authentication: 'none',
      compatibility: {},
      models: [
        { id: 'gateway-model', name: 'Gateway model', contextWindow: 32768, maxOutputTokens: 4096 },
      ],
      hasCredential: false,
      hasHeaders: false,
    }
    const needsKey = { ...endpoint, id: 'needs-key', name: 'Needs key', authentication: 'api-key' }
    const noModels = { ...endpoint, id: 'no-models', name: 'Empty catalog', models: [] }
    const profiles = [
      { id: 'account-a', status: 'authorizing' },
      { id: 'account-b', status: 'busy' },
      { id: 'account-c', status: 'connected' },
    ].map((profile) => ({
      ...profile,
      kind: 'chatgpt',
      vendor: 'openai',
      name: profile.id,
      planUsage: true,
    }))
    const selection = { instanceId: endpoint.id, modelId: endpoint.models[0].id }
    const pendingLogin = {
      id: 'pending-login',
      status: 'pending',
      authorizationUrl: 'https://auth.openai.com/api/accounts/authorize',
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    }
    let completed = false
    let polls = 0
    let holdNextPoll = false
    const loginRead = Promise.withResolvers()
    const releaseLogin = Promise.withResolvers()
    t.after(() => releaseLogin.resolve())
    const { page } = await fixture(t, (api) => {
      const handle = api.handle.bind(api)
      api.handle = async (route) => {
        const path = new URL(route.request().url()).pathname.replace('/api/v1', '')
        const json = (body) =>
          route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
        if (path === '/meta')
          return json({
            apiVersion: 1,
            engine: 'pi',
            model: { provider: endpoint.name, id: selection.modelId },
            configured: true,
            selection,
            target: selection,
            capabilities: { tools: false },
          })
        if (path === '/model-providers')
          return json({
            defaultSelection: selection,
            instances: [endpoint, needsKey, noModels, ...profiles],
            chatgpt: { enabled: true, ...(!completed ? { pendingLogin } : {}) },
          })
        if (
          ['/model-providers/account-a/models', '/model-providers/account-c/models'].includes(path)
        )
          return json(
            Array.from({ length: path.includes('account-c') ? 25 : 1 }, (_, index) => ({
              id: `chat-model-${index + 1}`,
              name: `Chat model ${index + 1}`,
              contextWindow: 32768,
              maxOutputTokens: 4096,
            })),
          )
        if (path === '/model-auth-attempts/pending-login') {
          polls++
          if (holdNextPoll) {
            holdNextPoll = false
            loginRead.resolve()
            await releaseLogin.promise
          }
          if (!completed) return json(pendingLogin)
          profiles[0].status = 'connected'
          return json({ ...pendingLogin, status: 'completed', instanceId: 'account-a' })
        }
        return handle(route)
      }
    })
    await page.getByRole('button', { name: '选择聊天模型', exact: true }).click()
    const picker = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    const rail = picker.getByRole('tablist', { name: '提供商列表', exact: true })
    const search = picker.getByRole('combobox', { name: '搜索聊天模型或提供商' })
    await search.fill('gateway-model')
    const result = picker.getByRole('listbox', { name: '聊天模型列表' }).getByRole('option')
    await result.filter({ hasText: 'Gateway model' }).waitFor()
    assert.equal(await result.count(), 1, 'The unauthenticated gateway is not a shortcut')
    await search.fill('')
    await rail.getByRole('tab', { name: 'ChatGPT · account-a', exact: true }).click()
    await picker.getByText('该账号正在授权，请完成或取消登录。', { exact: true }).waitFor()
    assert.equal(await result.count(), 0)
    await rail.getByRole('tab', { name: 'ChatGPT · account-b', exact: true }).click()
    await picker.getByText('该账号正在更新，请稍后再试。', { exact: true }).waitFor()
    assert.equal(await result.count(), 0)
    await rail.getByRole('tab', { name: 'ChatGPT · account-c', exact: true }).click()
    await result.filter({ hasText: 'Chat model 25' }).waitFor()
    assert.equal(await result.count(), 25)
    await page.keyboard.press('Escape')
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: '选择 Needs key', exact: true }).click()
    await page.getByText('请先在「连接配置」中补充 API Key。', { exact: true }).waitFor()
    assert.equal(
      await page.getByRole('button', { name: '刷新模型', exact: true }).isDisabled(),
      true,
    )
    await page.getByRole('button', { name: '选择 Empty catalog', exact: true }).click()
    await page
      .getByText('可点击「获取模型」，或在「连接配置」中手动填写模型 ID。', { exact: true })
      .waitFor()
    assert.equal(
      await page.getByRole('button', { name: '获取模型', exact: true }).isEnabled(),
      true,
    )
    await page.getByRole('tab', { name: '连接配置', exact: true }).click()
    assert.equal(
      await page.getByRole('button', { name: '测试连接', exact: true }).isDisabled(),
      true,
    )
    await page.getByRole('tab', { name: '可用模型', exact: true }).click()
    await page.getByRole('button', { name: '选择 ChatGPT · account-a', exact: true }).click()
    await page.getByText('请在系统浏览器中完成此账号的授权…', { exact: true }).waitFor()
    await page.getByText('请先完成 ChatGPT 授权，再选择模型。', { exact: true }).waitFor()
    holdNextPoll = true
    await loginRead.promise
    const accountBox = await page.getByRole('region', { name: 'ChatGPT 连接' }).boundingBox()
    const modelBox = await page
      .getByText('请先完成 ChatGPT 授权，再选择模型。', { exact: true })
      .boundingBox()
    assert.ok(accountBox.y + accountBox.height <= modelBox.y)
    await page.getByRole('button', { name: '选择 ChatGPT · account-b', exact: true }).click()
    await page.getByText('此账号正在更新，请稍后再试。', { exact: true }).waitFor()
    await page.getByRole('button', { name: '选择 ChatGPT · account-c', exact: true }).click()
    await page.getByText('已授权 · 可使用 ChatGPT 计划', { exact: true }).waitFor()
    const gateway = page.getByRole('button', { name: '选择 Gateway', exact: true })
    await gateway.click()
    assert.equal(await page.getByRole('region', { name: 'ChatGPT 连接' }).count(), 0)
    completed = true
    releaseLogin.resolve()
    await page
      .getByRole('button', { name: '选择 ChatGPT · account-a', exact: true })
      .getByText('ChatGPT · 已授权', { exact: true })
      .waitFor()
    assert.ok(polls > 0, 'Login continues while another provider is selected')
    assert.equal(await gateway.getAttribute('aria-pressed'), 'true')
    assert.equal(await page.getByRole('region', { name: 'ChatGPT 连接' }).count(), 0)
    await page.getByText('ChatGPT 登录成功，可在提供商列表中查看账号。', { exact: true }).waitFor()
    await page.getByRole('button', { name: '选择 ChatGPT · account-c', exact: true }).click()
    assert.equal(await page.getByRole('button', { name: '知道了', exact: true }).count(), 0)
    await page.getByRole('button', { name: '选择 ChatGPT · account-a', exact: true }).click()
    await page.getByRole('button', { name: '知道了', exact: true }).waitFor()
  },
)

test(
  'Web ignores stale model status and sends the visible selection when the default changes',
  { timeout: 30_000 },
  async (t) => {
    const a = { instanceId: 'provider-a', modelId: 'model-a' }
    const b = { instanceId: 'provider-b', modelId: 'model-b' }
    let selected = a
    let phase = 'initial'
    let oldHeld = false
    let returnHeld = false
    const oldStarted = Promise.withResolvers()
    const oldGate = Promise.withResolvers()
    const oldDone = Promise.withResolvers()
    const newDone = Promise.withResolvers()
    const returnStarted = Promise.withResolvers()
    const returnGate = Promise.withResolvers()
    const submitted = Promise.withResolvers()
    t.after(() => {
      oldGate.resolve()
      returnGate.resolve()
    })
    const instances = [a, b].map((ref) => ({
      id: ref.instanceId,
      kind: 'endpoint',
      revision: 1,
      vendor: 'custom',
      name: ref === a ? 'Gateway A' : 'Gateway B',
      protocol: 'openai-chat',
      baseUrl: 'https://gateway.example/v1',
      authentication: 'none',
      compatibility: {},
      models: [{ id: ref.modelId, name: ref.modelId, contextWindow: 32768, maxOutputTokens: 4096 }],
      hasCredential: false,
      hasHeaders: false,
    }))
    const modelStatus = (target) => ({
      model: {
        provider: target.instanceId === a.instanceId ? 'Gateway A' : 'Gateway B',
        id: target.modelId,
      },
      configured: true,
      selection: target,
      target,
    })
    const { page, input, api } = await fixture(t, (api) => {
      const handle = api.handle.bind(api)
      api.handle = async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        const path = url.pathname.replace('/api/v1', '')
        const json = (body) =>
          route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
        const state = () => ({ defaultSelection: selected, instances, chatgpt: { enabled: true } })
        if (path === '/meta') {
          const snapshot = {
            apiVersion: 1,
            engine: 'pi',
            ...modelStatus(selected),
            capabilities: { tools: false },
          }
          if (phase === 'old' && !oldHeld) {
            oldHeld = true
            oldStarted.resolve()
            await oldGate.promise
            await json(snapshot)
            oldDone.resolve()
            return
          }
          if (phase === 'return' && !returnHeld) {
            returnHeld = true
            returnStarted.resolve()
            await returnGate.promise
            return json(snapshot)
          }
          await json(snapshot)
          if (phase === 'old' && snapshot.target.instanceId === b.instanceId) newDone.resolve()
          return
        }
        if (path === '/model-providers') return json(state())
        if (path === '/model' && request.method() === 'PUT') {
          selected = request.postDataJSON()
          return json(state())
        }
        if (path === '/model') return json(modelStatus(Object.fromEntries(url.searchParams)))
        if (path === '/runs' && request.method() === 'POST')
          submitted.resolve(request.postDataJSON())
        return handle(route)
      }
    })
    await page.getByTitle('Gateway A / model-a', { exact: true }).waitFor()
    phase = 'old'
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await oldStarted.promise
    await page.getByRole('button', { name: '选择 Gateway B', exact: true }).click()
    await page.getByRole('button', { name: '设为默认', exact: true }).click()
    await page.getByText('已设为新对话的默认模型', { exact: true }).waitFor()
    await newDone.promise
    oldGate.resolve()
    await oldDone.promise
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)),
        ),
    )
    phase = 'return'
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await returnStarted.promise
    await page.getByTitle('Gateway B / model-b', { exact: true }).waitFor()
    selected = a
    api.setBehavior('lost-run-response')
    await input.fill('发送给当前显示的模型')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    const first = await submitted.promise
    assert.deepEqual(first.expectedTarget, b)
    await page.getByRole('alert').filter({ hasText: 'Failed to fetch' }).waitFor()
    returnGate.resolve()
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await page.getByTitle('Gateway B / model-b', { exact: true }).waitFor()
    api.setBehavior('complete')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await page
      .getByRole('article', { name: '你的消息' })
      .getByText('发送给当前显示的模型')
      .waitFor()
    assert.deepEqual(api.lastRequest, first)
    assert.equal(api.runCount, 1)
  },
)
