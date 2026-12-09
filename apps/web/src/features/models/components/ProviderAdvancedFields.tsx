import { ChevronDown } from 'lucide-react'
import { httpConstraints, type EndpointInstanceView, type ThinkingFormat } from '@/api'
import { Checkbox, CheckboxLabel, FormField, Input, Select, Textarea } from '@/components'
import type { ProviderFieldErrors, ProviderFormDraft } from '../connection-form'
import { thinkingFormatOptions } from '../thinking'

export function ProviderAdvancedFields({
  draft,
  connection,
  fieldErrors,
  open,
  onOpenChange,
  onUpdate,
}: {
  draft: ProviderFormDraft
  connection: EndpointInstanceView | null
  fieldErrors: ProviderFieldErrors
  open: boolean
  onOpenChange: (open: boolean) => void
  onUpdate: (patch: Partial<ProviderFormDraft>) => void
}) {
  const { vendor, protocol, headers, contextWindow, maxOutputTokens, compatibility } = draft

  return (
    <details
      className="group mt-2 border-t border-line"
      open={open}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
    >
      <summary
        id="setting-advanced"
        className="flex min-h-10 cursor-pointer list-none items-center justify-between font-medium text-muted hover:text-ink group-open:mb-1 group-open:text-ink [&::-webkit-details-marker]:hidden"
      >
        <span>高级设置</span>
        <ChevronDown
          className="size-4 transition-transform duration-100 group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>

      <FormField
        label="自定义请求头"
        htmlFor="setting-headers"
        hint="按原文发送并作为凭据保存，读取配置时不回显。"
        error={fieldErrors.headers}
        errorId="headers-error"
      >
        <Textarea
          id="setting-headers"
          className="font-mono"
          aria-label="自定义请求头"
          rows={2}
          value={headers}
          onChange={(event) => onUpdate({ headers: event.target.value })}
          placeholder={
            connection?.hasHeaders
              ? '已有请求头，留空保持；填写 {} 清除'
              : '{"Header-Name": "value"}'
          }
          aria-invalid={Boolean(fieldErrors.headers)}
          aria-describedby={fieldErrors.headers ? 'headers-error' : undefined}
        />
      </FormField>

      <FormField label="供应商品牌" htmlFor="setting-vendor">
        <Input
          id="setting-vendor"
          value={vendor}
          required
          maxLength={httpConstraints.ConnectionConfigInput.vendor['x-utf16-maxLength']}
          onChange={(event) => onUpdate({ vendor: event.target.value })}
          placeholder="例如：openai、deepseek 或内部网关"
        />
      </FormField>

      <FormField
        label="长度规格"
        hint="单模型的图片、思考能力与上下文可在来源详情的模型行菜单中单独调整。"
      >
        <div className="grid gap-2.5 sm:grid-cols-2">
          <label className="grid gap-1 text-xs text-muted">
            <span>上下文长度</span>
            <Input
              type="number"
              min={httpConstraints.ModelDefinitionInput.contextWindow.minimum}
              max={httpConstraints.ModelDefinitionInput.contextWindow.maximum}
              required
              value={contextWindow}
              onChange={(event) => onUpdate({ contextWindow: event.target.valueAsNumber })}
            />
          </label>
          <label className="grid gap-1 text-xs text-muted">
            <span>最大输出长度</span>
            <Input
              type="number"
              min={httpConstraints.ModelDefinitionInput.maxOutputTokens.minimum}
              max={Math.min(
                contextWindow,
                httpConstraints.ModelDefinitionInput.maxOutputTokens.maximum,
              )}
              required
              value={maxOutputTokens}
              onChange={(event) => onUpdate({ maxOutputTokens: event.target.valueAsNumber })}
            />
          </label>
        </div>
      </FormField>

      {protocol === 'openai-chat' ? (
        <FormField label="兼容选项" htmlFor="setting-max-tokens-field" controlClassName="gap-2">
          <Select
            id="setting-max-tokens-field"
            aria-label="输出长度参数"
            value={compatibility.maxTokensField ?? ''}
            onChange={(event) => {
              const next = { ...compatibility }
              if (event.target.value)
                next.maxTokensField = event.target.value as 'max_tokens' | 'max_completion_tokens'
              else delete next.maxTokensField
              onUpdate({ compatibility: next })
            }}
          >
            <option value="">输出长度参数：自动</option>
            <option value="max_tokens">max_tokens</option>
            <option value="max_completion_tokens">max_completion_tokens</option>
          </Select>
          <Select
            id="setting-thinking-format"
            aria-label="思考参数格式"
            value={compatibility.thinkingFormat ?? ''}
            onChange={(event) => {
              const next = { ...compatibility }
              if (event.target.value) next.thinkingFormat = event.target.value as ThinkingFormat
              else delete next.thinkingFormat
              onUpdate({ compatibility: next })
            }}
          >
            <option value="">思考参数格式：自动</option>
            {thinkingFormatOptions.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          {(
            [
              ['supportsDeveloperRole', '使用 system 角色'],
              ['supportsReasoningEffort', '不发送 reasoning_effort 字段'],
              ['supportsUsageInStreaming', '禁用流式用量字段'],
              ['supportsStore', '不发送 store 字段'],
            ] as const
          ).map(([key, label]) => (
            <CheckboxLabel key={key}>
              <Checkbox
                checked={compatibility[key] === false}
                onCheckedChange={(checked) => {
                  const next = { ...compatibility }
                  if (checked) next[key] = false
                  else delete next[key]
                  onUpdate({ compatibility: next })
                }}
              />
              {label}
            </CheckboxLabel>
          ))}
        </FormField>
      ) : null}
    </details>
  )
}
