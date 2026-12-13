import { ChevronDown } from 'lucide-react'
import { httpConstraints, type EndpointInstanceView, type ThinkingFormat } from '@/api'
import {
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Field,
  FieldLabel,
  FormField,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingRows,
  Textarea,
} from '@/components'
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
    <SettingRows>
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <CollapsibleTrigger
          id="setting-advanced"
          className="group flex min-h-11 w-full cursor-pointer items-center justify-between px-4 text-sm font-medium text-muted-foreground hover:text-foreground aria-expanded:text-foreground"
        >
          <span>高级设置</span>
          <ChevronDown
            className="size-4 transition-transform duration-100 group-aria-expanded:rotate-180"
            aria-hidden="true"
          />
        </CollapsibleTrigger>

        <CollapsibleContent className="divide-y divide-border border-t border-border [&>[data-slot=form-field]]:px-4 [&>[data-slot=form-field]]:py-3 [&>[data-slot=form-field][data-error-slot]]:pb-1">
          <FormField
            label="自定义请求头"
            htmlFor="setting-headers"
            labelAlign="inset"
            persistentHintId="headers-hint"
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
              aria-describedby={fieldErrors.headers ? 'headers-hint headers-error' : 'headers-hint'}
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
            labelAlign="text"
            hint="单模型的图片、思考能力与上下文可在来源详情的模型行菜单中单独调整。"
          >
            <div className="grid grid-cols-2 gap-2.5 max-[680px]:grid-cols-1">
              <Field className="gap-1">
                <FieldLabel
                  htmlFor="setting-context-window"
                  className="text-xs leading-5 font-normal text-muted-foreground"
                >
                  上下文长度
                </FieldLabel>
                <Input
                  id="setting-context-window"
                  type="number"
                  min={httpConstraints.ModelDefinitionInput.contextWindow.minimum}
                  max={httpConstraints.ModelDefinitionInput.contextWindow.maximum}
                  required
                  value={contextWindow}
                  onChange={(event) => onUpdate({ contextWindow: event.target.valueAsNumber })}
                />
              </Field>
              <Field className="gap-1">
                <FieldLabel
                  htmlFor="setting-max-output-tokens"
                  className="text-xs leading-5 font-normal text-muted-foreground"
                >
                  最大输出长度
                </FieldLabel>
                <Input
                  id="setting-max-output-tokens"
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
              </Field>
            </div>
          </FormField>

          {protocol === 'openai-chat' ? (
            <FormField label="兼容选项" htmlFor="setting-max-tokens-field" controlClassName="gap-2">
              <Select
                value={compatibility.maxTokensField ?? ''}
                onValueChange={(value) => {
                  const next = { ...compatibility }
                  if (value) next.maxTokensField = value as 'max_tokens' | 'max_completion_tokens'
                  else delete next.maxTokensField
                  onUpdate({ compatibility: next })
                }}
              >
                <SelectTrigger
                  id="setting-max-tokens-field"
                  aria-label="输出长度参数"
                  className="w-full"
                >
                  <SelectValue>{compatibility.maxTokensField ?? '输出长度参数：自动'}</SelectValue>
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectItem value="">输出长度参数：自动</SelectItem>
                  <SelectItem value="max_tokens">max_tokens</SelectItem>
                  <SelectItem value="max_completion_tokens">max_completion_tokens</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={compatibility.thinkingFormat ?? ''}
                onValueChange={(value) => {
                  const next = { ...compatibility }
                  if (value) next.thinkingFormat = value as ThinkingFormat
                  else delete next.thinkingFormat
                  onUpdate({ compatibility: next })
                }}
              >
                <SelectTrigger
                  id="setting-thinking-format"
                  aria-label="思考参数格式"
                  className="w-full"
                >
                  <SelectValue>
                    {thinkingFormatOptions.find(
                      ({ value }) => value === compatibility.thinkingFormat,
                    )?.label ?? '思考参数格式：自动'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectItem value="">思考参数格式：自动</SelectItem>
                  {thinkingFormatOptions.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {(
                [
                  ['supportsDeveloperRole', '使用 system 角色'],
                  ['supportsReasoningEffort', '不发送 reasoning_effort 字段'],
                  ['supportsUsageInStreaming', '禁用流式用量字段'],
                  ['supportsStore', '不发送 store 字段'],
                ] as const
              ).map(([key, label]) => (
                <Label
                  key={key}
                  className="cursor-pointer leading-normal font-normal text-muted-foreground"
                >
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
                </Label>
              ))}
            </FormField>
          ) : null}
        </CollapsibleContent>
      </Collapsible>
    </SettingRows>
  )
}
