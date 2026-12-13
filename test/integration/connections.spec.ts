import { expect, test } from '@playwright/test'
import { modelProvider, samplePng } from '../../apps/server/test/helpers/model-provider.mjs'
import { startWebWithBackend } from './harness'

interface ProviderInstanceSummary {
  id: string
  name: string
  vendor?: string
  protocol?: string
  baseUrl?: string
  authentication?: string
  models: Array<{
    id: string
    contextWindow?: number
    maxOutputTokens?: number
    supportsImages?: boolean
  }>
}

interface ProviderStateResponse {
  instances: ProviderInstanceSummary[]
  defaultSelection: { instanceId: string; modelId: string } | null
}

test('browser configures a custom provider, probes and chats without restart, preserves secrets on edit and restores selection', async ({
  browser,
}) => {
  const cleanups: Array<() => void | Promise<void>> = []
  const remote = await modelProvider({
    after(fn) {
      cleanups.push(fn)
    },
  })
  let env: Awaited<ReturnType<typeof startWebWithBackend>> | undefined

  try {
    env = await startWebWithBackend({
      browser,
      prefix: 'ashore-browser-connections-',
      token: 'browser-connections-token',
      contextOptions: { viewport: { width: 1280, height: 900 } },
    })
    const { page, errors } = env
    const apiJson = <T>(path: string, method = 'GET', body?: unknown) =>
      page.evaluate(
        async ({ target, verb, payload }) =>
          (
            await fetch(`/api/v1${target}`, {
              method: verb,
              ...(payload !== undefined
                ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
                : {}),
            })
          ).json() as Promise<T>,
        { target: path, verb: method, payload: body },
      )
    let connectionReads = 0
    page.on('request', (request) => {
      if (
        new URL(request.url()).pathname === '/api/v1/model-providers' &&
        request.method() === 'GET'
      )
        connectionReads++
    })

    await page.goto(env.url)
    const composer = page.getByRole('textbox', { name: '发送消息', exact: true })
    const send = page.getByRole('button', { name: '发送消息', exact: true })
    await expect(page.getByText('会话模型不可用，请先配置模型。', { exact: true })).toBeVisible()
    await expect(send).toBeDisabled()
    expect(connectionReads).toBe(0)

    await page.getByRole('link', { name: '打开设置', exact: true }).click()
    await expect(page.getByText('还没有模型来源', { exact: true })).toBeVisible()
    expect(connectionReads).toBe(1)

    await page.getByRole('button', { name: '添加来源', exact: true }).click()
    const form = page.locator('.connection-form')
    await form.getByRole('button', { name: '自定义提供商', exact: true }).click()
    await form.getByLabel('实例名称').fill('Browser gateway')
    await form.getByLabel('API 地址').fill(`${remote.url}/v1`)
    await form.getByLabel('API Key', { exact: true }).fill('browser-private-key')
    await form.getByLabel(/初始模型 ID/).fill('browser-custom-model')
    await form.getByText('高级设置', { exact: true }).click()
    await form.getByLabel('自定义请求头').fill('{"X-Gateway-Key":"browser-private-header"}')
    expect(
      await form
        .getByRole('button', { name: '保存连接', exact: true })
        .evaluate((button) => button.getBoundingClientRect().bottom <= window.innerHeight),
    ).toBe(true)

    const saveGate = Promise.withResolvers<void>()
    await page.route('**/api/v1/model-providers', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await saveGate.promise
      const response = await route.fetch()
      await page.route(
        '**/api/v1/meta',
        (meta) =>
          meta.fulfill({
            status: 503,
            json: { error: { code: 'unavailable', message: '状态刷新失败' } },
          }),
        { times: 1 },
      )
      await route.fulfill({ response })
    })
    try {
      await form.getByRole('button', { name: '保存连接', exact: true }).click()
      await expect(form.getByRole('button', { name: '保存中…', exact: true })).toBeVisible()
      await expect(form.getByRole('button', { name: '取消', exact: true })).toBeDisabled()
      await page.keyboard.press('Escape')
      await expect(form).toBeVisible()
    } finally {
      saveGate.resolve()
    }
    await expect(form).toBeHidden()
    await expect(
      page.getByText('连接已保存，但聊天状态刷新失败，请重新打开设置。', { exact: true }),
    ).toBeVisible()
    await page.unroute('**/api/v1/model-providers')

    const models = page.getByRole('list', { name: '可用模型目录', exact: true })
    await expect(models.getByText('browser-custom-model', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'browser-custom-model的参数设置', exact: true }).click()
    const modelMenu = page.getByRole('dialog', { name: 'browser-custom-model 参数', exact: true })
    const imageSwitch = modelMenu.getByRole('switch', { name: '支持图片输入', exact: true })
    await imageSwitch.click()
    await expect(imageSwitch).toHaveAttribute('aria-checked', 'true')
    await expect(imageSwitch).toBeEnabled()
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: '测试连接', exact: true }).click()
    await expect(page.getByText('连接正常', { exact: true })).toBeVisible()
    expect(remote.requests[0]?.body.messages.at(-1)?.content).toBe('Reply with OK.')
    expect((await apiJson<{ configured: boolean }>('/meta')).configured).toBe(false)

    await page
      .getByRole('button', { name: '将 browser-custom-model 设为默认', exact: true })
      .click()
    await expect(page.getByText('已设为新对话的默认模型', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '关闭设置', exact: true }).click()
    expect((await apiJson<{ supportsImages?: boolean }>('/meta')).supportsImages).toBe(true)

    const alternateState = await apiJson<ProviderStateResponse>('/model-providers', 'POST', {
      name: 'Alternate gateway',
      vendor: 'custom',
      protocol: 'openai-chat',
      baseUrl: `${remote.url}/v1`,
      authentication: 'api-key',
      apiKey: 'alternate-private-key',
      models: [{ id: 'alternate-model' }],
    })
    const primary = alternateState.instances[0]!
    const alternate = alternateState.instances.at(-1)!

    // Seed an empty conversation bound to alternate, switch its model, and verify stale-target detection + PNG upload.
    const { id: originalId } = await apiJson<{ id: string }>('/conversations', 'POST', {
      selection: { instanceId: alternate.id, modelId: 'alternate-model' },
    })
    await page.reload()
    await page
      .getByRole('navigation', { name: '对话列表' })
      .getByRole('button', { name: '新对话', exact: true })
      .click()
    await expect(
      page.getByTitle('Alternate gateway / alternate-model', { exact: true }),
    ).toBeVisible()
    await composer.fill('Browser first message')

    const picker = page.getByRole('button', { name: '选择聊天模型', exact: true })
    const pickerPanel = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    const rail = pickerPanel.getByRole('tablist', { name: '提供商列表', exact: true })
    const quickModels = pickerPanel.getByRole('listbox', { name: '聊天模型列表' })
    const primaryResult = quickModels.getByRole('option', { name: /browser-custom-model/ })
    const alternateResult = quickModels.getByRole('option', { name: /alternate-model/ })

    await picker.click()
    await rail.getByRole('tab', { name: 'Browser gateway', exact: true }).click()
    await primaryResult.click()
    await expect(pickerPanel).toBeHidden()
    await expect(
      page.getByTitle('Browser gateway / browser-custom-model', { exact: true }),
    ).toBeVisible()

    await page.getByLabel('选择附件', { exact: true }).setInputFiles({
      name: 'fixture.png',
      mimeType: 'image/png',
      buffer: Buffer.from(samplePng, 'base64'),
    })
    const attachment = page.getByRole('list', { name: '待发送附件', exact: true })
    await expect(attachment.getByText('fixture.png', { exact: true })).toBeVisible()

    const callsBeforeStaleSend = remote.requests.length
    await apiJson(`/conversations/${originalId}/model`, 'PUT', {
      instanceId: alternate.id,
      modelId: 'alternate-model',
    })
    await send.click()
    await expect(page.getByRole('alert').filter({ hasText: '会话模型已改变' })).toBeVisible()
    expect(remote.requests).toHaveLength(callsBeforeStaleSend)
    await expect(composer).toHaveValue('Browser first message')
    await page.getByRole('alert').getByRole('button', { name: '重试', exact: true }).click()
    await expect(
      page.getByTitle('Alternate gateway / alternate-model', { exact: true }),
    ).toBeVisible()
    await expect(send).toBeDisabled()
    await expect(attachment.getByText('fixture.png', { exact: true })).toBeVisible()

    await picker.click()
    await rail.getByRole('tab', { name: 'Browser gateway', exact: true }).click()
    await primaryResult.click()
    await expect(pickerPanel).toBeHidden()
    await send.click()
    await expect(page.getByText('Provider reply', { exact: true })).toBeVisible()
    const firstTitle = page.getByRole('heading', { name: 'Browser first message', exact: true })
    await expect(firstTitle).toBeVisible()
    await expect(
      page
        .getByRole('list', { name: '附件', exact: true })
        .getByText('fixture.png', { exact: true }),
    ).toBeVisible()
    const lastMessageContent = remote.requests.at(-1)?.body.messages.at(-1)?.content
    expect(Array.isArray(lastMessageContent) ? lastMessageContent.at(-1) : undefined).toEqual({
      type: 'image_url',
      image_url: { url: `data:image/png;base64,${samplePng}` },
    })

    // Edit provider leaving secrets blank; reload #/settings and verify secrets survive and never leak to storage.
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: '查看 Browser gateway', exact: true }).click()
    await page.getByRole('tab', { name: '连接配置', exact: true }).click()
    const edit = page.locator('.connection-form')
    await expect(edit.getByPlaceholder('已保存，留空保持不变')).toHaveValue('')
    await edit.getByLabel('实例名称').fill('Renamed gateway')
    await edit.getByRole('button', { name: '保存更改', exact: true }).click()
    await expect(page.getByText('已保存', { exact: true })).toBeVisible()
    await page.reload()
    expect(new URL(page.url()).hash).toBe('#/settings')
    await page.getByRole('button', { name: '查看 Renamed gateway', exact: true }).click()
    await page.getByRole('button', { name: '测试连接', exact: true }).click()
    await expect(page.getByText('连接正常', { exact: true })).toBeVisible()
    expect(remote.requests.at(-1)?.headers.authorization).toBe('Bearer browser-private-key')
    expect(remote.requests.at(-1)?.headers['x-gateway-key']).toBe('browser-private-header')
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/browser-private/)

    // Refresh models, verify metadata preserved across edits, and set discovered-model as new default.
    await page.getByRole('button', { name: '刷新模型', exact: true }).click()
    await expect(page.getByText('已获取 2 个模型', { exact: true })).toBeVisible()
    const discovered = models.getByText('discovered-model', { exact: true })
    await expect(discovered).toBeVisible()
    const saved = await apiJson<ProviderStateResponse>('/model-providers')
    expect(saved.instances[0]?.models[1]?.contextWindow).toBe(65536)
    expect(saved.instances[0]?.models[1]?.maxOutputTokens).toBe(8192)
    expect(saved.instances[0]?.models[0]?.supportsImages).toBe(true)
    await page.getByRole('button', { name: '将 discovered-model 设为默认', exact: true }).click()
    await expect(page.getByText('已设为新对话的默认模型', { exact: true })).toBeVisible()

    // Existing conversation keeps its original bound model; switching starts an isolated conversation.
    await page.getByRole('button', { name: '关闭设置', exact: true }).click()
    await expect(
      page.getByTitle('Renamed gateway / browser-custom-model', { exact: true }),
    ).toBeVisible()
    await composer.fill('Continue on the original binding')
    await send.click()
    await expect(page.getByText('Provider reply', { exact: true }).nth(1)).toBeVisible()
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeHidden()
    expect(remote.requests.at(-1)?.body.model).toBe('browser-custom-model')

    await picker.click()
    await rail.getByRole('tab', { name: 'Renamed gateway', exact: true }).click()
    await quickModels.getByRole('option', { name: /discovered-model/ }).click()
    await expect(pickerPanel).toBeHidden()
    await composer.fill('New conversation uses the chosen model')
    await send.click()
    await expect(page.getByText('Provider reply', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeHidden()
    expect(remote.requests.at(-1)?.body.model).toBe('discovered-model')
    await page.getByRole('button', { name: /，对话操作$/ }).click()
    await page.getByRole('menuitem', { name: '重命名', exact: true }).click()
    const renameInput = page.getByLabel('对话标题')
    await renameInput.fill('可修复的绑定')
    await renameInput.press('Enter')
    await expect(renameInput).toBeHidden()
    await expect(page.getByRole('heading', { name: '可修复的绑定', exact: true })).toBeVisible()

    await composer.fill('Keep this draft while choosing another supplier')
    await picker.click()
    await expect(
      pickerPanel.getByText('选择其他模型将开启新对话，当前草稿会保留。', { exact: true }),
    ).toBeVisible()
    await pickerPanel
      .getByRole('combobox', { name: '搜索聊天模型或提供商' })
      .fill('alternate-model')
    await alternateResult.click()
    await expect(pickerPanel).toBeHidden()
    await expect(composer).toHaveValue('Keep this draft while choosing another supplier')
    expect((await apiJson<unknown[]>('/conversations')).length).toBe(2)

    remote.hold = true
    await send.click()
    await expect(page.getByText('Provider reply', { exact: true })).toBeVisible()
    await expect(picker).toHaveAttribute('aria-disabled', 'true')
    remote.gate?.resolve()
    remote.hold = false
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeHidden()
    expect(remote.requests.at(-1)?.headers.authorization).toBe('Bearer alternate-private-key')
    expect(remote.requests.at(-1)?.body.model).toBe('alternate-model')
    expect(JSON.stringify(remote.requests.at(-1)?.body.messages)).not.toMatch(
      /Browser first message|original binding/,
    )
    const preserved = await apiJson<{
      conversation: { binding?: { instanceId: string } }
      messages: unknown[]
    }>(`/conversations/${originalId}`)
    expect(preserved.conversation.binding?.instanceId).toBe(primary.id)
    expect(preserved.messages).toHaveLength(4)
    expect((await apiJson<ProviderStateResponse>('/model-providers')).defaultSelection).toEqual({
      instanceId: primary.id,
      modelId: 'discovered-model',
    })

    // Remove discovered-model from bound provider, verify local rejection, repair via refresh, then delete provider.
    const boundConversation = page.getByRole('button', { name: '可修复的绑定', exact: true })
    await boundConversation.click()
    await expect(page.getByRole('heading', { name: '可修复的绑定', exact: true })).toBeVisible()
    const draft = 'Send this original draft after restoring the bound model'
    await composer.fill(draft)
    const newDefault = { instanceId: alternate.id, modelId: 'alternate-model' }
    await apiJson('/model', 'PUT', newDefault)
    await apiJson(`/model-providers/${primary.id}`, 'PATCH', {
      name: 'Renamed gateway',
      vendor: primary.vendor,
      protocol: primary.protocol,
      baseUrl: primary.baseUrl,
      authentication: primary.authentication,
      models: [{ id: 'browser-custom-model' }],
    })

    const beforeRepair = remote.calls
    await send.click()
    const availability = page.getByText('Renamed gateway · discovered-model 暂不可用', {
      exact: true,
    })
    await expect(availability).toBeVisible()
    await expect(send).toBeDisabled()
    expect(remote.calls).toBe(beforeRepair)

    await page.getByRole('link', { name: '检查连接', exact: true }).click()
    await expect(page.getByRole('region', { name: '供应商详情' })).toHaveAttribute(
      'data-instance-id',
      primary.id,
    )
    await expect(page.getByText(/会话绑定模型 discovered-model/)).toBeVisible()
    await page.getByRole('button', { name: '刷新模型', exact: true }).click()
    await expect(page.getByText('已获取 2 个模型', { exact: true })).toBeVisible()
    await expect(models.locator('[role="listitem"][data-binding="true"]')).toContainText(
      'discovered-model',
    )
    await page.getByRole('button', { name: '关闭设置', exact: true }).click()
    await expect(availability).toBeHidden()
    await expect(composer).toHaveValue(draft)
    await send.click()
    await expect(
      page
        .getByRole('article', { name: '助手回复' })
        .nth(1)
        .getByText('Provider reply', { exact: true }),
    ).toBeVisible()
    expect(remote.requests.at(-1)?.headers.authorization).toBe('Bearer browser-private-key')
    expect(remote.requests.at(-1)?.body.model).toBe('discovered-model')
    expect((await apiJson<ProviderStateResponse>('/model-providers')).defaultSelection).toEqual(
      newDefault,
    )

    await composer.fill('另开对话时保留这段草稿')
    expect(
      await page.evaluate(
        async (id) => (await fetch(`/api/v1/model-providers/${id}`, { method: 'DELETE' })).status,
        primary.id,
      ),
    ).toBe(200)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: '关闭设置', exact: true }).click()
    await expect(
      page.getByText('模型 discovered-model 的连接实例已移除', { exact: true }),
    ).toBeVisible()
    const startOver = page.getByRole('button', { name: '另开对话', exact: true })
    await expect(send).toBeDisabled()
    await startOver.click()
    await expect(page.getByRole('heading', { name: '从哪里开始？', exact: true })).toBeVisible()
    await expect(composer).toHaveValue('另开对话时保留这段草稿')
    expect((await apiJson<unknown[]>('/conversations')).length).toBe(3)

    await boundConversation.click()
    await expect(startOver).toBeVisible()
    await page.reload()
    await expect(startOver).toBeVisible()
    await picker.click()
    await expect(quickModels.getByRole('option', { name: /alternate-model/ })).toBeVisible()
    await expect(quickModels.getByRole('option')).toHaveCount(1)
    expect(errors).toEqual([])
  } finally {
    await env?.close()
    for (const cleanup of cleanups.reverse()) await cleanup()
  }
})
