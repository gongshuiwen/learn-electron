import { useRef, useState } from 'react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { EndpointInstanceView, ModelAdapterView, SaveProviderRequest } from '@/api'
import { ProviderForm } from '@/features/models/components/ProviderForm'
import { makeEndpoint, makeModel, makeProvidersState, renderApp } from './harness'

const adapters: ModelAdapterView[] = [
  { id: 'openai-chat', name: 'OpenAI Chat Completions', authentication: ['api-key', 'none'] },
  { id: 'openai-responses', name: 'OpenAI Responses', authentication: ['api-key', 'none'] },
]

test('ProviderForm switches presets, validates headers/model ID, and submits normalized compatibility options', async () => {
  const onSave = vi.fn<(request: SaveProviderRequest) => Promise<void>>().mockResolvedValue()

  function Harness() {
    const scrollPositions = useRef(new Map<string, number>())
    const [advancedOpen, setAdvancedOpen] = useState(false)
    return (
      <ProviderForm
        mode="custom"
        adapters={adapters}
        busy={false}
        operation={null}
        scrollPositions={scrollPositions}
        scrollKey="test-provider"
        chatgpt={{ enabled: false, pending: false, notice: null, onLogin: vi.fn() }}
        onSave={onSave}
        focusTarget={null}
        onDirtyChange={vi.fn()}
        advancedOpen={advancedOpen}
        onAdvancedOpenChange={setAdvancedOpen}
      />
    )
  }

  await render(<Harness />)
  await document.fonts.ready
  const presetPills = [
    page.getByRole('button', { name: 'ChatGPT 订阅', exact: true }),
    page.getByRole('button', { name: 'DeepSeek', exact: true }),
    page.getByRole('button', { name: '自定义提供商', exact: true }),
  ] as const
  const readPillRects = () =>
    presetPills.map((pill) => {
      const { left, width } = pill.element().getBoundingClientRect()
      return { left, width }
    })
  const initialPills = readPillRects()
  const apiPresetTops = Array.from(
    page
      .getByRole('group', { name: '提供商预设', exact: true })
      .element()
      .querySelectorAll('button'),
    (btn) => btn.getBoundingClientRect().top,
  )
  expect(apiPresetTops).toHaveLength(6)
  expect(Math.max(...apiPresetTops) - Math.min(...apiPresetTops)).toBeLessThan(1)
  await presetPills[1].click()
  await expect.element(page.getByRole('textbox', { name: '实例名称' })).toHaveValue('DeepSeek')
  expect(readPillRects()).toEqual(initialPills)
  await presetPills[2].click()
  expect(readPillRects()).toEqual(initialPills)

  const name = page.getByRole('textbox', { name: '实例名称' })
  const url = page.getByRole('textbox', { name: 'API 地址' })
  const key = page.getByLabelText('API Key')
  const fieldSpacing = () =>
    key.element().getBoundingClientRect().top - name.element().getBoundingClientRect().top
  const initialSpacing = fieldSpacing()
  await page.getByRole('button', { name: '保存连接' }).click()
  await expect.element(url).toHaveAttribute('aria-describedby', 'base-url-error')
  await expect.element(page.getByText('请输入 API 地址')).toBeVisible()
  expect(fieldSpacing()).toBe(initialSpacing)

  await name.fill('DeepSeek Proxy')
  await url.fill('https://proxy.example/v1')
  expect(fieldSpacing()).toBe(initialSpacing)
  const labelRect = page.getByText('API 地址', { exact: true }).element().getBoundingClientRect()
  const inputRect = url.element().getBoundingClientRect()
  expect(labelRect.top + labelRect.height / 2).toBeCloseTo(inputRect.top + inputRect.height / 2)
  await key.fill('dummy-key')
  await page.getByRole('textbox', { name: /初始模型 ID/ }).fill('deepseek-r1')

  await page.getByText('高级设置').click()
  await page.getByRole('textbox', { name: '自定义请求头' }).fill('not-json')
  await page.getByRole('button', { name: '保存连接' }).click()
  await expect.element(page.getByRole('alert')).toBeVisible()
  expect(onSave).not.toHaveBeenCalled()
  expect(document.getElementById('headers-hint')).toBeVisible()
  expect(document.getElementById('setting-headers')).toHaveAttribute(
    'aria-describedby',
    'headers-hint headers-error',
  )

  await page.getByRole('textbox', { name: '自定义请求头' }).fill('{"X-Proxy":"ok"}')
  await page.getByRole('combobox', { name: '思考参数格式', exact: true }).click()
  await page.getByRole('option', { name: 'Qwen (enable_thinking)', exact: true }).click()
  await page.getByRole('checkbox', { name: /不发送 reasoning_effort 字段/ }).click()
  await userEvent.keyboard('{Control>}s{/Control}')

  await expect.poll(() => onSave.mock.calls.length).toBe(1)
  const payload = onSave.mock.calls[0]![0]
  expect(payload.name).toBe('DeepSeek Proxy')
  expect(payload.models).toEqual([
    { id: 'deepseek-r1', name: 'deepseek-r1', contextWindow: 32_768, maxOutputTokens: 4_096 },
  ])
  expect(payload.headers).toEqual({ 'X-Proxy': 'ok' })
  expect(payload.compatibility).toEqual({
    thinkingFormat: 'qwen',
    supportsReasoningEffort: false,
  })
})

