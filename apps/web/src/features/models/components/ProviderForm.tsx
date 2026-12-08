import { useEffect, useLayoutEffect, useState } from 'react'
import { replaceEqualDeep } from '@tanstack/react-query'
import { Eye, EyeOff, Trash2 } from 'lucide-react'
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
import { ProviderAdvancedFields } from './ProviderAdvancedFields'
import type { InlineNotice } from './SourceDetail'

export type ProviderFormMode = EndpointInstanceView | string

function presetInitialDraft(presetId: string): ProviderFormDraft {
  const base = initialProviderFormDraft(null)
  const preset = providerPresets.find((item) => item.id === presetId)
  if (!preset || preset.id === 'custom') return base
  return {
    ...base,
    vendor: preset.id,
    name: preset.name,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    authentication: preset.authentication,
  }
}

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
  onDelete,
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
  onDelete?: (() => void) | undefined
  onCancel?: (() => void) | undefined
  focusTarget: string | null
  onDirtyChange: (dirty: boolean) => void
  advancedOpen: boolean
  onAdvancedOpenChange: (open: boolean) => void
}) {
  const connection = typeof mode === 'object' ? mode : null
  const isNew = !connection
  const initialPreset = typeof mode === 'string' ? mode : 'custom'
  const [showLogin, setShowLogin] = useState(initialPreset === 'chatgpt')
  const [endpointPreset, setEndpointPreset] = useState(
    initialPreset === 'chatgpt' ? 'custom' : initialPreset,
  )
  const [initial] = useState(() =>
    connection ? initialProviderFormDraft(connection) : presetInitialDraft(endpointPreset),
  )
  const [draft, setDraft] = useState(initial)
  const [showKey, setShowKey] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<ProviderFieldErrors>({})
  const [error, setError] = useState('')
  const scroll = useScrollMemory<HTMLDivElement>(scrollPositions, scrollKey)
  const { name, protocol, baseUrl, authentication, apiKey, clearKey, initialModelId } = draft
  const dirty = !showLogin && replaceEqualDeep(initial, draft) !== initial
  const supportsNoAuth = Boolean(
    adapters.find(({ id }) => id === protocol)?.authentication.includes('none'),
  )
  const missingKey = Boolean(
    connection && connection.authentication === 'api-key' && !connection.hasCredential,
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
    const preset = providerPresets.find((item) => item.id === id)
    if (!preset) return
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
      if (validation.firstField === 'headers') {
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
          {missingKey ? (
            <p className="source-inline-banner" data-kind="warn" role="status">
              该来源尚未配置 API Key，保存密钥后将自动拉取可用模型目录。
            </p>
          ) : null}

          {isNew ? (
            <div className="preset-picker" role="group" aria-label="提供商预设">
              <button
                type="button"
                className="preset-pill"
                aria-pressed={showLogin}
                onClick={() => selectPreset('chatgpt')}
              >
                ChatGPT 订阅
                <span className="weight-reserve" aria-hidden="true" data-label="ChatGPT 订阅" />
              </button>
              {providerPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="preset-pill"
                  aria-pressed={!showLogin && endpointPreset === preset.id}
                  onClick={() => selectPreset(preset.id)}
                >
                  {preset.name}
                  <span className="weight-reserve" aria-hidden="true" data-label={preset.name} />
                </button>
              ))}
            </div>
          ) : null}

          {showLogin ? (
            <div className="chatgpt-inline-note">
              <p>通过系统浏览器授权 ChatGPT 账号，可用模型取决于账号的计划权限。</p>
              <p>使用 OpenAI API Key 时，请选择 OpenAI 预设。凭据仅保存在本机数据目录中。</p>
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
                    <small className="field-hint">更换地址或协议请添加新的来源实例。</small>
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
                        autoFocus={missingKey}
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

              {isNew ? (
                <div className="settings-row connection-field">
                  <label className="settings-row-label" htmlFor="setting-initial-model-id">
                    初始模型 ID
                  </label>
                  <div className="field-control">
                    <input
                      id="setting-initial-model-id"
                      aria-label="初始模型 ID"
                      maxLength={httpConstraints.ModelRef.modelId['x-utf16-maxLength']}
                      value={initialModelId}
                      onChange={(event) => update({ initialModelId: event.target.value })}
                      placeholder="选填，保存后也可获取或手动添加"
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={Boolean(fieldErrors.initialModelId)}
                      aria-describedby={
                        fieldErrors.initialModelId ? 'initial-model-error' : undefined
                      }
                    />
                  </div>
                  {fieldErrors.initialModelId ? (
                    <span className="field-error" id="initial-model-error" role="alert">
                      {fieldErrors.initialModelId}
                    </span>
                  ) : null}
                </div>
              ) : null}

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
        {!isNew && onDelete ? (
          <Button
            variant="ghost"
            size="sm"
            className="provider-delete-action"
            disabled={busy}
            aria-label="删除连接"
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" />
            <span>删除来源</span>
          </Button>
        ) : null}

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
          {onCancel ? (
            <Button variant="outline" size="sm" disabled={operation !== null} onClick={onCancel}>
              取消
            </Button>
          ) : null}
          {showLogin ? (
            <Button
              size="sm"
              disabled={busy || !chatgpt.enabled || chatgpt.pending}
              aria-busy={operation === 'login'}
              onClick={() => void chatgpt.onLogin()}
            >
              {operation === 'login' ? '正在连接…' : 'Continue with ChatGPT'}
            </Button>
          ) : (
            <Button
              type="submit"
              size="sm"
              disabled={busy || (!isNew && !dirty)}
              aria-busy={operation === 'save'}
            >
              <span className="settings-action-label">
                <span aria-hidden={operation === 'save'}>{isNew ? '保存连接' : '保存更改'}</span>
                <span aria-hidden={operation !== 'save'}>保存中…</span>
              </span>
            </Button>
          )}
        </div>
      </div>
    </form>
  )
}
