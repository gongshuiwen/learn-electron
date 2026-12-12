import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { ModelRef, StartConversationRunRequest } from '@/api'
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
  await expect.element(text('无法读取模型来源。')).toBeVisible()
  await btn('关闭设置').click()
  await link('设置').click()
  await btn('查看 ChatGPT · Account A').click()
  const list = page.getByRole('list', { name: '可用模型目录', exact: true })
  const cached = list.getByText(model.name, { exact: true })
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
    await btn('关闭设置').click()
    await link('设置').click()
    await reading.promise
    await btn('测试连接').click()
    await expect.element(text('连接正常')).toBeVisible()
    gate.resolve({ invalid: true })
    await expect.element(text('模型目录暂不可用，请点击刷新模型重试。')).toBeVisible()
    await expect.element(cached).toBeVisible()
    await expect.element(btn('刷新模型')).toBeEnabled()
    await expect.element(text('连接正常')).toBeVisible()

    await btn('关闭设置').click()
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
    await btn('查看 ChatGPT · Account A').click()
    await tracker.started
    await btn('Account A的账户操作').click()
    await page.getByRole('menuitem', { name: '退出登录', exact: true }).click()
    await page
      .getByRole('alertdialog', { name: '退出「Account A」？', exact: true })
      .getByRole('button', { name: '退出登录', exact: true })
      .click()
    await tracker.aborted
    gate.resolve([model])
    await expect
      .element(page.getByText('请先完成 ChatGPT 授权，再选择模型。', { exact: true }).first())
      .toBeVisible()
    await expect
      .element(page.getByRole('list', { name: '可用模型目录', exact: true }))
      .not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: /设为默认/ })).not.toBeInTheDocument()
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
    await btn('查看 ChatGPT · Account A').click()
    await tracker.started
    await btn('获取模型').click()
    await tracker.aborted
    gate.resolve([model])
    const list = page.getByRole('list', { name: '可用模型目录', exact: true })
    await expect.element(list.getByText('Model refreshed', { exact: true })).toBeVisible()
    await expect.element(list.getByText('默认', { exact: true })).not.toBeInTheDocument()
    await expect.element(btn('将 Model refreshed 设为默认')).toBeEnabled()
  } finally {
    tracker.restore()
    gate.resolve([model])
  }
})

test('browses sources without changing default, supports default switcher and scopes account logout', async () => {
  let defaultSelection: ModelRef = { instanceId: 'account-a', modelId: 'model-account-a' }
  let connectionReads = 0
  const signedOut = new Set<string>()
  const selections: ModelRef[] = []
  const saveDefault = Promise.withResolvers<void>()
  const logout = Promise.withResolvers<void>()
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
        if (defaultSelection.instanceId === keyConnection.id) await saveDefault.promise
        return json(providersPayload())
      }),
      http.post('/api/v1/model-providers/account-b/auth/logout', async () => {
        await logout.promise
        signedOut.add('account-b')
        return json({ revoked: true })
      }),
    ],
  })

  window.dispatchEvent(new Event('offline'))
  await link('设置').click()
  await expect.element(btn('查看 ChatGPT · account-a')).toBeVisible()
  expect(connectionReads).toBe(1)

  await btn('查看 ChatGPT · account-b').click()
  const models = page.getByRole('list', { name: '可用模型目录', exact: true })
  await expect.element(models.getByText('Model account-b', { exact: true })).toBeVisible()
  expect(defaultSelection.instanceId).toBe('account-a')
  expect(selections).toEqual([])

  await btn('将 Model account-b 设为默认').click()
  await expect.element(text('已设为新对话的默认模型')).toBeVisible()
  expect(connectionReads).toBe(2)

  // Quick-switch default model directly from the Models root view without shifting SourceList.
  await btn('返回模型来源').click()
  const trigger = page.getByRole('combobox', { name: '选择新对话默认模型', exact: true })
  const directory = () => document.getElementById('setting-provider-directory')!
  const width = () => trigger.element().getBoundingClientRect().width
  const initialWidth = width()
  const listTopBefore = directory().getBoundingClientRect().top
  await trigger.click()
  await page
    .getByRole('listbox', { name: '新对话默认模型列表', exact: true })
    .getByRole('option', { name: 'API model', exact: true })
    .click()
  try {
    await expect.element(trigger).toHaveAttribute('aria-busy', 'true')
    await expect
      .element(trigger.getByText('API gateway · API model', { exact: true }))
      .toBeVisible()
    await expect.element(trigger).toBeDisabled()
    expect(trigger.element().querySelector('[data-slot="spinner"]')).toBeVisible()
    await expect.element(page.getByText('保存中…', { exact: true })).toBeVisible()
    expect(trigger.element().querySelector('[data-slot="select-icon"]')).not.toBeVisible()
    expect(width()).toBe(initialWidth)
    expect(directory().getBoundingClientRect().top).toBe(listTopBefore)
  } finally {
    saveDefault.resolve()
  }
  await expect.element(text('已设为新对话的默认模型')).toBeVisible()
  expect(width()).toBe(initialWidth)
  expect(directory().getBoundingClientRect().top).toBe(listTopBefore)
  expect(trigger.element().querySelector('[data-slot="select-icon"]')).toBeVisible()

  // Clicking the trailing chevron edge of a source row opens its detail view.
  const accountRow = document.getElementById('source-row-account-b')!
  const accountRowRect = accountRow.getBoundingClientRect()
  await userEvent.click(accountRow, {
    position: { x: Math.max(4, accountRowRect.width - 10), y: accountRowRect.height / 2 },
  })
  await btn('account-b的账户操作').click()
  await page.getByRole('menuitem', { name: '退出登录', exact: true }).click()
  const logoutDialog = page.getByRole('alertdialog', { name: '退出「account-b」？', exact: true })
  await logoutDialog.getByRole('button', { name: '取消', exact: true }).click()
  expect(signedOut.has('account-b')).toBe(false)

  await btn('account-b的账户操作').click()
  await page.getByRole('menuitem', { name: '退出登录', exact: true }).click()
  const confirmLogout = logoutDialog.getByRole('button', { name: '退出登录', exact: true })
  await expect.element(confirmLogout).toBeVisible()
  await Promise.all(
    logoutDialog
      .element()
      .getAnimations()
      .map((animation) => animation.finished),
  )
  const cancel = logoutDialog.getByRole('button', { name: '取消' })
  const cancelLeft = cancel.element().getBoundingClientRect().left
  try {
    await confirmLogout.click()
    await expect.element(logoutDialog.getByRole('button', { name: '正在退出…' })).toBeDisabled()
    expect(cancel.element().getBoundingClientRect().left).toBe(cancelLeft)
  } finally {
    logout.resolve()
  }
  await expect.element(btn('为 account-b 重新授权')).toBeVisible()
  expect(defaultSelection.instanceId).toBe('api-connection')
  expect(connectionReads).toBe(4)
  expect(selections).toEqual([
    { instanceId: 'account-b', modelId: 'model-account-b' },
    { instanceId: 'api-connection', modelId: 'api-model' },
  ])

  await btn('关闭设置').click()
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
    await btn('查看 Gateway B').click()
    await btn('将 model-b 设为默认').click()
    await expect.element(text('已设为新对话的默认模型')).toBeVisible()
    await newDone.promise
    oldGate.resolve()
    await oldDone.promise
    await new Promise<void>((r) =>
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => r())),
    )

    phase = 'return'
    await btn('关闭设置').click()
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
    await btn('关闭设置').click()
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
