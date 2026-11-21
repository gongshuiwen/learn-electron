import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { replaceEqualDeep } from '@tanstack/react-query'
import { httpConstraints } from '@/api/generated/metadata'
import {
  CredentialHeaders,
  type EndpointInstanceView,
  type Protocol,
  type ModelAdapterView,
  type SaveProviderRequest,
} from '@/api/generated/schemas'
import { providerPresets } from './presets'
import { Button } from '@/components/ui/button'
import { revealSetting } from '@/features/settings/settings-navigation'

export type ProviderFormMode = EndpointInstanceView | 'custom' | 'chatgpt' | 'account'

function parseModelIds(value: string): string[] {
  return value
    .split('\n')
    .map((id) => id.trim())
    .filter(Boolean)
}

function initialFields(connection: EndpointInstanceView | null) {
  return {
    vendor: connection?.vendor ?? 'custom',
    name: connection?.name ?? '',
    protocol: connection?.protocol ?? 'openai-chat',
    baseUrl: connection?.baseUrl ?? '',
    authentication: connection?.authentication ?? 'api-key',
    apiKey: '',
    clearKey: false,
    headers: '',
    modelIds: connection?.models.map(({ id }) => id).join('\n') ?? '',
    imageModelIds:
      connection?.models
        .filter(({ supportsImages }) => supportsImages)
        .map(({ id }) => id)
        .join('\n') ?? '',
    contextWindow: connection?.models[0]?.contextWindow ?? 32768,
    maxOutputTokens: connection?.models[0]?.maxOutputTokens ?? 4096,
    compatibility: connection?.compatibility ?? {},
  }
}

