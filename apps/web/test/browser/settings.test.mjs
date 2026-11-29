import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { cacheDir, createBrowserHarness, scrollHalfway } from '../helpers/browser.mjs'

const { fixture } = createBrowserHarness()

test(
  'Web settings has its own route, preserves drafts across history navigation and restores after reload',
  { timeout: 20_000 },
  async (t) => {
    const { page, input } = await fixture(t)
    await input.fill('保留在聊天中的草稿')
    const timeOrigin = await page.evaluate(() => performance.timeOrigin)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('heading', { name: '模型', exact: true, level: 1 }).waitFor()
    assert.equal(new URL(page.url()).hash, '#/settings')
    assert.equal(await input.count(), 0)
    await page.goBack()
    assert.equal(await input.inputValue(), '保留在聊天中的草稿')
    assert.equal(await page.evaluate(() => performance.timeOrigin), timeOrigin)
    await page.goForward()
    await page.getByRole('heading', { name: '模型', exact: true, level: 1 }).waitFor()
    await page.reload()
    await page.getByRole('heading', { name: '模型', exact: true, level: 1 }).waitFor()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await page.waitForFunction(
      () => window.document.querySelector('#message').value === '保留在聊天中的草稿',
    )
    await page.getByRole('button', { name: '新建对话', exact: true }).click()
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
    assert.equal(new URL(page.url()).hash, '#/')
  },
)

