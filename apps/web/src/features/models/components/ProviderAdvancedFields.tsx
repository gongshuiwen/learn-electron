import { ChevronDown } from 'lucide-react'
import {
  httpConstraints,
  type EndpointInstanceView,
  type ModelAdapterView,
  type Protocol,
  type SaveProviderRequest,
} from '@/api'
import { Select } from '@/components'
import type { ProviderFieldErrors, ProviderFormDraft } from '../connection-form'

export function ProviderAdvancedFields({
  draft,
  connection,
  adapters,
  fieldErrors,
  open,
  onOpenChange,
  onUpdate,
}: {
  draft: ProviderFormDraft
  connection: EndpointInstanceView | null
  adapters: ModelAdapterView[]
  fieldErrors: ProviderFieldErrors
  open: boolean
  onOpenChange: (open: boolean) => void
  onUpdate: (patch: Partial<ProviderFormDraft>) => void
}) {
  const {
    vendor,
    protocol,
    authentication,
    headers,
    imageModelIds,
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
        <label className="settings-row-label" htmlFor="setting-protocol">
          接口协议
        </label>
        <div className="field-control">
          <Select
            id="setting-protocol"
            aria-label="接口协议"
            value={protocol}
            disabled={Boolean(connection)}
            onChange={(event) => {
              const value = event.target.value as Protocol
              const methods = adapters.find(({ id }) => id === value)?.authentication ?? ['api-key']
              onUpdate({
                protocol: value,
                compatibility: {},
                authentication: methods.includes(authentication) ? authentication : methods[0]!,
              })
            }}
          >
            {adapters.map((adapter) => (
              <option key={adapter.id} value={adapter.id}>
                {adapter.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="settings-row connection-field">
        <label className="settings-row-label" htmlFor="setting-auth-mode">
          认证方式
        </label>
        <div className="field-control">
          <Select
            id="setting-auth-mode"
            aria-label="认证方式"
            value={authentication}
            onChange={(event) =>
              onUpdate({
                authentication: event.target.value as SaveProviderRequest['authentication'],
              })
            }
          >
            <option value="api-key">API Key</option>
            {adapters.find(({ id }) => id === protocol)?.authentication.includes('none') ? (
              <option value="none">无需认证 / 自定义请求头</option>
            ) : null}
          </Select>
        </div>
      </div>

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
            {(
              [
                ['supportsDeveloperRole', '使用 system 角色'],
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
