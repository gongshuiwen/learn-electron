import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { ModelRef } from '@/api'
import {
  makeEndpoint,
  makeMeta,
  makeModel,
  makeProvidersState,
  renderApp,
  scrollHalfway,
} from './harness'

async function openSettingsApp() {
  const makeCatalog = (id: string, name: string, prefix: string, count: number) =>
    makeEndpoint(id, {
      name,
      models: Array.from({ length: count }, (_, index) =>
        makeModel(`${prefix.toLowerCase()}-${index + 1}`, { name: `${prefix} ${index + 1}` }),
      ),
    })
  const a = makeCatalog('gateway-a', 'Gateway A', 'Alpha', 30)
  const b = makeCatalog('gateway-b', 'Gateway B', 'Beta', 30)
  const instances = [
    a,
    b,
    ...Array.from({ length: 20 }, (_, i) =>
      makeCatalog(`gateway-${i}`, `Gateway ${i}`, 'Model', 1),
    ),
  ]
  let selection: ModelRef = { instanceId: a.id, modelId: a.models[0]!.id }

  await renderApp({
    viewport: { width: 1280, height: 720 },
    selection,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({
            model: { provider: 'Gateway', id: selection.modelId },
            selection,
            target: selection,
          }),
        ),
      ),
      http.get('/api/v1/model-providers', () =>
        HttpResponse.json(makeProvidersState({ defaultSelection: selection, instances })),
      ),
      http.put('/api/v1/model', async ({ request }) => {
        selection = (await request.json()) as ModelRef
        return HttpResponse.json(makeProvidersState({ defaultSelection: selection, instances }))
      }),
    ],
  })
}

test('settings has its own route and preserves drafts across history navigation', async () => {
  await renderApp()
  const input = page.getByRole('textbox', { name: '发送消息', exact: true })
  await input.fill('保留在聊天中的草稿')
  const timeOrigin = performance.timeOrigin

  await page.getByRole('link', { name: '设置', exact: true }).click()
  await expect
    .element(page.getByRole('heading', { name: '模型', exact: true, level: 1 }))
    .toBeVisible()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(input).not.toBeInTheDocument()

  window.history.back()
  await expect.element(input).toHaveValue('保留在聊天中的草稿')
  expect(performance.timeOrigin).toBe(timeOrigin)

  window.history.forward()
  await expect
    .element(page.getByRole('heading', { name: '模型', exact: true, level: 1 }))
    .toBeVisible()

  await page.getByRole('link', { name: '返回对话', exact: true }).click()
  await expect.element(input).toHaveValue('保留在聊天中的草稿')
  await page.getByRole('button', { name: '新建对话', exact: true }).click()
  await expect.element(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
  expect(window.location.hash).toBe('#/')
})

test('settings search reveals controls on desktop, jumps to thinking models and works in the drawer', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await expect.element(page.getByRole('heading', { name: 'Gateway A', exact: true })).toBeVisible()
  expect(
    window.getComputedStyle(
      page
        .getByRole('navigation', { name: '设置分类', exact: true })
        .getByRole('link', { name: '模型', exact: true })
        .element(),
      '::before',
    ).content,
  ).not.toBe('none')

  const trigger = page.getByRole('button', { name: '搜索设置', exact: true })
  const palette = page.getByRole('dialog', { name: '设置搜索', exact: true })
  const search = palette.getByRole('combobox', { name: '搜索设置项', exact: true })
  await trigger.click()
  await expect.element(search).toHaveFocus()
  const paletteEl = palette.element() as HTMLElement
  const paletteBox = paletteEl.getBoundingClientRect()
  expect(paletteEl.offsetWidth).toBe(640)
  expect(paletteEl.offsetHeight).toBeGreaterThanOrEqual(360)
  expect(Math.abs(paletteBox.x + paletteBox.width / 2 - 640)).toBeLessThanOrEqual(2)

  const first = search.element().getAttribute('aria-activedescendant')
  await userEvent.keyboard('{ArrowDown}')
  expect(search.element().getAttribute('aria-activedescendant')).not.toBe(first)
  expect(page.getByRole('option', { name: /主题预设|对话字号|消息密度/ }).elements()).toHaveLength(
    0,
  )

  await search.fill('深色')
  expect(paletteEl.offsetHeight).toBeGreaterThanOrEqual(360)
  await userEvent.keyboard('{Enter}')
  await expect.element(palette).not.toBeInTheDocument()
  await expect.element(page.getByRole('group', { name: '显示模式', exact: true })).toHaveFocus()
  expect(window.location.hash).toBe('#/settings/appearance')

  // Ctrl+K opens the centered settings command palette directly.
  await userEvent.keyboard('{Control>}k{/Control}')
  await expect.element(search).toHaveFocus()
  await search.fill('思考能力模型')
  await expect.element(page.getByRole('option', { name: /思考能力模型/ })).toBeVisible()
  await userEvent.keyboard('{Enter}')
  await expect
    .element(page.getByRole('textbox', { name: '思考能力模型', exact: true }))
    .toHaveFocus()

  await userEvent.keyboard('{Control>}k{/Control}')
  await expect.element(search).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  await expect.element(palette).not.toBeInTheDocument()

  await page.viewport(390, 560)
  const openSidebar = page.getByRole('button', { name: '展开侧栏', exact: true })
  const detail = page.getByRole('region', { name: '供应商详情', exact: true })
  await openSidebar.click()
  await trigger.click()
  await search.fill('自定义 请求头')
  await expect.element(palette.getByRole('option', { name: /自定义请求头/ })).toBeVisible()
  await userEvent.keyboard('{Enter}')
  await expect
    .element(page.getByRole('dialog', { name: '设置导航', exact: true }))
    .not.toBeInTheDocument()
  await expect
    .element(detail.getByRole('textbox', { name: '自定义请求头', exact: true }))
    .toHaveFocus()
  expect(window.location.hash).toBe('#/settings')

  await openSidebar.click()
  await trigger.click()
  await search.fill('API 地址')
  await userEvent.keyboard('{Enter}')
  await expect.element(detail.getByRole('textbox', { name: 'API 地址', exact: true })).toHaveFocus()

  await openSidebar.click()
  await trigger.click()
  await search.fill('接口协议')
  await userEvent.keyboard('{Enter}')
  await expect
    .element(detail.getByRole('combobox', { name: '接口协议', exact: true }))
    .toBeVisible()
})