test('Web settings search reveals controls on desktop and in the drawer', async (t) => {
  const { page } = await settingsFixture(t)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await page.getByRole('heading', { name: 'Gateway A', exact: true }).waitFor()
  assert.notEqual(
    await page
      .getByRole('navigation', { name: '设置分类', exact: true })
      .getByRole('link', { name: '模型', exact: true })
      .evaluate((el) => window.getComputedStyle(el, '::before').content),
    'none',
  )
  const trigger = page.getByRole('button', { name: '搜索设置', exact: true })
  const palette = page.getByRole('dialog', { name: '设置搜索', exact: true })
  const search = palette.getByRole('combobox', { name: '搜索设置项', exact: true })
  const focus = page.locator(':focus')
  await trigger.click()
  await search.and(focus).waitFor()
  const paletteBox = await palette.boundingBox()
  const paletteSize = await palette.evaluate((el) => ({
    width: el.offsetWidth,
    height: el.offsetHeight,
  }))
  assert.equal(paletteSize.width, 640)
  assert.ok(paletteSize.height >= 360)
  assert.ok(
    Math.abs(paletteBox.x + paletteBox.width / 2 - 640) <= 2,
    'Settings command palette must be horizontally centered in the viewport',
  )
  const first = await search.getAttribute('aria-activedescendant')
  await search.press('ArrowDown')
  assert.notEqual(await search.getAttribute('aria-activedescendant'), first)
  assert.equal(await page.getByRole('option', { name: /主题预设|对话字号|消息密度/ }).count(), 0)
  await search.fill('深色')
  const filteredHeight = await palette.evaluate((el) => el.offsetHeight)
  assert.ok(filteredHeight >= 360)
  const output = cacheDir
  await mkdir(output, { recursive: true })
  await page.screenshot({ path: join(output, 'athena-web-settings-search.png') })
  await search.press('Enter')
  await palette.waitFor({ state: 'hidden' })
  await page.getByRole('group', { name: '显示模式', exact: true }).and(focus).waitFor()
  await page.waitForURL(/#\/settings\/appearance$/)

  // Ctrl+K opens the centered settings command palette directly without opening sidebar triggers.
  await page.keyboard.press('Control+k')
  await search.and(focus).waitFor()
  await search.press('Escape')
  await palette.waitFor({ state: 'hidden' })

  await page.setViewportSize({ width: 390, height: 560 })
  const openSidebar = page.getByRole('button', { name: '展开侧栏', exact: true })
  await openSidebar.click()
  await trigger.click()
  await search.fill('自定义 请求头')
  await page.getByRole('option', { name: /自定义请求头/ }).waitFor()
  await search.press('Enter')
  const detail = page.getByRole('region', { name: '供应商详情', exact: true })
  await page.getByRole('dialog', { name: '设置导航', exact: true }).waitFor({ state: 'hidden' })
  const headers = detail.getByRole('textbox', { name: '自定义请求头', exact: true })
  await headers.and(focus).waitFor()
  await page.waitForURL(/#\/settings$/)

  await openSidebar.click()
  await trigger.click()
  await search.fill('API 地址')
  await search.press('Enter')
  await detail.getByRole('textbox', { name: 'API 地址', exact: true }).and(focus).waitFor()

  await openSidebar.click()
  await trigger.click()
  await search.fill('接口协议')
  await search.press('Enter')
  await detail.getByRole('combobox', { name: '接口协议', exact: true }).waitFor()
})

test(
  'Web restores provider browsing and settings scroll positions across navigation',
  { timeout: 30_000 },
  async (t) => {
    const { page } = await settingsFixture(t)
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.getByRole('link', { name: '设置', exact: true }).click()
    const providerA = page.getByRole('button', { name: '选择 Gateway A', exact: true })
    const providerB = page.getByRole('button', { name: '选择 Gateway B', exact: true })
    const providerSearch = page.getByRole('searchbox', { name: '搜索供应商', exact: true })
    const modelSearch = page.getByRole('searchbox', { name: '搜索可用模型', exact: true })
    const rows = page.locator('.model-catalog-scroll')
    const directory = page.locator('.provider-list')
    const connection = page.getByRole('tab', { name: '连接配置', exact: true })
    const models = page.getByRole('tab', { name: '可用模型', exact: true })
    const form = page.locator('.connection-form')
    const advanced = form.locator('details')

    await providerA.click()
    await providerSearch.fill('Gateway')
    await modelSearch.fill('Alpha')
    const modelTop = await scrollHalfway(rows)
    await page.setViewportSize({ width: 1280, height: 3000 })
    await page.waitForFunction(
      () => globalThis.document.querySelector('.model-catalog-scroll')?.scrollTop === 0,
    )
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.waitForFunction(
      (top) => globalThis.document.querySelector('.model-catalog-scroll')?.scrollTop === top,
      modelTop,
    )
    await providerB.click()
    await modelSearch.fill('Beta 2')
    await providerA.click()
    assert.equal(await modelSearch.inputValue(), 'Alpha')
    assert.equal(await rows.evaluate((element) => element.scrollTop), modelTop)

    await connection.click()
    await form.getByText('高级设置', { exact: true }).click()
    await form.getByRole('textbox', { name: '图片输入模型', exact: true }).waitFor()
    const directoryTop = await scrollHalfway(directory)
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('heading', { name: 'Gateway A', exact: true }).waitFor()
    assert.equal(await connection.getAttribute('aria-selected'), 'true')
    assert.equal(await providerSearch.inputValue(), 'Gateway')
    assert.equal(await directory.evaluate((element) => element.scrollTop), directoryTop)
    assert.equal(await advanced.evaluate((element) => element.open), true)
    await models.click()
    assert.equal(await modelSearch.inputValue(), 'Alpha')

    // Container queries respond to available settings content width when the sidebar is resized.
    await page.setViewportSize({ width: 1020, height: 720 })
    const providerBack = page.getByRole('button', { name: '返回提供商列表', exact: true })
    assert.equal(await providerBack.isVisible(), false)
    const widthHandle = page.getByRole('separator', { name: '侧栏宽度', exact: true })
    await widthHandle.focus()
    await widthHandle.press('End')
    await providerBack.waitFor()
    assert.equal(await directory.isVisible(), false)
    await widthHandle.press('Enter')
    await providerBack.waitFor({ state: 'hidden' })
    assert.equal(await directory.isVisible(), true)

    await page.setViewportSize({ width: 390, height: 460 })
    const openSidebar = page.getByRole('button', { name: '展开侧栏', exact: true })
    const drawer = page.getByRole('dialog', { name: '设置导航', exact: true })
    async function openSection(name) {
      await openSidebar.click()
      await drawer.getByRole('link', { name, exact: true }).click()
    }
    await providerBack.waitFor()
    const settingsTop = await scrollHalfway(rows)
    await openSection('外观')
    await page.getByRole('group', { name: '显示模式', exact: true }).waitFor()
    await openSection('模型')
    await providerBack.waitFor()
    assert.ok(await modelSearch.isVisible())
    assert.equal(await rows.evaluate((element) => element.scrollTop), settingsTop)
  },
)

async function settingsFixture(t) {
  const provider = (id, name, prefix, count) => ({
    id,
    kind: 'endpoint',
    revision: 1,
    vendor: 'custom',
    name,
    protocol: 'openai-chat',
    baseUrl: `https://${id}.example/v1`,
    authentication: 'none',
    compatibility: {},
    models: Array.from({ length: count }, (_, index) => ({
      id: `${prefix.toLowerCase()}-${index + 1}`,
      name: `${prefix} ${index + 1}`,
      contextWindow: 32768,
      maxOutputTokens: 4096,
    })),
    hasCredential: false,
    hasHeaders: false,
  })
  const a = provider('gateway-a', 'Gateway A', 'Alpha', 30)
  const b = provider('gateway-b', 'Gateway B', 'Beta', 30)
  const instances = [
    a,
    b,
    ...Array.from({ length: 20 }, (_, i) => provider(`gateway-${i}`, `Gateway ${i}`, 'Model', 1)),
  ]
  let selection = { instanceId: a.id, modelId: a.models[0].id }
  return fixture(t, (api) => {
    const handle = api.handle.bind(api)
    api.handle = (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      const json = (body) => route.fulfill({ json: body })
      if (path === '/api/v1/meta')
        return json({
          apiVersion: 1,
          engine: 'pi',
          model: { provider: 'Gateway', id: selection.modelId },
          configured: true,
          selection,
          target: selection,
          capabilities: { tools: false },
        })
      if (path === '/api/v1/model') selection = request.postDataJSON()
      if (path === '/api/v1/model-providers' || path === '/api/v1/model')
        return json({ defaultSelection: selection, chatgpt: { enabled: true }, instances })
      return handle(route)
    }
  })
}

test(
  'Web confirms unsaved settings before changing provider, closing a form or navigating history',
  { timeout: 30_000 },
  async (t) => {
    const { page } = await settingsFixture(t)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    const confirm = page.getByRole('dialog', { name: '放弃未保存的更改？', exact: true })
    const keep = confirm.getByRole('button', { name: '取消', exact: true })
    const discard = confirm.getByRole('button', { name: '放弃更改', exact: true })
    const providerB = page.getByRole('button', { name: '选择 Gateway B', exact: true })
    const alpha = page.getByRole('radio', { name: 'Alpha 2', exact: true })
    await alpha.check()
    await page.getByRole('button', { name: '搜索设置', exact: true }).click()
    const settingSearch = page.getByRole('combobox', { name: '搜索设置项', exact: true })
    await settingSearch.fill('显示模式')
    await settingSearch.press('Enter')
    await keep.click()
    await page.waitForURL(/#\/settings$/)
    assert.equal(await alpha.isChecked(), true)
    await providerB.click()
    await keep.click()
    assert.equal(await alpha.isChecked(), true)
    await providerB.click()
    await discard.click()

    const connectionTab = page.getByRole('tab', { name: '连接配置', exact: true })
    const modelsTab = page.getByRole('tab', { name: '可用模型', exact: true })
    const form = page.locator('.connection-form')
    const name = form.getByRole('textbox', { name: '实例名称', exact: true })
    const canUnload = () =>
      page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
    await connectionTab.click()
    await name.fill('待保存名称')
    assert.equal(await canUnload(), false)
    await modelsTab.click()
    await keep.click()
    assert.equal(await name.inputValue(), '待保存名称')
    await page.goBack()
    await keep.click()
    await page.waitForURL(/#\/settings$/)
    assert.equal(await name.inputValue(), '待保存名称')
    await page.goBack()
    await discard.click()
    await page.getByRole('heading', { name: '从哪里开始？', exact: true }).waitFor()
    await page.goForward()
    await connectionTab.click()
    assert.equal(await name.inputValue(), 'Gateway B')
    await name.fill('临时名称')
    await name.fill('Gateway B')
    assert.equal(await canUnload(), true)
    await modelsTab.click()

    const beta = page.getByRole('radio', { name: 'Beta 2', exact: true })
    const accounts = page.getByRole('link', { name: '账户', exact: true })
    await accounts.click()
    await page.goBack()
    await beta.check()
    await page.goForward()
    await keep.click()
    await page.waitForURL(/#\/settings$/)
    assert.equal(await beta.isChecked(), true)
    await accounts.click()
    await keep.click()
    assert.equal(await beta.isChecked(), true)
    await accounts.click()
    await discard.click()
    await page.getByRole('heading', { name: '账户', exact: true }).waitFor()
    await page.goBack()
    await beta.waitFor()
    assert.equal(await beta.isChecked(), false)
    await beta.check()
    await page.getByRole('button', { name: '设为默认', exact: true }).click()
    await page.getByText('已设为新对话的默认模型', { exact: true }).waitFor()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await page.getByRole('heading', { name: '从哪里开始？', exact: true }).waitFor()
    assert.equal(await confirm.count(), 0)
  },
)

test(
  'Web validates and persists thinking capability models and openai-chat thinking format in advanced settings',
  { timeout: 30_000 },
  async (t) => {
    const { page } = await settingsFixture(t)
    let savedPatch
    await page.route('**/api/v1/model-providers/gateway-a', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback()
      savedPatch = route.request().postDataJSON()
      const state = {
        defaultSelection: { instanceId: 'gateway-a', modelId: 'alpha-1' },
        chatgpt: { enabled: true },
        instances: [
          {
            id: 'gateway-a',
            kind: 'endpoint',
            revision: 2,
            vendor: savedPatch.vendor,
            name: savedPatch.name,
            protocol: savedPatch.protocol,
            baseUrl: savedPatch.baseUrl,
            authentication: savedPatch.authentication,
            compatibility: savedPatch.compatibility,
            models: savedPatch.models.map((model) => ({
              name: model.name ?? model.id,
              contextWindow: model.contextWindow ?? 32768,
              maxOutputTokens: model.maxOutputTokens ?? 4096,
              ...model,
            })),
            hasCredential: false,
            hasHeaders: false,
          },
        ],
      }
      return route.fulfill({ json: state })
    })
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('heading', { name: 'Gateway A', exact: true }).waitFor()
    await page.getByRole('button', { name: '搜索设置', exact: true }).click()
    const settingSearch = page.getByRole('combobox', { name: '搜索设置项', exact: true })
    await settingSearch.fill('思考能力模型')
    await page.getByRole('option', { name: /思考能力模型/ }).waitFor()
    await settingSearch.press('Enter')

    const form = page.locator('.connection-form')
    const thinkingField = form.getByRole('textbox', { name: '思考能力模型', exact: true })
    await thinkingField.waitFor()
    await thinkingField.fill('not-in-list')
    await form.getByRole('button', { name: '保存更改', exact: true }).click()
    await form
      .getByRole('alert')
      .filter({ hasText: '支持思考的模型 ID 必须出现在模型列表中。' })
      .waitFor()

    await thinkingField.fill('alpha-1')
    await form.getByRole('combobox', { name: '思考参数格式', exact: true }).selectOption('deepseek')
    await form.getByRole('checkbox', { name: '不发送 reasoning_effort 字段', exact: true }).check()
    await form.getByRole('button', { name: '保存更改', exact: true }).click()
    await page.getByText('已保存', { exact: true }).waitFor()

    assert.deepEqual(savedPatch.models[0].thinkingLevels, [
      'off',
      'minimal',
      'low',
      'medium',
      'high',
    ])
    assert.equal(savedPatch.models[1].thinkingLevels, undefined)
    assert.deepEqual(savedPatch.compatibility, {
      thinkingFormat: 'deepseek',
      supportsReasoningEffort: false,
    })
  },
)