export function ProviderForm({
  mode,
  adapters,
  busy,
  operation,
  chatgpt,
  onSave,
  onClose,
  focusTarget,
  onDirtyChange,
  requestLeave,
  advancedOpen,
  onAdvancedOpenChange,
}: {
  mode: ProviderFormMode
  adapters: ModelAdapterView[]
  busy: boolean
  operation: 'save' | 'login' | null
  chatgpt: {
    enabled: boolean
    pending: boolean
    notice: string | null
    onLogin: () => Promise<void>
  }
  onSave: (request: SaveProviderRequest) => Promise<void>
  onClose: () => void
  focusTarget: string | null
  onDirtyChange: (dirty: boolean) => void
  requestLeave: (proceed: () => void) => void
  advancedOpen: boolean
  onAdvancedOpenChange: (open: boolean) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const connection = typeof mode === 'object' ? mode : null
  const accountOnly = mode === 'account'
  const [showLogin, setShowLogin] = useState(accountOnly || mode === 'chatgpt')
  const [endpointPreset, setEndpointPreset] = useState('custom')
  const [initial] = useState(() => initialFields(connection))
  const [draft, setDraft] = useState(initial)
  const {
    vendor,
    name,
    protocol,
    baseUrl,
    authentication,
    apiKey,
    clearKey,
    headers,
    modelIds,
    imageModelIds,
    contextWindow,
    maxOutputTokens,
    compatibility,
  } = draft
  const [error, setError] = useState('')
  const submitting = operation !== null
  const dirty = replaceEqualDeep(initial, draft) !== initial

  useLayoutEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  useEffect(() => {
    const modal = dialog.current
    if (modal && !modal.open) modal.showModal()
    if (focusTarget) revealSetting(focusTarget, 'connection-form-title')
  }, [focusTarget])

  function update(patch: Partial<typeof draft>) {
    setDraft((current) => ({ ...current, ...patch }))
  }

  function selectPreset(id: string) {
    setShowLogin(id === 'chatgpt')
    if (id === 'chatgpt' || id === endpointPreset) return
    const preset = providerPresets.find((item) => item.id === id)!
    setEndpointPreset(id)
    update({
      vendor: preset.id,
      name: preset.id === 'custom' ? '' : preset.name,
      protocol: preset.protocol,
      baseUrl: preset.baseUrl,
      authentication: preset.authentication,
      compatibility: {},
    })
  }

  async function save(): Promise<void> {
    setError('')
    try {
      const parsedHeaders = headers.trim()
        ? CredentialHeaders.safeParse(JSON.parse(headers) as unknown)
        : undefined
      if (parsedHeaders && !parsedHeaders.success) throw new Error('自定义请求头名称或内容无效')
      const ids = parseModelIds(modelIds)
      const imageIds = new Set(parseModelIds(imageModelIds))
      if ([...imageIds].some((id) => !ids.includes(id)))
        throw new Error('支持图片的模型 ID 必须出现在模型列表中。')
      const limitsChanged =
        contextWindow !== initial.contextWindow || maxOutputTokens !== initial.maxOutputTokens
      await onSave({
        name,
        vendor,
        protocol,
        baseUrl,
        authentication,
        models: ids.map((id) => {
          const existing = connection?.models.find((model) => model.id === id)
          const model =
            existing && !limitsChanged
              ? existing
              : { id, name: existing?.name ?? id, contextWindow, maxOutputTokens }
          const supportsImages = imageIds.has(id)
          return {
            ...model,
            ...(supportsImages || existing?.supportsImages !== undefined ? { supportsImages } : {}),
          }
        }),
        compatibility: protocol === 'openai-chat' ? compatibility : {},
        ...(clearKey ? { apiKey: null } : apiKey ? { apiKey } : {}),
        ...(parsedHeaders ? { headers: parsedHeaders.data } : {}),
      })
      onClose()
    } catch (error) {
      setError(error instanceof Error ? error.message : '保存失败，请重试。')
    }
  }

  return (
    <dialog
      ref={dialog}
      className="connection-dialog"
      aria-labelledby="connection-form-title"
      onCancel={(event) => {
        event.preventDefault()
        requestLeave(onClose)
      }}
    >
      <form
        className="connection-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy && !showLogin) void save()
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="connection-form-title" tabIndex={-1}>
              {connection ? '编辑供应商实例' : accountOnly ? '添加 ChatGPT 账号' : '添加模型提供商'}
            </h2>
            <p>
              {showLogin
                ? '登录后可以选择模型，凭据由当前服务保管。'
                : '保存后即时生效，凭据由当前服务保管。'}
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label={accountOnly ? '关闭账号设置' : '关闭模型设置'}
            disabled={submitting}
            onClick={() => requestLeave(onClose)}
          >
            ×
          </button>
        </div>
        <fieldset disabled={busy} className="grid gap-4">
          {!connection && !accountOnly ? (
            <label>
              提供商预设
              <select
                aria-label="提供商预设"
                value={showLogin ? 'chatgpt' : endpointPreset}
                onChange={(event) => selectPreset(event.target.value)}
              >
                <option value="chatgpt">ChatGPT 订阅</option>
                {providerPresets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {showLogin ? (
            <div className="space-y-2">
              <p>通过系统浏览器授权 ChatGPT 账号，可用模型取决于账号的计划权限。</p>
              {!accountOnly ? <p>使用 OpenAI API Key 时，请选择 OpenAI 预设。</p> : null}
              {!chatgpt.enabled ? <p role="status">当前运行模式不支持 ChatGPT 登录。</p> : null}
              {chatgpt.pending ? (
                <p role="status">已有 ChatGPT 授权进行中，请在对应账号中完成或取消。</p>
              ) : null}
            </div>
          ) : (
            <>
              <label>
                实例名称
                <input
                  id="setting-connection-name"
                  required
                  maxLength={httpConstraints.ConnectionConfigInput.name['x-utf16-maxLength']}
                  value={name}
                  onChange={(event) => update({ name: event.target.value })}
                  placeholder="例如：我的 DeepSeek"
                />
              </label>
              <div className="connection-columns">
                <label id="setting-protocol" tabIndex={-1}>
                  接口协议
                  <select
                    aria-label="接口协议"
                    value={protocol}
                    disabled={Boolean(connection)}
                    onChange={(event) => {
                      const value = event.target.value as Protocol
                      const methods = adapters.find(({ id }) => id === value)!.authentication
                      update({
                        protocol: value,
                        compatibility: {},
                        authentication: methods.includes(authentication)
                          ? authentication
                          : methods[0]!,
                      })
                    }}
                  >
                    {adapters.map((adapter) => (
                      <option key={adapter.id} value={adapter.id}>
                        {adapter.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  认证方式
                  <select
                    aria-label="认证方式"
                    value={authentication}
                    onChange={(event) =>
                      update({
                        authentication: event.target.value as SaveProviderRequest['authentication'],
                      })
                    }
                  >
                    <option value="api-key">API Key</option>
                    {adapters.find(({ id }) => id === protocol)?.authentication.includes('none') ? (
                      <option value="none">无需认证 / 自定义请求头</option>
                    ) : null}
                  </select>
                </label>
              </div>
              <label>
                API 地址
                <input
                  id="setting-base-url"
                  aria-label="API 地址"
                  type="url"
                  required
                  readOnly={Boolean(connection)}
                  value={baseUrl}
                  onChange={(event) => update({ baseUrl: event.target.value })}
                  placeholder="https://gateway.example.com/v1"
                />
                <small>填写 API 基地址，保留服务要求的版本路径。更换地址或协议请新建实例。</small>
              </label>
              {authentication === 'api-key' ? (
                <label>
                  API Key
                  <input
                    id="setting-api-key"
                    aria-label="API Key"
                    type="password"
                    autoComplete="new-password"
                    value={apiKey}
                    onChange={(event) => update({ apiKey: event.target.value, clearKey: false })}
                    placeholder={
                      connection?.hasCredential ? '已保存，留空保持不变' : '填写提供商的密钥'
                    }
                  />
                  {connection?.hasCredential ? (
                    <span className="connection-checkbox">
                      <input
                        type="checkbox"
                        checked={clearKey}
                        onChange={(event) => update({ clearKey: event.target.checked, apiKey: '' })}
                      />
                      清除已保存密钥
                    </span>
                  ) : null}
                </label>
              ) : null}
              <label>
                模型 ID
                <textarea
                  aria-label="模型 ID"
                  rows={3}
                  value={modelIds}
                  onChange={(event) => update({ modelIds: event.target.value })}
                  placeholder={'每行一个模型 ID\n也可以保存后获取模型列表'}
                />
                <small>无需等待模型目录更新，可以直接填写服务提供的模型 ID。</small>
              </label>
              <details
                open={advancedOpen}
                onToggle={(event) => onAdvancedOpenChange(event.currentTarget.open)}
              >
                <summary id="setting-advanced">高级设置</summary>
                <div className="mt-4 grid gap-4">
                  <label>
                    图片输入模型
                    <textarea
                      aria-label="图片输入模型"
                      rows={2}
                      value={imageModelIds}
                      onChange={(event) => update({ imageModelIds: event.target.value })}
                    />
                    <small>每行一个 ID。请填写模型列表中接受 PNG 和 JPEG 输入的模型。</small>
                  </label>
                  <label>
                    供应商品牌
                    <input
                      value={vendor}
                      required
                      maxLength={httpConstraints.ConnectionConfigInput.vendor['x-utf16-maxLength']}
                      onChange={(event) => update({ vendor: event.target.value })}
                      placeholder="例如：openai、deepseek 或内部网关"
                    />
                  </label>
                  <div className="connection-columns">
                    <label>
                      上下文长度
                      <input
                        type="number"
                        min={httpConstraints.ModelDefinitionInput.contextWindow.minimum}
                        max={httpConstraints.ModelDefinitionInput.contextWindow.maximum}
                        required
                        value={contextWindow}
                        onChange={(event) => update({ contextWindow: event.target.valueAsNumber })}
                      />
                    </label>
                    <label>
                      最大输出长度
                      <input
                        type="number"
                        min={httpConstraints.ModelDefinitionInput.maxOutputTokens.minimum}
                        max={Math.min(
                          contextWindow,
                          httpConstraints.ModelDefinitionInput.maxOutputTokens.maximum,
                        )}
                        required
                        value={maxOutputTokens}
                        onChange={(event) =>
                          update({ maxOutputTokens: event.target.valueAsNumber })
                        }
                      />
                    </label>
                  </div>
                  <small>
                    新模型使用这些长度；修改长度会应用于所填模型，其余保留已有设置。请按服务规格调整。
                  </small>
                  <label>
                    自定义请求头
                    <textarea
                      id="setting-headers"
                      aria-label="自定义请求头"
                      rows={3}
                      value={headers}
                      onChange={(event) => update({ headers: event.target.value })}
                      placeholder={
                        connection?.hasHeaders
                          ? '已有请求头，留空保持；填写 {} 清除'
                          : '{"X-Gateway-Key": "…"}'
                      }
                    />
                    <small>按原文发送并作为凭据保存，读取配置时不回显。</small>
                  </label>
                  {protocol === 'openai-chat' ? (
                    <>
                      <label>
                        输出长度参数
                        <select
                          value={compatibility.maxTokensField ?? ''}
                          onChange={(event) => {
                            const next = { ...compatibility }
                            if (event.target.value)
                              next.maxTokensField = event.target.value as
                                | 'max_tokens'
                                | 'max_completion_tokens'
                            else delete next.maxTokensField
                            update({ compatibility: next })
                          }}
                        >
                          <option value="">自动</option>
                          <option value="max_tokens">max_tokens</option>
                          <option value="max_completion_tokens">max_completion_tokens</option>
                        </select>
                      </label>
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
                              update({ compatibility: next })
                            }}
                          />
                          {label}
                        </label>
                      ))}
                    </>
                  ) : null}
                </div>
              </details>
            </>
          )}
        </fieldset>
        {(showLogin ? chatgpt.notice : error) ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {showLogin ? chatgpt.notice : error}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => requestLeave(onClose)}
          >
            取消
          </Button>
          {showLogin ? (
            <Button
              type="button"
              disabled={busy || !chatgpt.enabled || chatgpt.pending}
              onClick={() =>
                requestLeave(() => {
                  setDraft(initial)
                  setEndpointPreset('custom')
                  void chatgpt.onLogin()
                })
              }
            >
              {operation === 'login' ? '正在连接…' : 'Continue with ChatGPT'}
            </Button>
          ) : (
            <Button type="submit" disabled={busy}>
              {operation === 'save' ? '正在保存…' : '保存连接'}
            </Button>
          )}
        </div>
      </form>
    </dialog>
  )
}
