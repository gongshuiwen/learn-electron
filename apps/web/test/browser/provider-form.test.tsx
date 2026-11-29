import { useRef, useState } from 'react'
import { expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { ModelAdapterView, SaveProviderRequest } from '@/api'
import { ProviderForm } from '@/features/models/components/ProviderForm'

const adapters: ModelAdapterView[] = [
  { id: 'openai-chat', name: 'OpenAI Chat Completions', authentication: ['api-key', 'none'] },
  { id: 'openai-responses', name: 'OpenAI Responses', authentication: ['api-key', 'none'] },
]

test('ProviderForm validates thinkingModelIds and submits normalized thinking and compat options', async () => {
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
  await page.getByRole('textbox', { name: '实例名称' }).fill('DeepSeek Proxy')
  await page.getByRole('textbox', { name: 'API 地址' }).fill('https://proxy.example/v1')
  await page.getByLabelText('API Key').fill('dummy-key')
  await page.getByRole('textbox', { name: '模型 ID' }).fill('deepseek-r1\ndeepseek-chat')

  await page.getByText('高级设置').click()
  await page.getByRole('textbox', { name: '思考能力模型' }).fill('unknown-model')
  await page.getByRole('button', { name: '保存连接' }).click()
  await expect.element(page.getByText(/在模型列表中/)).toBeVisible()
  expect(onSave).not.toHaveBeenCalled()

  await page.getByRole('textbox', { name: '思考能力模型' }).fill('deepseek-r1')
  await page.getByLabelText('思考参数格式').selectOptions('qwen')
  await page.getByRole('checkbox', { name: /不发送 reasoning_effort 字段/ }).click()
  await page.getByRole('button', { name: '保存连接' }).click()

  expect(onSave).toHaveBeenCalledTimes(1)
  const payload = onSave.mock.calls[0]![0]
  expect(payload.name).toBe('DeepSeek Proxy')
  expect(payload.models?.find((m) => m.id === 'deepseek-r1')?.thinkingLevels).toEqual([
    'off',
    'minimal',
    'low',
    'medium',
    'high',
  ])
  expect(payload.models?.find((m) => m.id === 'deepseek-chat')?.thinkingLevels).toBeUndefined()
  expect(payload.compatibility).toEqual({
    thinkingFormat: 'qwen',
    supportsReasoningEffort: false,
  })
})
