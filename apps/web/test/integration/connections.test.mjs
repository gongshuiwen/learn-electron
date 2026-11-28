import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { startServer } from '../../../server/src/server.ts'
import { modelProvider, samplePng } from '../../../server/test/helpers/model-provider.mjs'

test(
  'browser configures a custom provider, probes and chats without restart, preserves secrets on edit and restores selection',
  { timeout: 60_000 },
  async (t) => {
    const remote = await modelProvider(t)
    const dataDir = await mkdtemp(join(tmpdir(), 'learn-electron-browser-connections-'))
    const backend = await startServer({ token: 'browser-connections-token', dataDir })
    let web
    let browser
    t.after(async () => {
      await browser?.close()
      await web?.close()
      await backend.close()
      assert.equal(dirname(resolve(dataDir)), resolve(tmpdir()))
      await rm(dataDir, { recursive: true, force: true })
    })
    web = await preview({
      configFile: false,
      root: fileURLToPath(new URL('../../', import.meta.url)),
      build: { outDir: fileURLToPath(new URL('../../../../out/web/', import.meta.url)) },
      preview: {
        port: 0,
        host: '127.0.0.1',
        proxy: {
          '/api': {
            target: backend.url,
            changeOrigin: true,
            configure(proxy) {
              proxy.on('proxyReq', (request) => {
                request.removeHeader('origin')
                request.setHeader('Authorization', 'Bearer browser-connections-token')
              })
            },
          },
        },
      },
    })
    browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' })
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    page.setDefaultTimeout(10_000)
    const errors = []
    let connectionReads = 0
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('request', (request) => {
      if (
        new URL(request.url()).pathname === '/api/v1/model-providers' &&
        request.method() === 'GET'
      )
        connectionReads++
    })
    await page.goto(web.resolvedUrls.local[0])
    const composer = page.getByRole('textbox', { name: '发送消息', exact: true })
    const send = page.getByRole('button', { name: '发送消息', exact: true })
    await page.getByText('会话模型不可用，请先配置模型。', { exact: true }).waitFor()
    assert.equal(await send.isDisabled(), true)
    assert.equal(connectionReads, 0, 'Chat does not load model configuration')
    assert.equal(await page.getByRole('region', { name: '模型设置', exact: true }).count(), 0)
    await page.getByRole('link', { name: '打开设置', exact: true }).click()
    await page.getByRole('heading', { name: '模型', exact: true, level: 1 }).waitFor()
    await page.getByRole('navigation', { name: '供应商实例', exact: true }).waitFor()
    await page.getByText('还没有提供商', { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: '添加提供商', exact: true }).count(), 1)
    assert.equal(await page.getByRole('region', { name: '供应商详情', exact: true }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Continue with ChatGPT' }).count(), 0)
    assert.equal(connectionReads, 1, 'One initial request provides all connection state')
    const screenshotDir = fileURLToPath(new URL('../../../../.cache/', import.meta.url))
    await mkdir(screenshotDir, { recursive: true })
    await page.screenshot({ path: join(screenshotDir, 'model-settings-empty.png'), fullPage: true })
    await page
      .getByRole('navigation', { name: '供应商实例', exact: true })
      .getByRole('button', { name: '添加提供商', exact: true })
      .click()
    assert.equal(await page.getByRole('tablist').count(), 0)
    const form = page.locator('.connection-form')
    assert.equal(await form.getByLabel('接口协议').isVisible(), true)
    assert.equal(await form.getByLabel('认证方式').isVisible(), true)
    const preset = form.getByLabel('提供商预设')
    await preset.selectOption('deepseek')
    assert.equal(await form.getByRole('button', { name: 'Continue with ChatGPT' }).count(), 0)
    await preset.selectOption('openai')
    assert.equal(await form.getByRole('button', { name: 'Continue with ChatGPT' }).count(), 0)
    await preset.selectOption('custom')
    await form.getByLabel('实例名称').fill('Browser gateway')
    await form.getByLabel('API 地址').fill(`${remote.url}/v1`)
    await form.getByLabel('API Key', { exact: true }).fill('browser-private-key')
    await form.getByLabel('模型 ID').fill('browser-custom-model')
    await preset.selectOption('chatgpt')
    await form.getByRole('button', { name: 'Continue with ChatGPT', exact: true }).waitFor()
    assert.equal(await form.getByLabel('API Key', { exact: true }).count(), 0)
    assert.equal(await form.getByRole('button', { name: '保存连接', exact: true }).count(), 0)
    await page.screenshot({ path: join(screenshotDir, 'chatgpt-preset.png'), fullPage: true })
    await page.setViewportSize({ width: 320, height: 720 })
    assert.equal(
      await page.evaluate(() => window.document.documentElement.scrollWidth > window.innerWidth),
      false,
    )
    await page.screenshot({
      path: join(screenshotDir, 'chatgpt-preset-mobile.png'),
      fullPage: true,
    })
    await page.setViewportSize({ width: 1280, height: 900 })
    await preset.selectOption('custom')
    assert.equal(
      await form.getByLabel('API Key', { exact: true }).inputValue(),
      'browser-private-key',
    )
    assert.equal(await form.getByLabel('模型 ID').inputValue(), 'browser-custom-model')
    await form.getByText('高级设置', { exact: true }).click()
    await form.getByLabel('图片输入模型', { exact: true }).fill('browser-custom-model')
    await form.getByLabel('自定义请求头').fill('{"X-Gateway-Key":"browser-private-header"}')
    assert.equal(
      await form
        .getByRole('button', { name: '保存连接', exact: true })
        .evaluate((button) => button.getBoundingClientRect().bottom <= window.innerHeight),
      true,
      'Pinned connection form footer must remain visible after expanding advanced settings',
    )
    await page.screenshot({
      path: join(screenshotDir, 'model-connection-form.png'),
      fullPage: true,
    })
    const saveGate = Promise.withResolvers()
    await page.route('**/api/v1/model-providers', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await saveGate.promise
      const response = await route.fetch()
      await page.route(
        '**/api/v1/meta',
        (meta) =>
          meta.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ error: { code: 'unavailable', message: '状态刷新失败' } }),
          }),
        { times: 1 },
      )
      await route.fulfill({ response })
    })
    try {
      await form.getByRole('button', { name: '保存连接', exact: true }).click()
      await form.getByRole('button', { name: '保存中…', exact: true }).waitFor()
      assert.equal(await form.getByRole('button', { name: '取消', exact: true }).isDisabled(), true)
      await page.keyboard.press('Escape')
      assert.equal(await form.isVisible(), true)
    } finally {
      saveGate.resolve()
    }
    await form.waitFor({ state: 'hidden' })
    await page
      .getByText('连接已保存，但聊天状态刷新失败，请重新打开设置。', { exact: true })
      .waitFor()
    await page.unroute('**/api/v1/model-providers')
    assert.equal(
      (
        await page.evaluate(
          async () => (await (await fetch('/api/v1/model-providers')).json()).instances,
        )
      ).length,
      1,
    )
    await page.getByRole('button', { name: '选择 Browser gateway', exact: true }).click()
    assert.equal(await page.getByRole('region', { name: 'ChatGPT 连接' }).count(), 0)
    const models = page.getByRole('group', { name: '可用模型目录' })
    await models.getByRole('radio', { name: 'browser-custom-model', exact: true }).waitFor()
    await page
      .locator('#model-default-summary')
      .getByText('将用于新对话', { exact: true })
      .waitFor()
    await page.getByRole('tab', { name: '连接配置', exact: true }).click()
    const testGate = Promise.withResolvers()
    await page.route(
      '**/api/v1/model-providers/*/test',
      async (route) => {
        await testGate.promise
        await route.continue()
      },
      { times: 1 },
    )
    try {
      await page.getByRole('button', { name: '测试连接', exact: true }).click()
      assert.equal(
        await page.getByRole('button', { name: '测试中…', exact: true }).isDisabled(),
        true,
      )
    } finally {
      testGate.resolve()
    }
    await page.getByText('连接正常', { exact: true }).waitFor()
    assert.equal(remote.requests[0].body.messages.at(-1).content, 'Reply with OK.')
    assert.equal(
      await page.evaluate(async () => (await (await fetch('/api/v1/meta')).json()).configured),
      false,
      'Saving and probing do not select a model',
    )
    await page.getByRole('tab', { name: '可用模型', exact: true }).click()
    await page.getByRole('button', { name: '设为默认', exact: true }).click()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    assert.equal(
      await page.evaluate(async () => (await (await fetch('/api/v1/meta')).json()).supportsImages),
      true,
    )
    await composer.fill('Browser first message')
    const alternate = await page.evaluate(async (baseUrl) => {
      const state = await (
        await fetch('/api/v1/model-providers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Alternate gateway',
            vendor: 'custom',
            protocol: 'openai-chat',
            baseUrl,
            authentication: 'api-key',
            apiKey: 'alternate-private-key',
            models: [{ id: 'alternate-model' }],
          }),
        })
      ).json()
      return state.instances.at(-1)
    }, `${remote.url}/v1`)
    const picker = page.getByRole('button', { name: '选择聊天模型', exact: true })
    const pickerPanel = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    const rail = pickerPanel.getByRole('tablist', { name: '提供商列表', exact: true })
    await picker.click()
    const pickerSearch = pickerPanel.getByRole('combobox', { name: '搜索聊天模型或提供商' })
    const quickModels = pickerPanel.getByRole('listbox', { name: '聊天模型列表' })
    await quickModels
      .getByRole('option', { name: /browser-custom-model/, selected: true })
      .waitFor()
    assert.equal(
      await pickerPanel.getByText('选择其他模型将开启新对话，当前草稿会保留。').count(),
      0,
    )
    assert.equal(
      await pickerSearch.evaluate((input) => input.ownerDocument.activeElement === input),
      true,
    )
    await pickerSearch.fill('alternate-model 127.0.0.1')
    const primaryResult = quickModels.getByRole('option', { name: /browser-custom-model/ })
    const alternateResult = quickModels.getByRole('option', { name: /alternate-model/ })
    await alternateResult.waitFor()
    assert.equal(await quickModels.getByRole('option').count(), 1)
    assert.equal(await rail.count(), 0)
    await pickerSearch.fill('')
    await rail.getByRole('tab', { name: 'Alternate gateway', exact: true }).click()
    assert.equal(await quickModels.getByRole('option').count(), 1)
    await alternateResult.waitFor()
    assert.equal(
      (await page.evaluate(async () => (await fetch('/api/v1/conversations')).json())).length,
      0,
      'Browsing the picker must not create a conversation',
    )
    await page.keyboard.press('Escape')
    await pickerPanel.waitFor({ state: 'hidden' })
    assert.equal(
      await picker.evaluate((trigger) => trigger.ownerDocument.activeElement === trigger),
      true,
    )
    await picker.click()
    await pickerSearch.fill('unknown-picker-model')
    await pickerPanel.getByText('没有匹配的可用模型。', { exact: true }).waitFor()
    await pickerSearch.press('Enter')
    assert.equal(await composer.inputValue(), 'Browser first message')
    await pickerSearch.fill('model')
    await alternateResult.waitFor()
    assert.equal(
      await pickerSearch.getAttribute('aria-activedescendant'),
      await primaryResult.getAttribute('id'),
    )
    await pickerSearch.press('ArrowDown')
    assert.equal(
      await pickerSearch.getAttribute('aria-activedescendant'),
      await alternateResult.getAttribute('id'),
    )
    await pickerSearch.press('ArrowUp')
    assert.equal(
      await pickerSearch.getAttribute('aria-activedescendant'),
      await primaryResult.getAttribute('id'),
    )
    await pickerSearch.press('ArrowDown')
    await pickerSearch.fill('')
    await rail.getByRole('tab', { name: 'Browser gateway', exact: true }).click()
    assert.equal(await quickModels.getByRole('option').count(), 1)
    await pickerSearch.fill('model')
    assert.equal(
      await pickerSearch.getAttribute('aria-activedescendant'),
      await primaryResult.getAttribute('id'),
    )
    await pickerSearch.press('ArrowDown')
    await pickerSearch.press('Enter')
    await pickerPanel.waitFor({ state: 'hidden' })
    await page.getByTitle('Alternate gateway / alternate-model', { exact: true }).waitFor()
    assert.equal(await composer.inputValue(), 'Browser first message')
    assert.deepEqual(
      await page.evaluate(async () => (await fetch('/api/v1/conversations')).json()),
      [],
    )
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await page.getByTitle('Alternate gateway / alternate-model', { exact: true }).waitFor()
    assert.equal(await composer.inputValue(), 'Browser first message')
    const primary = (
      await page.evaluate(async () => (await fetch('/api/v1/model-providers')).json())
    ).instances[0]
    await picker.click()
    await rail.getByRole('tab', { name: 'Browser gateway', exact: true }).click()
    await primaryResult.click()
    await pickerPanel.waitFor({ state: 'hidden' })
    await page.getByTitle('Browser gateway / browser-custom-model', { exact: true }).waitFor()
    await picker.click()
    await quickModels
      .getByRole('option', { name: /browser-custom-model/, selected: true })
      .waitFor()
    await quickModels.getByRole('option', { name: /alternate-model/, selected: false }).waitFor()
    await page.keyboard.press('Escape')
    await pickerPanel.waitFor({ state: 'hidden' })

    // Seed an existing, empty conversation to exercise its saved selection and stale reads.
    const { id: originalId } = await page.evaluate(async (instanceId) => {
      const response = await fetch('/api/v1/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selection: { instanceId, modelId: 'alternate-model' } }),
      })
      return response.json()
    }, alternate.id)
    await page.reload()
    await page.getByTitle('Browser gateway / browser-custom-model', { exact: true }).waitFor()
    assert.equal(await composer.inputValue(), 'Browser first message')
    await page
      .getByRole('navigation', { name: '对话列表' })
      .getByRole('button', { name: '新对话', exact: true })
      .click()
    await page.getByTitle('Alternate gateway / alternate-model', { exact: true }).waitFor()
    await composer.fill('Browser first message')
    const beforeChoice = await page.evaluate(
      async (id) => (await fetch(`/api/v1/conversations/${id}`)).json(),
      originalId,
    )
    await picker.click()
    await rail.getByRole('tab', { name: 'Browser gateway', exact: true }).click()
    await page.route(
      '**/api/v1/conversations/*/model',
      (route) =>
        route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'unavailable', message: '切换暂不可用' } }),
        }),
      { times: 1 },
    )
    await primaryResult.click()
    await page.getByRole('alert').filter({ hasText: '切换暂不可用' }).waitFor()
    await pickerPanel.getByRole('alert').waitFor()
    assert.equal(await composer.inputValue(), 'Browser first message')
    await primaryResult.click()
    await pickerPanel.waitFor({ state: 'hidden' })
    await page.getByTitle('Browser gateway / browser-custom-model', { exact: true }).waitFor()
    const chosen = await page.evaluate(async () => (await fetch('/api/v1/conversations')).json())
    assert.equal(chosen.length, 1)
    assert.equal(
      chosen[0].id,
      originalId,
      'Choosing a model in an empty conversation keeps its identity',
    )
    assert.equal(chosen[0].selection.instanceId, primary.id)
    assert.equal(
      (await page.evaluate(async () => (await fetch('/api/v1/model-providers')).json()))
        .defaultSelection.instanceId,
      primary.id,
    )
    const settingsRefresh = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/v1/conversations/${originalId}` &&
        response.request().method() === 'GET',
    )
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await settingsRefresh
    await page.route(
      `**/api/v1/conversations/${originalId}`,
      (route) =>
        route.fulfill({ contentType: 'application/json', body: JSON.stringify(beforeChoice) }),
      { times: 1 },
    )
    const staleRead = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/v1/conversations/${originalId}` &&
        response.request().method() === 'GET',
    )
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await staleRead
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)),
        ),
    )
    await page.getByTitle('Browser gateway / browser-custom-model', { exact: true }).waitFor()
    await page.getByLabel('选择附件', { exact: true }).setInputFiles({
      name: 'fixture.png',
      mimeType: 'image/png',
      buffer: Buffer.from(samplePng, 'base64'),
    })
    const attachment = page.getByRole('list', { name: '待发送附件', exact: true })
    await attachment.getByText('fixture.png', { exact: true }).waitFor()
    const callsBeforeStaleSend = remote.requests.length
    await page.evaluate(
      async ({ id, instanceId }) =>
        fetch(`/api/v1/conversations/${id}/model`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ instanceId, modelId: 'alternate-model' }),
        }),
      { id: originalId, instanceId: alternate.id },
    )
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await page.getByRole('alert').filter({ hasText: '会话模型已改变' }).waitFor()
    await page.getByRole('heading', { name: '新对话', exact: true }).waitFor()
    assert.equal(remote.requests.length, callsBeforeStaleSend)
    assert.equal(await composer.inputValue(), 'Browser first message')
    await page.getByRole('alert').getByRole('button', { name: '重试', exact: true }).click()
    await page.getByTitle('Alternate gateway / alternate-model', { exact: true }).waitFor()
    assert.equal(await send.isDisabled(), true)
    await attachment.getByText('fixture.png', { exact: true }).waitFor()
    await picker.click()
    await pickerPanel.getByRole('button', { name: '仅看支持图片', exact: true }).click()
    assert.equal(await quickModels.getByRole('option', { name: /alternate-model/ }).count(), 0)
    await rail.getByRole('tab', { name: 'Browser gateway', exact: true }).click()
    await primaryResult.click()
    await pickerPanel.waitFor({ state: 'hidden' })
    await page.getByTitle('Browser gateway / browser-custom-model', { exact: true }).waitFor()
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await page.getByText('Provider reply', { exact: true }).waitFor()
    const firstTitle = page.getByRole('heading', { name: 'Browser first message', exact: true })
    await firstTitle.waitFor()
    await page
      .getByRole('navigation', { name: '对话列表' })
      .getByRole('button', { name: 'Browser first message', exact: true })
      .waitFor()
    await page
      .getByRole('list', { name: '附件', exact: true })
      .getByText('fixture.png', { exact: true })
      .waitFor()
    assert.deepEqual(remote.requests.at(-1).body.messages.at(-1).content.at(-1), {
      type: 'image_url',
      image_url: { url: `data:image/png;base64,${samplePng}` },
    })
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('tab', { name: '连接配置', exact: true }).click()
    const edit = page.locator('.connection-form')
    assert.equal(await edit.getByPlaceholder('已保存，留空保持不变').inputValue(), '')
    await edit.getByText('高级设置', { exact: true }).click()
    assert.equal(await edit.getByLabel('自定义请求头').inputValue(), '')
    await edit.getByLabel('实例名称').fill('Renamed gateway')
    await edit.getByRole('button', { name: '保存更改', exact: true }).click()
    await page.getByText('已保存', { exact: true }).waitFor()
    await page.reload()
    assert.equal(new URL(page.url()).hash, '#/settings')
    await page.getByRole('heading', { name: '模型', exact: true, level: 1 }).waitFor()
    await page.getByRole('button', { name: '选择 Renamed gateway', exact: true }).waitFor()
    assert.equal(
      await page
        .getByRole('button', { name: '选择 Renamed gateway', exact: true })
        .getAttribute('aria-pressed'),
      'true',
    )
    await page.getByRole('tab', { name: '连接配置', exact: true }).click()
    await page.getByRole('button', { name: '测试连接', exact: true }).click()
    await page.getByText('连接正常', { exact: true }).waitFor()
    assert.equal(remote.requests.at(-1).headers.authorization, 'Bearer browser-private-key')
    assert.equal(remote.requests.at(-1).headers['x-gateway-key'], 'browser-private-header')
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /browser-private/)
    await page.getByRole('tab', { name: '可用模型', exact: true }).click()
    await page.getByRole('button', { name: '刷新模型', exact: true }).click()
    await page.getByText('已获取 2 个模型', { exact: true }).waitFor()
    const discovered = models.getByRole('radio', { name: /discovered-model/ })
    await discovered.waitFor()
    assert.equal(await models.getByRole('radio').count(), 2)
    await page.getByRole('tab', { name: '连接配置', exact: true }).click()
    await edit.getByLabel('实例名称').fill('Renamed gateway v2')
    await edit.getByRole('button', { name: '保存更改', exact: true }).click()
    await page.getByText('已保存', { exact: true }).waitFor()
    await edit.getByLabel('实例名称').fill('Renamed gateway')
    await edit.getByRole('button', { name: '保存更改', exact: true }).click()
    await page.getByText('已保存', { exact: true }).waitFor()
    const saved = await page.evaluate(async () => (await fetch('/api/v1/model-providers')).json())
    assert.equal(saved.instances[0].models[1].contextWindow, 65536)
    assert.equal(saved.instances[0].models[1].maxOutputTokens, 8192)
    assert.equal(saved.instances[0].models[0].supportsImages, true)
    await page.getByRole('tab', { name: '可用模型', exact: true }).click()
    const modelSearch = page.getByRole('searchbox', { name: '搜索可用模型' })
    await modelSearch.fill('discovered')
    await discovered.waitFor()
    assert.equal(await models.getByRole('radio').count(), 1)
    await discovered.check()
    await page.getByRole('button', { name: '设为默认', exact: true }).click()
    await page.getByText('已设为新对话的默认模型', { exact: true }).waitFor()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await page.getByTitle('Renamed gateway / browser-custom-model', { exact: true }).waitFor()
    await composer.fill('Continue on the original binding')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await page.getByText('Provider reply', { exact: true }).nth(1).waitFor()
    await firstTitle.waitFor()
    await page.getByRole('button', { name: '停止生成', exact: true }).waitFor({ state: 'hidden' })
    assert.equal(remote.requests.at(-1).body.model, 'browser-custom-model')
    await picker.click()
    await rail.getByRole('tab', { name: 'Renamed gateway', exact: true }).click()
    await quickModels.getByRole('option', { name: /discovered-model/ }).click()
    await pickerPanel.waitFor({ state: 'hidden' })
    await page.getByTitle('Renamed gateway / discovered-model', { exact: true }).waitFor()
    await composer.fill('New conversation uses the chosen model')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await page.getByText('Provider reply', { exact: true }).waitFor()
    await page.getByRole('button', { name: '停止生成', exact: true }).waitFor({ state: 'hidden' })
    assert.equal(remote.requests.at(-1).body.model, 'discovered-model')
    await page.getByRole('button', { name: /，对话操作$/ }).click()
    await page.getByRole('menuitem', { name: '重命名', exact: true }).click()
    await page.getByLabel('对话标题').fill('可修复的绑定')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await page.getByRole('heading', { name: '可修复的绑定', exact: true }).waitFor()
    await composer.fill('Keep this draft while choosing another supplier')
    await picker.click()
    await quickModels.getByRole('option', { name: /discovered-model/, selected: true }).waitFor()
    await pickerPanel
      .getByText('选择其他模型将开启新对话，当前草稿会保留。', { exact: true })
      .waitFor()
    await page.screenshot({
      path: join(screenshotDir, 'composer-model-picker.png'),
      fullPage: true,
    })
    await pickerSearch.fill('alternate-model')
    await alternateResult.click()
    await pickerPanel.waitFor({ state: 'hidden' })
    await page.getByTitle('Alternate gateway / alternate-model', { exact: true }).waitFor()
    assert.equal(await composer.inputValue(), 'Keep this draft while choosing another supplier')
    const beforeSend = await page.evaluate(async () =>
      (await fetch('/api/v1/conversations')).json(),
    )
    assert.equal(beforeSend.length, 2)
    remote.hold = true
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await page.getByText('Provider reply', { exact: true }).waitFor()
    assert.equal(await picker.getAttribute('aria-disabled'), 'true')
    await picker.click({ force: true })
    assert.equal(await pickerPanel.count(), 0)
    assert.ok(remote.gate)
    remote.gate.resolve()
    remote.hold = false
    await page.getByRole('button', { name: '停止生成', exact: true }).waitFor({ state: 'hidden' })
    assert.equal(remote.requests.at(-1).headers.authorization, 'Bearer alternate-private-key')
    assert.equal(remote.requests.at(-1).body.model, 'alternate-model')
    assert.doesNotMatch(
      JSON.stringify(remote.requests.at(-1).body.messages),
      /Browser first message|original binding/,
    )
    const preserved = await page.evaluate(
      async (id) => (await fetch(`/api/v1/conversations/${id}`)).json(),
      originalId,
    )
    assert.equal(preserved.conversation.binding.instanceId, primary.id)
    assert.equal(preserved.messages.length, 4)
    assert.deepEqual(
      (await page.evaluate(async () => (await fetch('/api/v1/model-providers')).json()))
        .defaultSelection,
      { instanceId: primary.id, modelId: 'discovered-model' },
    )
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: '选择 Renamed gateway', exact: true }).click()
    await page.getByRole('tab', { name: '连接配置', exact: true }).click()
    await edit.getByLabel('API 地址').waitFor()
    assert.equal(await models.isVisible(), false)
    await page.getByRole('tab', { name: '可用模型', exact: true }).click()
    await page.screenshot({ path: join(screenshotDir, 'model-connections.png'), fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('tab', { name: '连接配置', exact: true }).click()
    await edit.waitFor()
    assert.equal(
      await page.evaluate(() => window.document.documentElement.scrollWidth > window.innerWidth),
      false,
    )
    await page.screenshot({
      path: join(screenshotDir, 'model-connection-mobile.png'),
      fullPage: true,
    })
    await page.getByRole('tab', { name: '可用模型', exact: true }).click()
    await page.screenshot({
      path: join(screenshotDir, 'model-settings-mobile.png'),
      fullPage: true,
    })
    await page.setViewportSize({ width: 320, height: 720 })
    assert.equal(
      await page.evaluate(() => window.document.documentElement.scrollWidth > window.innerWidth),
      false,
    )
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: '返回提供商列表', exact: true }).click()
    const instanceList = page.getByRole('navigation', { name: '供应商实例' })
    await instanceList.waitFor()
    await instanceList.getByRole('button', { name: '选择 Renamed gateway', exact: true }).click()
    await models.waitFor()
    const openSidebar = page.getByRole('button', { name: '展开侧栏', exact: true })
    async function returnToChatFromDrawer() {
      await openSidebar.click()
      await page.getByRole('link', { name: '返回对话', exact: true }).click()
    }
    await returnToChatFromDrawer()
    await picker.click()
    await quickModels.waitFor()
    const panelBounds = await pickerPanel.boundingBox()
    assert.ok(panelBounds.x >= 0 && panelBounds.x + panelBounds.width <= 390)
    assert.ok(panelBounds.y >= 0 && panelBounds.y + panelBounds.height <= 844)
    await page.screenshot({
      path: join(screenshotDir, 'composer-model-picker-mobile.png'),
      fullPage: true,
    })
    await composer.click()
    await pickerPanel.waitFor({ state: 'hidden' })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('html.dark').waitFor()
    await picker.click()
    await quickModels.waitFor()
    await page.screenshot({
      path: join(screenshotDir, 'composer-model-picker-dark.png'),
      fullPage: true,
    })
    await page.keyboard.press('Escape')
    await pickerPanel.waitFor({ state: 'hidden' })

    const boundConversation = page.getByRole('button', { name: '可修复的绑定', exact: true })
    await openSidebar.click()
    await boundConversation.click()
    await page.getByRole('heading', { name: '可修复的绑定', exact: true }).waitFor()
    const oldReply = page
      .getByRole('article', { name: '助手回复' })
      .getByText('Provider reply', { exact: true })
    await oldReply.waitFor()
    assert.equal(await composer.inputValue(), 'Keep this draft while choosing another supplier')
    const draft = 'Send this original draft after restoring the bound model'
    await composer.fill(draft)
    const boundProvider = { ...primary, name: 'Renamed gateway' }
    const newDefault = { instanceId: alternate.id, modelId: 'alternate-model' }
    const setup = await page.evaluate(
      async ({ boundProvider, alternate, newDefault }) => {
        async function write(path, method, body) {
          const response = await fetch('/api/v1' + path, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
          return response.status
        }
        function edit(provider, models) {
          return write(`/model-providers/${provider.id}`, 'PATCH', {
            name: boundProvider.name,
            vendor: provider.vendor,
            protocol: provider.protocol,
            baseUrl: provider.baseUrl,
            authentication: provider.authentication,
            models,
          })
        }
        return [
          await edit(alternate, alternate.models),
          await write('/model', 'PUT', newDefault),
          await edit(boundProvider, [{ id: 'browser-custom-model' }]),
        ]
      },
      { boundProvider, alternate, newDefault },
    )
    assert.deepEqual(setup, [200, 200, 200])

    const beforeRepair = remote.calls
    await send.click()
    const availability = page.getByText('Renamed gateway · discovered-model 暂不可用', {
      exact: true,
    })
    await availability.waitFor()
    assert.equal(await send.isDisabled(), true)
    assert.equal(
      await page.evaluate(() => window.document.documentElement.scrollWidth > window.innerWidth),
      false,
    )
    await composer.press('Enter')
    assert.equal(await composer.inputValue(), draft)
    assert.equal(
      remote.calls,
      beforeRepair,
      'Reading the model status and rejecting the stale send are local operations',
    )
    await openSidebar.click()
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: '返回提供商列表', exact: true }).click()
    const activeInstance = instanceList.locator('[aria-pressed="true"]')
    await activeInstance.and(instanceList.locator(`[data-instance-id="${primary.id}"]`)).waitFor()
    await instanceList.locator(`[data-instance-id="${alternate.id}"]`).click()
    const detail = page.getByRole('region', { name: '供应商详情' })
    await detail.and(page.locator(`[data-instance-id="${alternate.id}"]`)).waitFor()
    await returnToChatFromDrawer()
    await page.getByRole('link', { name: '检查连接', exact: true }).click()
    await detail.waitFor()
    assert.equal(await detail.getAttribute('data-instance-id'), primary.id)
    assert.equal(await instanceList.isVisible(), false)
    assert.equal(await models.getByRole('radio', { checked: true }).count(), 0)
    await page.getByText('会话绑定模型 discovered-model', { exact: true }).waitFor()
    assert.equal(remote.calls, beforeRepair)
    await page.getByRole('button', { name: '刷新模型', exact: true }).click()
    await page.getByText('已获取 2 个模型', { exact: true }).waitFor()
    assert.equal(await discovered.isChecked(), true)
    await returnToChatFromDrawer()
    await availability.waitFor({ state: 'hidden' })
    await page.getByRole('heading', { name: '可修复的绑定', exact: true }).waitFor()
    assert.equal(await composer.inputValue(), draft)
    await send.click()
    await page
      .getByRole('article', { name: '助手回复' })
      .nth(1)
      .getByText('Provider reply', { exact: true })
      .waitFor()
    assert.equal(remote.requests.at(-1).headers.authorization, 'Bearer browser-private-key')
    assert.equal(remote.requests.at(-1).body.model, 'discovered-model')
    assert.deepEqual(
      (await page.evaluate(async () => await (await fetch('/api/v1/model-providers')).json()))
        .defaultSelection,
      newDefault,
    )
    await send.waitFor()
    await composer.fill('另开对话时保留这段草稿')
    assert.equal(
      await page.evaluate(
        async (id) => (await fetch(`/api/v1/model-providers/${id}`, { method: 'DELETE' })).status,
        primary.id,
      ),
      200,
    )
    await openSidebar.click()
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await returnToChatFromDrawer()
    await page.getByText('模型 discovered-model 的连接实例已移除', { exact: true }).waitFor()
    const startOver = page.getByRole('button', { name: '另开对话', exact: true })
    assert.equal(await send.isDisabled(), true)
    await startOver.click()
    await page.getByRole('heading', { name: '从哪里开始？', exact: true }).waitFor()
    await page.waitForFunction(
      () => window.document.querySelector('#message')?.value === '另开对话时保留这段草稿',
    )
    assert.equal(
      (await page.evaluate(async () => (await fetch('/api/v1/conversations')).json())).length,
      3,
    )
    await openSidebar.click()
    await boundConversation.click()
    await startOver.waitFor()
    assert.equal(await composer.inputValue(), '另开对话时保留这段草稿')
    assert.equal(await page.getByRole('article', { name: '助手回复' }).count(), 2)
    await page.reload()
    await startOver.waitFor()
    await picker.click()
    await quickModels.getByRole('option', { name: /alternate-model/ }).waitFor()
    assert.equal(
      await quickModels.getByRole('option').count(),
      1,
      'History restores only available models',
    )
    assert.deepEqual(errors, [])
  },
)
