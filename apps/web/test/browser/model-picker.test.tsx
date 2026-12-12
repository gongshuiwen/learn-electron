import { QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { ModelStatus } from '@/api'
import { ModelPicker } from '@/features/models/components/ModelPicker'
import { createTestQueryClient, makeEndpoint, makeModel, makeProvidersState } from './harness'
import { worker } from './msw'

const providers = makeProvidersState({
  instances: [
    makeEndpoint('openai-main', {
      vendor: 'openai',
      name: 'OpenAI Main',
      protocol: 'openai-responses',
      baseUrl: 'https://api.openai.com/v1',
      authentication: 'api-key',
      hasCredential: true,
      models: [
        makeModel('gpt-5', {
          name: 'GPT-5',
          contextWindow: 128_000,
          maxOutputTokens: 16_384,
          supportsImages: true,
          thinkingLevels: ['off', 'low', 'medium', 'high'],
        }),
        makeModel('gpt-5-mini', {
          name: 'GPT-5 Mini',
          contextWindow: 128_000,
          maxOutputTokens: 8_192,
        }),
      ],
    }),
    makeEndpoint('anthropic-backup', {
      vendor: 'anthropic',
      name: 'Claude Backup',
      protocol: 'anthropic-messages',
      baseUrl: 'https://api.anthropic.com',
      authentication: 'api-key',
      hasCredential: true,
      models: [
        makeModel('claude-sonnet', {
          name: 'Claude Sonnet',
          contextWindow: 200_000,
          maxOutputTokens: 8_192,
          supportsImages: true,
          thinkingLevels: ['off', 'medium', 'high'],
        }),
      ],
    }),
  ],
  defaultSelection: { instanceId: 'openai-main', modelId: 'gpt-5' },
})

const currentModel: ModelStatus = {
  model: { provider: 'openai', id: 'gpt-5' },
  configured: true,
  supportsImages: true,
  thinkingLevels: ['off', 'low', 'medium', 'high'],
  selection: { instanceId: 'openai-main', modelId: 'gpt-5' },
  target: { instanceId: 'openai-main', modelId: 'gpt-5' },
}

function renderPicker(
  onSelect = vi.fn().mockResolvedValue(true),
  recentModelKeys: string[] = [],
  hasImageAttachments = false,
) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <div style={{ paddingTop: 380, paddingInline: 24 }}>
        <div className="composer" style={{ paddingInline: 16 }}>
          <ModelPicker
            model={currentModel}
            settingsHref="#/settings"
            chatgptSettingsHref="#/settings?add=chatgpt"
            disabled={false}
            hasImageAttachments={hasImageAttachments}
            conversations={[]}
            recentModelKeys={recentModelKeys}
            onSelect={onSelect}
          />
        </div>
      </div>
    </QueryClientProvider>,
  )
}

