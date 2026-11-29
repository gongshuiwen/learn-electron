import { useEffect, useLayoutEffect, useState } from 'react'
import { replaceEqualDeep } from '@tanstack/react-query'
import { Eye, EyeOff, Zap } from 'lucide-react'
import {
  httpConstraints,
  type EndpointInstanceView,
  type ModelAdapterView,
  type Protocol,
  type SaveProviderRequest,
} from '@/api'
import { Button, Select } from '@/components'
import { revealElement, useScrollMemory, type ScrollPositions } from '@/lib'
import {
  buildSaveProviderRequest,
  initialProviderFormDraft,
  providerFieldIds,
  validateProviderForm,
  type ProviderFieldErrors,
  type ProviderFormDraft,
} from '../connection-form'
import { providerPresets } from '../presets'
import type { InlineNotice } from './ModelCatalog'
import { ProviderAdvancedFields } from './ProviderAdvancedFields'

export type ProviderFormMode = EndpointInstanceView | 'custom' | 'chatgpt'

export function ProviderForm({
  mode,
  adapters,
  busy,
  operation,
  statusNotice,
  scrollPositions,
  scrollKey,
  chatgpt,
  onSave,
  onTest,
  canTest,
  onCancel,
  focusTarget,
  onDirtyChange,
  advancedOpen,
  onAdvancedOpenChange,
}: {
  mode: ProviderFormMode
  adapters: ModelAdapterView[]
  busy: boolean
  operation: 'save' | 'login' | 'test' | null
  statusNotice?: InlineNotice | null
  scrollPositions: ScrollPositions
  scrollKey: string
  chatgpt: {
    enabled: boolean
    pending: boolean
    notice: string | null
    onLogin: () => Promise<void>
  }
  onSave: (request: SaveProviderRequest) => Promise<void>
  onTest?: (() => void) | undefined
  canTest?: boolean | undefined
  onCancel?: (() => void) | undefined
  focusTarget: string | null
  onDirtyChange: (dirty: boolean) => void
  advancedOpen: boolean
  onAdvancedOpenChange: (open: boolean) => void
}) {
  const connection = typeof mode === 'object' ? mode : null
  const isNew = !connection
  const [showLogin, setShowLogin] = useState(mode === 'chatgpt')
  const [endpointPreset, setEndpointPreset] = useState('custom')
  const [initial] = useState(() => initialProviderFormDraft(connection))
  const [draft, setDraft] = useState(initial)
  const [showKey, setShowKey] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<ProviderFieldErrors>({})
  const [error, setError] = useState('')
  const scroll = useScrollMemory<HTMLDivElement>(scrollPositions, scrollKey)
  const { name, protocol, baseUrl, authentication, apiKey, clearKey, modelIds } = draft
  const dirty = !showLogin && replaceEqualDeep(initial, draft) !== initial
  const supportsNoAuth = Boolean(
    adapters.find(({ id }) => id === protocol)?.authentication.includes('none'),
  )

  useLayoutEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  useEffect(() => {
    if (focusTarget) revealElement(focusTarget, 'setting-connection')
  }, [focusTarget])

  function update(patch: Partial<ProviderFormDraft>) {
    setDraft((current) => ({ ...current, ...patch }))
    setFieldErrors({})
    setError('')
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
    const validation = validateProviderForm(draft)
    if (!validation.ok) {
      setFieldErrors(validation.errors)
      if (
        validation.firstField === 'headers' ||
        validation.firstField === 'imageModelIds' ||
        validation.firstField === 'thinkingModelIds'
      ) {
        onAdvancedOpenChange(true)
      }
      requestAnimationFrame(() =>
        document.getElementById(providerFieldIds[validation.firstField])?.focus(),
      )
      return
    }
    setFieldErrors({})
    try {
      await onSave(
        buildSaveProviderRequest({
          draft,
          initial,
          connection,
          parsedHeaders: validation.parsedHeaders,
        }),
      )
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '保存失败，请重试。')
    }
  }

  const footerNotice: InlineNotice | null = error
    ? { text: error, kind: 'error' }
    : showLogin && chatgpt.notice
      ? { text: chatgpt.notice, kind: 'error' }
      : statusNotice
        ? statusNotice
        : dirty
          ? { text: '未保存更改', kind: 'neutral' }
          : null

  return (
    <form
      id="setting-connection"
      tabIndex={-1}
      className="connection-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy && !showLogin) void save()
      }}
    >
      <div className="connection-pane" {...scroll}>
        <fieldset disabled={busy} className="connection-fields">
          {isNew ? (
            <div className="settings-row connection-field">
              <label className="settings-row-label" htmlFor="setting-preset">
                提供商预设
              </label>
              <div className="field-control">
                <Select
                  id="setting-preset"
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
                </Select>
              </div>
            </div>
          ) : null}

          {showLogin ? (
            <div className="chatgpt-inline-note">
              <p>通过系统浏览器授权 ChatGPT 账号，可用模型取决于账号的计划权限。</p>
              <p>使用 OpenAI API Key 时，请选择 OpenAI 预设。</p>
              {!chatgpt.enabled ? <p role="status">当前运行模式不支持 ChatGPT 登录。</p> : null}
              {chatgpt.pending ? (
                <p role="status">已有 ChatGPT 授权进行中，请在对应账号中完成或取消。</p>
              ) : null}
            </div>
          ) : (
            <>
              <div className="settings-row connection-field">
                <label className="settings-row-label" htmlFor="setting-connection-name">
                  实例名称
                </label>
                <div className="field-control">
                  <input
                    id="setting-connection-name"
                    required
                    maxLength={httpConstraints.ConnectionConfigInput.name['x-utf16-maxLength']}
                    value={name}
                    onChange={(event) => update({ name: event.target.value })}
                    placeholder="提供商名称，如 OpenAI"
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? 'connection-name-error' : undefined}
                  />
                </div>
                {fieldErrors.name ? (
                  <span className="field-error" id="connection-name-error" role="alert">
                    {fieldErrors.name}
                  </span>
                ) : null}
              </div>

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
                      const methods = adapters.find(({ id }) => id === value)?.authentication ?? [
                        'api-key',
                      ]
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
                  </Select>
                </div>
              </div>

              <div className="settings-row connection-field">
                <label className="settings-row-label" htmlFor="setting-base-url">
                  API 地址
                </label>
                <div className="field-control">
                  <input
                    id="setting-base-url"
                    aria-label="API 地址"
                    type="url"
                    required
                    readOnly={Boolean(connection)}
                    value={baseUrl}
                    onChange={(event) => update({ baseUrl: event.target.value })}
                    placeholder="https://api.example.com/v1"
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={Boolean(fieldErrors.baseUrl)}
                    aria-describedby={fieldErrors.baseUrl ? 'base-url-error' : undefined}
                  />
                  {connection ? (
                    <small className="field-hint">更换地址或协议请添加新的提供商实例。</small>
                  ) : (
                    <small className="field-hint">
                      填写 API 基地址并保留版本路径，不含生成接口路径。
                    </small>
                  )}
                </div>
                {fieldErrors.baseUrl ? (
                  <span className="field-error" id="base-url-error" role="alert">
                    {fieldErrors.baseUrl}
                  </span>
                ) : null}
              </div>

              {supportsNoAuth || authentication === 'none' ? (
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
                        update({
                          authentication: event.target
                            .value as SaveProviderRequest['authentication'],
                        })
                      }
                    >
                      <option value="api-key">API Key</option>
                      {supportsNoAuth ? (
                        <option value="none">无需认证 / 自定义请求头</option>
                      ) : null}
                    </Select>
                  </div>
                </div>
              ) : null}

              {authentication === 'api-key' ? (
                <div className="settings-row connection-field">
                  <label className="settings-row-label" htmlFor="setting-api-key">
                    API Key
                  </label>
                  <div className="field-control">
                    <div className="password-field">
                      <input
                        id="setting-api-key"
                        aria-label="API Key"
                        type={showKey ? 'text' : 'password'}
                        autoComplete="new-password"
                        spellCheck={false}
                        value={apiKey}
                        onChange={(event) =>
                          update({ apiKey: event.target.value, clearKey: false })
                        }
                        placeholder={
                          connection?.hasCredential ? '已保存，留空保持不变' : '输入 API Key'
                        }
                      />
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="显示或隐藏新输入的密钥"
                        title="显示或隐藏新输入的密钥"
                        onClick={() => setShowKey((current) => !current)}
                      >
                        {showKey ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                      </button>
                    </div>
                    {connection?.hasCredential ? (
                      <label className="connection-checkbox">
                        <input
                          type="checkbox"
                          checked={clearKey}
                          onChange={(event) =>
                            update({ clearKey: event.target.checked, apiKey: '' })
                          }
                        />
                        清除已保存密钥
                      </label>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="settings-row connection-field">
                <label className="settings-row-label" htmlFor="setting-model-ids">
                  模型 ID
                </label>
                <div className="field-control">
                  <textarea
                    id="setting-model-ids"
                    aria-label="模型 ID"
                    rows={3}
                    value={modelIds}
                    onChange={(event) => update({ modelIds: event.target.value })}
                    placeholder={'每行一个模型 ID\n也可以保存后获取模型列表'}
                  />
                  <small className="field-hint">
                    可直接填写模型 ID，或保存后在「可用模型」中获取目录。
                  </small>
                </div>
              </div>

              <ProviderAdvancedFields
                draft={draft}
                connection={connection}
                fieldErrors={fieldErrors}
                open={advancedOpen}
                onOpenChange={onAdvancedOpenChange}
                onUpdate={update}
              />
            </>
          )}
        </fieldset>
      </div>

      <div className="settings-footer form-footer">
        {footerNotice ? (
          <p
            id="connection-status"
            className="inline-status"
            data-kind={footerNotice.kind}
            role={footerNotice.kind === 'error' ? 'alert' : 'status'}
          >
            {footerNotice.text}
          </p>
        ) : null}
        <div className="form-actions">
          {isNew && onCancel ? (
            <Button variant="outline" disabled={operation !== null} onClick={onCancel}>
              取消
            </Button>
          ) : null}
          {showLogin ? (
            <Button
              disabled={busy || !chatgpt.enabled || chatgpt.pending}
              aria-busy={operation === 'login'}
              onClick={() => void chatgpt.onLogin()}
            >
              {operation === 'login' ? '正在连接…' : 'Continue with ChatGPT'}
            </Button>
          ) : (
            <>
              {!isNew && onTest ? (
                <Button
                  variant="outline"
                  disabled={busy || !canTest || dirty}
                  aria-busy={operation === 'test'}
                  title={dirty ? '请先保存更改再测试连接' : '发送简短请求验证连接'}
                  onClick={onTest}
                >
                  <Zap aria-hidden="true" />
                  <span className="settings-action-label">
                    <span aria-hidden={operation === 'test'}>测试连接</span>
                    <span aria-hidden={operation !== 'test'}>测试中…</span>
                  </span>
                </Button>
              ) : null}
              <Button
                type="submit"
                disabled={busy || (!isNew && !dirty)}
                aria-busy={operation === 'save'}
              >
                <span className="settings-action-label">
                  <span aria-hidden={operation === 'save'}>{isNew ? '保存连接' : '保存更改'}</span>
                  <span aria-hidden={operation !== 'save'}>保存中…</span>
                </span>
              </Button>
            </>
          )}
        </div>
      </div>
    </form>
  )
}