test('restores provider browsing and settings scroll positions across navigation', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const providerA = page.getByRole('button', { name: '选择 Gateway A', exact: true })
  const providerB = page.getByRole('button', { name: '选择 Gateway B', exact: true })
  const providerSearch = page.getByRole('searchbox', { name: '搜索供应商', exact: true })
  const modelSearch = page.getByRole('searchbox', { name: '搜索可用模型', exact: true })
  const connection = page.getByRole('tab', { name: '连接配置', exact: true })
  const models = page.getByRole('tab', { name: '可用模型', exact: true })

  await providerA.click()
  await providerSearch.fill('Gateway')
  await modelSearch.fill('Alpha')
  const rowsEl = () => document.querySelector<HTMLElement>('.model-catalog-scroll')!
  const directoryEl = () => document.querySelector<HTMLElement>('.provider-list')!
  const modelTop = await scrollHalfway(rowsEl())

  await page.viewport(1280, 3000)
  await expect.poll(() => rowsEl().scrollTop).toBe(0)
  await page.viewport(1280, 720)
  await expect.poll(() => rowsEl().scrollTop).toBe(modelTop)

  await providerB.click()
  await modelSearch.fill('Beta 2')
  await providerA.click()
  await expect.element(modelSearch).toHaveValue('Alpha')
  await expect.poll(() => rowsEl().scrollTop).toBe(modelTop)

  await connection.click()
  await page.getByText('高级设置', { exact: true }).click()
  await expect
    .element(page.getByRole('textbox', { name: '图片输入模型', exact: true }))
    .toBeVisible()
  const directoryTop = await scrollHalfway(directoryEl())

  await page.getByRole('link', { name: '返回对话', exact: true }).click()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await expect.element(page.getByRole('heading', { name: 'Gateway A', exact: true })).toBeVisible()
  await expect.element(connection).toHaveAttribute('aria-selected', 'true')
  await expect.element(providerSearch).toHaveValue('Gateway')
  await expect.poll(() => directoryEl().scrollTop).toBe(directoryTop)
  expect(document.querySelector<HTMLDetailsElement>('.connection-form details')?.open).toBe(true)
  await models.click()
  await expect.element(modelSearch).toHaveValue('Alpha')

  // Container queries respond to available settings content width when the sidebar is resized.
  await page.viewport(1020, 720)
  const providerBack = page.getByRole('button', { name: '返回提供商列表', exact: true })
  const directoryNav = page.getByRole('navigation', { name: '供应商实例', exact: true })
  await expect.element(providerBack).not.toBeInTheDocument()
  const widthHandle = page.getByRole('separator', { name: '侧栏宽度', exact: true })
  ;(widthHandle.element() as HTMLElement).focus()
  await userEvent.keyboard('{End}')
  await expect.element(providerBack).toBeVisible()
  await expect.element(directoryNav).not.toBeInTheDocument()
  await userEvent.keyboard('{Enter}')
  await expect.element(providerBack).not.toBeInTheDocument()
  await expect.element(directoryNav).toBeVisible()

  await page.viewport(390, 460)
  const openSidebar = page.getByRole('button', { name: '展开侧栏', exact: true })
  const drawer = page.getByRole('dialog', { name: '设置导航', exact: true })
  async function openSection(name: string) {
    await openSidebar.click()
    await drawer.getByRole('link', { name, exact: true }).click()
  }
  await expect.element(providerBack).toBeVisible()
  const settingsTop = await scrollHalfway(rowsEl())
  await openSection('外观')
  await expect.element(page.getByRole('group', { name: '显示模式', exact: true })).toBeVisible()
  await openSection('模型')
  await expect.element(providerBack).toBeVisible()
  await expect.element(modelSearch).toBeVisible()
  await expect.poll(() => rowsEl().scrollTop).toBe(settingsTop)
})