test('ModelPicker lazily loads providers, supports keyboard active-descendant, vision filter and selection', async () => {
  let providerReads = 0
  worker.use(
    http.get('/api/v1/model-providers', () => {
      providerReads++
      return HttpResponse.json(providers)
    }),
  )

  const onSelect = vi.fn().mockResolvedValue(true)
  await renderPicker(onSelect, ['openai-main:gpt-5'], true)

  expect(providerReads).toBe(0)
  const trigger = page.getByRole('button', { name: '选择聊天模型' })
  await trigger.click()
  const panel = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
  const search = panel.getByRole('combobox', { name: '搜索聊天模型或提供商' })
  const list = panel.getByRole('listbox', { name: '聊天模型列表' })
  await expect.element(search).toBeVisible()
  await expect.element(search).toHaveFocus()
  expect(providerReads).toBe(1)
  await expect.element(panel.getByText(/支持图片 · 支持思考/)).toBeVisible()

  // Escape closes and restores focus to trigger.
  await userEvent.keyboard('{Escape}')
  await expect.element(panel).not.toBeInTheDocument()
  await expect.element(trigger).toHaveFocus()

  await trigger.click()
  await search.fill('no-such-model')
  await expect.element(panel.getByText('没有匹配的可用模型。', { exact: true })).toBeVisible()
  await userEvent.keyboard('{Enter}')
  expect(onSelect).not.toHaveBeenCalled()

  // Vision-only filter hides non-vision models across search results.
  await search.fill('gpt-5')
  const gpt5 = list.getByRole('option', { name: /GPT-5 OpenAI/ })
  const gpt5Mini = list.getByRole('option', { name: /GPT-5 Mini/ })
  await expect.element(gpt5Mini).toBeVisible()
  expect(window.getComputedStyle(gpt5.element(), '::before').content).toBe('none')
  const gpt5Indicator = gpt5.element().querySelector<HTMLElement>('[data-slot="option-indicator"]')!
  const miniIndicator = gpt5Mini
    .element()
    .querySelector<HTMLElement>('[data-slot="option-indicator"]')!
  expect(gpt5Indicator.querySelector('svg')).not.toBeNull()
  expect(miniIndicator.querySelector('svg')).toBeNull()
  expect(Math.round(gpt5Indicator.getBoundingClientRect().width)).toBe(16)
  expect(Math.round(miniIndicator.getBoundingClientRect().width)).toBe(16)
  expect(search.element().getAttribute('aria-activedescendant')).toBe(gpt5.element().id)
  // Highlighted option preserves distinct muted meta and accent indicator colors, and focused search keeps translucent bottom divider.
  const gpt5Color = window.getComputedStyle(gpt5.element()).color
  const gpt5Meta = gpt5.getByText('OpenAI Main', { exact: true }).element()
  const gpt5IndicatorColor = window.getComputedStyle(gpt5Indicator).color
  expect(window.getComputedStyle(gpt5Meta).color).not.toBe(gpt5Color)
  expect(gpt5IndicatorColor).not.toBe(gpt5Color)
  expect(window.getComputedStyle(gpt5Indicator.querySelector('svg')!).color).toBe(
    gpt5IndicatorColor,
  )
  const searchGroup = search.element().closest<HTMLElement>('[data-slot="input-group"]')!
  expect(window.getComputedStyle(searchGroup).borderBottomColor).not.toBe(gpt5IndicatorColor)
  await userEvent.keyboard('{ArrowDown}')
  expect(search.element().getAttribute('aria-activedescendant')).toBe(gpt5Mini.element().id)
  await userEvent.keyboard('{ArrowUp}')
  expect(search.element().getAttribute('aria-activedescendant')).toBe(gpt5.element().id)

  await panel.getByRole('button', { name: '仅看支持图片', exact: true }).click()
  await expect.element(gpt5Mini).not.toBeInTheDocument()
  await search.fill('claude')
  await expect.element(list.getByRole('option', { name: /Claude Sonnet/ })).toBeVisible()
  await userEvent.keyboard('{Enter}')

  expect(onSelect).toHaveBeenCalledWith({
    instanceId: 'anthropic-backup',
    modelId: 'claude-sonnet',
  })
  await expect.element(panel).not.toBeInTheDocument()
  await expect.element(trigger).toHaveFocus()
})

test('ModelPicker shows inline retry error when provider catalog fails and recovers on retry', async () => {
  let failOnce = true
  worker.use(
    http.get('/api/v1/model-providers', () => {
      if (failOnce) {
        failOnce = false
        return HttpResponse.json(
          { error: { code: 'storage_unavailable', message: '目录暂时不可用' } },
          { status: 503 },
        )
      }
      return HttpResponse.json(providers)
    }),
  )

  await renderPicker()
  await page.getByRole('button', { name: '选择聊天模型' }).click()
  await expect.element(page.getByText('目录暂时不可用')).toBeVisible()
  await page.getByRole('button', { name: '重试' }).click()
  await expect.element(page.getByRole('option', { name: /GPT-5 OpenAI Main/ })).toBeVisible()
  await page.getByRole('tab', { name: 'OpenAI Main' }).click()
  await expect.element(page.getByRole('option', { name: /GPT-5 Mini/ })).toBeVisible()
})

test('ModelPicker switches provider layout and horizontal anchor at the same width', async () => {
  worker.use(http.get('/api/v1/model-providers', () => HttpResponse.json(providers)))
  await page.viewport(560, 720)
  await renderPicker()
  const trigger = page.getByRole('button', { name: '选择聊天模型' })
  await trigger.click()
  const panel = page.getByRole('dialog', { name: '聊天模型选择' })
  const rail = panel.getByRole('tablist', { name: '提供商列表' })
  await expect.element(rail).toBeVisible()
  const composer = trigger.element().closest('.composer')!
  expect(trigger.element().getBoundingClientRect().left).toBeGreaterThan(
    composer.getBoundingClientRect().left + 1,
  )
  const offsetFrom = (anchor: Element) =>
    Math.abs(panel.element().getBoundingClientRect().left - anchor.getBoundingClientRect().left)
  expect(getComputedStyle(rail.element()).flexDirection).toBe('column')
  await expect.poll(() => offsetFrom(trigger.element())).toBeLessThanOrEqual(1)

  await page.viewport(559, 720)
  expect(getComputedStyle(rail.element()).flexDirection).toBe('row')
  await expect.poll(() => offsetFrom(composer)).toBeLessThanOrEqual(1)

  // Narrow screens preserve global 16px input font-size to prevent mobile auto-zoom.
  await page.viewport(390, 640)
  const searchInput = page.getByRole('combobox', { name: '搜索聊天模型或提供商' }).element()
  expect(window.getComputedStyle(searchInput).fontSize).toBe('16px')
  await page.viewport(1280, 720)
})