test('SourceDetail adds models inline and updates per-model capabilities without sending secrets', async () => {
  let endpoint: EndpointInstanceView = makeEndpoint('gw-1', {
    name: 'Proxy Gateway',
    authentication: 'api-key',
    hasCredential: true,
    hasHeaders: true,
    models: [makeModel('deepseek-chat', { name: 'DeepSeek Chat', contextWindow: 65_536 })],
  })
  const patches: SaveProviderRequest[] = []
  const adding = Promise.withResolvers<void>()

  await renderApp({
    handlers: [
      http.get('/api/v1/model-providers', () =>
        HttpResponse.json(makeProvidersState({ instances: [endpoint] })),
      ),
      http.patch('/api/v1/model-providers/gw-1', async ({ request }) => {
        const body = (await request.json()) as SaveProviderRequest
        patches.push(body)
        await adding.promise
        endpoint = {
          ...endpoint,
          name: body.name,
          models: (body.models ?? []).map((item) => ({
            id: item.id,
            name: item.name ?? item.id,
            contextWindow: item.contextWindow ?? 32_768,
            maxOutputTokens: item.maxOutputTokens ?? 4_096,
            ...(item.supportsImages !== undefined ? { supportsImages: item.supportsImages } : {}),
            ...(item.thinkingLevels ? { thinkingLevels: item.thinkingLevels } : {}),
          })),
        }
        return HttpResponse.json(makeProvidersState({ instances: [endpoint] }))
      }),
    ],
  })

  await page.getByRole('link', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '查看 Proxy Gateway', exact: true }).click()

  // Inline + 添加模型 validates duplicate IDs, then adds a new model without touching secrets.
  await page.getByRole('button', { name: '添加模型', exact: true }).click()
  const modelInput = page.getByRole('textbox', { name: '新模型 ID', exact: true })
  await modelInput.fill('deepseek-chat')
  await page.getByRole('button', { name: '添加', exact: true }).click()
  await expect.element(page.getByText('该模型 ID 已存在', { exact: true })).toBeVisible()
  expect(patches).toHaveLength(0)

  await modelInput.fill('deepseek-r1')
  const layout = () =>
    Array.from(modelInput.element().parentElement!.children, (el) => {
      const { x, width } = el.getBoundingClientRect()
      return [x, width]
    })
  const idle = layout()
  try {
    await page.getByRole('button', { name: '添加', exact: true }).click()
    await expect.element(page.getByRole('button', { name: '添加中…', exact: true })).toBeDisabled()
    expect(layout()).toEqual(idle)
  } finally {
    adding.resolve()
  }
  await expect.element(page.getByText('已添加模型 deepseek-r1', { exact: true })).toBeVisible()
  expect(patches[0]).not.toHaveProperty('apiKey')
  expect(patches[0]).not.toHaveProperty('headers')

  // Open the per-model ··· popover and toggle vision, thinking, and context window.
  await page.getByRole('button', { name: 'deepseek-r1的参数设置', exact: true }).click()
  const popover = page.getByRole('dialog', { name: 'deepseek-r1 参数', exact: true })
  const imageSwitch = popover.getByRole('switch', { name: '支持图片输入', exact: true })
  const thinkingSwitch = popover.getByRole('switch', { name: '支持思考等级', exact: true })
  const ctxSelect = popover.getByRole('combobox', { name: '上下文长度', exact: true })

  await imageSwitch.click()
  await expect.element(imageSwitch).toHaveAttribute('aria-checked', 'true')
  await expect.element(imageSwitch).toBeEnabled()

  await thinkingSwitch.click()
  await expect.element(thinkingSwitch).toHaveAttribute('aria-checked', 'true')
  await expect.element(ctxSelect).toBeEnabled()

  await ctxSelect.click()
  await page.getByRole('option', { name: '128K', exact: true }).click()
  await expect.element(ctxSelect).toHaveTextContent('128K')
  await expect
    .poll(() => endpoint.models.find(({ id }) => id === 'deepseek-r1')?.contextWindow)
    .toBe(131_072)

  const updated = endpoint.models.find(({ id }) => id === 'deepseek-r1')
  expect(updated?.supportsImages).toBe(true)
  expect(updated?.thinkingLevels).toEqual(['off', 'minimal', 'low', 'medium', 'high'])
  expect(updated?.contextWindow).toBe(131_072)
  for (const patch of patches) {
    expect(patch).not.toHaveProperty('apiKey')
    expect(patch).not.toHaveProperty('headers')
  }

  // Remove the added model from the same popover.
  await expect
    .element(popover.getByRole('button', { name: '移除此模型', exact: true }))
    .toBeEnabled()
  await popover.getByRole('button', { name: '移除此模型', exact: true }).click()
  await expect.element(page.getByText('已移除模型 deepseek-r1', { exact: true })).toBeVisible()
  expect(endpoint.models.map(({ id }) => id)).toEqual(['deepseek-chat'])

  await page.getByRole('button', { name: '配置', exact: true }).click()
  const address = page.getByRole('textbox', { name: 'API 地址' })
  await expect.element(address).toHaveAttribute('readonly')
  await expect.element(address).toBeEnabled()
  await expect.element(address).toHaveValue(endpoint.baseUrl)
  await expect.element(page.getByText('只读', { exact: true })).toBeVisible()
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  try {
    await page.getByRole('button', { name: '复制 API 地址', exact: true }).click()
    expect(writeText).toHaveBeenCalledWith(endpoint.baseUrl)
  } finally {
    writeText.mockRestore()
  }
})
