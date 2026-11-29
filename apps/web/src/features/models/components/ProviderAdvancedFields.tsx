import { ChevronDown } from 'lucide-react'
import { httpConstraints, type EndpointInstanceView, type ThinkingFormat } from '@/api'
import { Select } from '@/components'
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
  const {
    vendor,
    protocol,
    headers,
    imageModelIds,
    thinkingModelIds,
    contextWindow,
    maxOutputTokens,
    compatibility,
  } = draft

  return (
    <details
      className="advanced-settings"
      open={open}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
    >
      <summary id="setting-advanced">
        <span>高级设置</span>
        <ChevronDown aria-hidden="true" />
      </summary>

      <div className="settings-row connection-field">
        <label className="settings-row-label" htmlFor="setting-headers">
          自定义请求头
        </label>
        <div className="field-control">
          <textarea
            id="setting-headers"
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
          <small className="field-hint">按原文发送并作为凭据保存，读取配置时不回显。</small>
        </div>
        {fieldErrors.headers ? (
          <span className="field-error" id="headers-error" role="alert">
            {fieldErrors.headers}
          </span>
        ) : null}
      </div>

      <div className="settings-row connection-field">
        <label className="settings-row-label" htmlFor="setting-image-models">
          图片输入模型
        </label>
        <div className="field-control">
          <textarea
            id="setting-image-models"
            aria-label="图片输入模型"
            rows={2}
            value={imageModelIds}
            onChange={(event) => onUpdate({ imageModelIds: event.target.value })}
            aria-invalid={Boolean(fieldErrors.imageModelIds)}
            aria-describedby={fieldErrors.imageModelIds ? 'image-models-error' : undefined}
          />
          <small className="field-hint">
            每行一个 ID，填写模型列表中支持 PNG / JPEG 输入的模型。
          </small>
        </div>
        {fieldErrors.imageModelIds ? (
          <span className="field-error" id="image-models-error" role="alert">
            {fieldErrors.imageModelIds}
          </span>
        ) : null}
      </div>

      <div className="settings-row connection-field">
        <label className="settings-row-label" htmlFor="setting-thinking-models">
          思考能力模型
        </label>
        <div className="field-control">
          <textarea
            id="setting-thinking-models"
            aria-label="思考能力模型"
            rows={2}
            value={thinkingModelIds}
            onChange={(event) => onUpdate({ thinkingModelIds: event.target.value })}
            aria-invalid={Boolean(fieldErrors.thinkingModelIds)}
            aria-describedby={fieldErrors.thinkingModelIds ? 'thinking-models-error' : undefined}
          />
          <small className="field-hint">
            每行一个 ID，填写模型列表中支持思考等级调节的模型；已知模型在获取目录时会自动识别。
          </small>
        </div>
        {fieldErrors.thinkingModelIds ? (
          <span className="field-error" id="thinking-models-error" role="alert">
            {fieldErrors.thinkingModelIds}
          </span>
        ) : null}
      </div>

      <div className="settings-row connection-field">
        <label className="settings-row-label" htmlFor="setting-vendor">
          供应商品牌
        </label>
        <div className="field-control">
          <input
            id="setting-vendor"
            value={vendor}
            required
            maxLength={httpConstraints.ConnectionConfigInput.vendor['x-utf16-maxLength']}
            onChange={(event) => onUpdate({ vendor: event.target.value })}
            placeholder="例如：openai、deepseek 或内部网关"
          />
        </div>
      </div>

      <div className="settings-row connection-field">
        <span className="settings-row-label">长度规格</span>
        <div className="field-control">
          <div className="connection-columns">
            <label className="field-sub">
              <span>上下文长度</span>
              <input
                type="number"
                min={httpConstraints.ModelDefinitionInput.contextWindow.minimum}
                max={httpConstraints.ModelDefinitionInput.contextWindow.maximum}
                required
                value={contextWindow}
                onChange={(event) => onUpdate({ contextWindow: event.target.valueAsNumber })}
              />
            </label>
            <label className="field-sub">
              <span>最大输出长度</span>
              <input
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
          <small className="field-hint">
            新模型使用这些长度；修改长度会应用于所填模型，其余保留已有设置。
          </small>
        </div>
      </div>

      {protocol === 'openai-chat' ? (
        <div className="settings-row connection-field">
          <label className="settings-row-label" htmlFor="setting-max-tokens-field">
            兼容选项
          </label>
          <div className="field-control grid gap-2">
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
              <label key={key} className="connection-checkbox">
                <input
                  type="checkbox"
                  checked={compatibility[key] === false}
                  onChange={(event) => {
                    const next = { ...compatibility }
                    if (event.target.checked) next[key] = false
                    else delete next[key]
                    onUpdate({ compatibility: next })
                  }}
                />
                {label}
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </details>
  )
}