test('confirms unsaved settings before changing provider, closing a form or navigating history', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: '放弃未保存的更改？', exact: true })
  const keep = confirm.getByRole('button', { name: '取消', exact: true })
  const discard = confirm.getByRole('button', { name: '放弃更改', exact: true })
  const providerB = page.getByRole('button', { name: '选择 Gateway B', exact: true })
  const alpha = page.getByRole('radio', { name: 'Alpha 2', exact: true })

  await alpha.click()
  await page.getByRole('button', { name: '搜索设置', exact: true }).click()
  const settingSearch = page.getByRole('combobox', { name: '搜索设置项', exact: true })
  await settingSearch.fill('显示模式')
  await userEvent.keyboard('{Enter}')
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(alpha).toBeChecked()

  await providerB.click()
  await keep.click()
  await expect.element(alpha).toBeChecked()
  await providerB.click()
  await discard.click()

  const connectionTab = page.getByRole('tab', { name: '连接配置', exact: true })
  const modelsTab = page.getByRole('tab', { name: '可用模型', exact: true })
  const name = page.getByRole('textbox', { name: '实例名称', exact: true })
  const canUnload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

  await connectionTab.click()
  await name.fill('待保存名称')
  expect(canUnload()).toBe(false)
  await modelsTab.click()
  await keep.click()
  await expect.element(name).toHaveValue('待保存名称')

  window.history.back()
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(name).toHaveValue('待保存名称')

  window.history.back()
  await discard.click()
  await expect
    .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
    .toBeVisible()

  window.history.forward()
  await connectionTab.click()
  await expect.element(name).toHaveValue('Gateway B')
  await name.fill('临时名称')
  await name.fill('Gateway B')
  expect(canUnload()).toBe(true)
  await modelsTab.click()

  const beta = page.getByRole('radio', { name: 'Beta 2', exact: true })
  const accounts = page.getByRole('link', { name: '账户', exact: true })
  await accounts.click()
  window.history.back()
  await expect.element(beta).toBeVisible()
  await beta.click()
  window.history.forward()
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(beta).toBeChecked()

  await accounts.click()
  await keep.click()
  await expect.element(beta).toBeChecked()
  await accounts.click()
  await discard.click()
  await expect.element(page.getByRole('heading', { name: '账户', exact: true })).toBeVisible()

  window.history.back()
  await expect.element(beta).toBeVisible()
  await expect.element(beta).not.toBeChecked()
  await beta.click()
  await page.getByRole('button', { name: '设为默认', exact: true }).click()
  await expect.element(page.getByText('已设为新对话的默认模型', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '返回对话', exact: true }).click()
  await expect
    .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
    .toBeVisible()
  await expect.element(confirm).not.toBeInTheDocument()
})
