import { useLayoutEffect, useState } from 'react'
import { replaceEqualDeep } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { httpConstraints, type McpServerView, type SaveMcpServerRequest } from '@/api'
import { Button } from '@/components'
import { useScrollMemory, type ScrollPositions } from '@/lib'
import {
  buildSaveMcpServerRequest,
  initialMcpFormDraft,
  mcpApprovalPolicyOptions,
  mcpFieldIds,
  validateMcpForm,
  type McpFieldErrors,
  type McpFormDraft,
  type McpNotice,
} from '../form'
import { SecretKeyValueEditor } from './SecretKeyValueEditor'

export function McpServerForm({
  existing,
  stdioEnabled,
  busy,
  saving,
  scrollPositions,
  scrollKey,
  onSave,
  onDelete,
  onCancel,
  onDirtyChange,
}: {
  existing: McpServerView | null
  stdioEnabled: boolean
  busy: boolean
  saving: boolean
  scrollPositions: ScrollPositions
  scrollKey: string
  onSave: (request: SaveMcpServerRequest) => Promise<void>
  onDelete?: (() => void) | undefined
  onCancel: () => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const isNew = !existing
  const [initial] = useState(() => initialMcpFormDraft(existing))
  const [draft, setDraft] = useState(initial)
  const [fieldErrors, setFieldErrors] = useState<McpFieldErrors>({})
  const [error, setError] = useState('')
  const scroll = useScrollMemory<HTMLDivElement>(scrollPositions, scrollKey)

  const dirty = replaceEqualDeep(initial, draft) !== initial
  const sameTransport = existing?.transport.type === draft.transportType
  const storedSecretKeys =
    sameTransport && existing
      ? existing.transport.type === 'http'
        ? existing.transport.headerNames
        : existing.transport.envKeys
      : []

  useLayoutEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  function update(patch: Partial<McpFormDraft>) {
    setDraft((current) => ({ ...current, ...patch }))
    setFieldErrors({})
    setError('')
  }

  function selectTransport(next: 'http' | 'stdio') {
    if (next === draft.transportType) return
    if (next === 'stdio' && !stdioEnabled) return
    update({
      transportType: next,
      secretEntries: [],
      clearSecrets: false,
    })
  }

  async function submit(): Promise<void> {
    setError('')
    const validation = validateMcpForm(draft, { stdioEnabled })
    if (!validation.ok) {
      setFieldErrors(validation.errors)
      requestAnimationFrame(() =>
        document.getElementById(mcpFieldIds[validation.firstField])?.focus(),
      )
      return
    }
    setFieldErrors({})
    try {
      await onSave(
        buildSaveMcpServerRequest({
          draft,
          existing,
          parsedArgs: validation.parsedArgs,
          parsedSecrets: validation.parsedSecrets,
        }),
      )
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '保存失败，请重试。')
    }
  }

  const footerNotice: McpNotice | null = error
    ? { text: error, kind: 'error' }
    : dirty
      ? { text: '未保存更改', kind: 'neutral' }
      : null

  return (
    <form
      id="setting-mcp-form"
      tabIndex={-1}
      className="connection-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void submit()
      }}
    >
      <div className="connection-pane" {...scroll}>
        <fieldset disabled={busy} className="connection-fields">
          <div className="settings-row connection-field">
            <span className="settings-row-label">传输方式</span>
            <div className="field-control">
              <div className="segmented-control" role="group" aria-label="MCP 传输方式">
                <button
                  type="button"
                  aria-pressed={draft.transportType === 'http'}
                  onClick={() => selectTransport('http')}
                >
                  Streamable HTTP
                </button>
                <button
                  type="button"
                  aria-pressed={draft.transportType === 'stdio'}
                  disabled={!stdioEnabled}
                  title={!stdioEnabled ? '当前服务已禁用本地 Stdio MCP' : undefined}
                  onClick={() => selectTransport('stdio')}
                >
                  本地 Stdio
                </button>
              </div>
              {!stdioEnabled ? (
                <small className="field-hint">当前服务已禁用本地 Stdio MCP，仅支持 HTTP。</small>
              ) : null}
            </div>
          </div>

          <div className="settings-row connection-field">
            <label className="settings-row-label" htmlFor="setting-mcp-name">
              名称
            </label>
            <div className="field-control">
              <input
                id="setting-mcp-name"
                required
                maxLength={httpConstraints.SaveMcpServerRequest.name['x-trimmed-utf16-maxLength']}
                value={draft.name}
                onChange={(event) => update({ name: event.target.value })}
                placeholder="例如：项目文档、GitHub 或本地工具"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? 'mcp-name-error' : undefined}
              />
            </div>
            {fieldErrors.name ? (
              <span className="field-error" id="mcp-name-error" role="alert">
                {fieldErrors.name}
              </span>
            ) : null}
          </div>

          <div className="settings-row connection-field">
            <label className="settings-row-label" htmlFor="setting-mcp-description">
              说明
            </label>
            <div className="field-control">
              <input
                id="setting-mcp-description"
                maxLength={httpConstraints.SaveMcpServerRequest.description['x-utf16-maxLength']}
                value={draft.description}
                onChange={(event) => update({ description: event.target.value })}
                placeholder="选填，便于在会话中辨识用途"
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.description)}
                aria-describedby={fieldErrors.description ? 'mcp-description-error' : undefined}
              />
            </div>
            {fieldErrors.description ? (
              <span className="field-error" id="mcp-description-error" role="alert">
                {fieldErrors.description}
              </span>
            ) : null}
          </div>

          {draft.transportType === 'http' ? (
            <>
              <div className="settings-row connection-field">
                <label className="settings-row-label" htmlFor="setting-mcp-url">
                  HTTP 地址
                </label>
                <div className="field-control">
                  <input
                    id="setting-mcp-url"
                    type="url"
                    required
                    maxLength={httpConstraints.McpHttpTransportInput.url['x-utf16-maxLength']}
                    value={draft.url}
                    onChange={(event) => update({ url: event.target.value })}
                    placeholder="https://mcp.example.com/mcp"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={Boolean(fieldErrors.url)}
                    aria-describedby={fieldErrors.url ? 'mcp-url-error' : undefined}
                  />
                  <small className="field-hint">
                    支持 Streamable HTTP 协议的 http/https 端点。
                  </small>
                </div>
                {fieldErrors.url ? (
                  <span className="field-error" id="mcp-url-error" role="alert">
                    {fieldErrors.url}
                  </span>
                ) : null}
              </div>

              <div className="settings-row connection-field">
                <span className="settings-row-label">自定义请求头</span>
                <div className="field-control">
                  <SecretKeyValueEditor
                    kind="headers"
                    entries={draft.secretEntries}
                    storedKeys={storedSecretKeys}
                    clearSecrets={draft.clearSecrets}
                    disabled={busy}
                    error={fieldErrors.secrets}
                    onChangeEntries={(secretEntries) => update({ secretEntries })}
                    onChangeClear={(clearSecrets) => update({ clearSecrets })}
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="settings-row connection-field">
                <label className="settings-row-label" htmlFor="setting-mcp-command">
                  启动命令
                </label>
                <div className="field-control">
                  <input
                    id="setting-mcp-command"
                    required
                    maxLength={httpConstraints.McpStdioTransportInput.command['x-utf16-maxLength']}
                    value={draft.command}
                    onChange={(event) => update({ command: event.target.value })}
                    placeholder="例如：npx、uvx 或 node"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={Boolean(fieldErrors.command)}
                    aria-describedby={fieldErrors.command ? 'mcp-command-error' : undefined}
                  />
                </div>
                {fieldErrors.command ? (
                  <span className="field-error" id="mcp-command-error" role="alert">
                    {fieldErrors.command}
                  </span>
                ) : null}
              </div>

              <div className="settings-row connection-field">
                <label className="settings-row-label" htmlFor="setting-mcp-args">
                  启动参数
                </label>
                <div className="field-control">
                  <textarea
                    id="setting-mcp-args"
                    rows={3}
                    value={draft.argsText}
                    onChange={(event) => update({ argsText: event.target.value })}
                    placeholder={'-y\n@modelcontextprotocol/server-filesystem\nE:\\docs'}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={Boolean(fieldErrors.args)}
                    aria-describedby={fieldErrors.args ? 'mcp-args-error' : undefined}
                  />
                  <small className="field-hint">
                    每行一个参数，直接按数组传递给子进程，不经 shell 拆分引号。
                  </small>
                </div>
                {fieldErrors.args ? (
                  <span className="field-error" id="mcp-args-error" role="alert">
                    {fieldErrors.args}
                  </span>
                ) : null}
              </div>

              <div className="settings-row connection-field">
                <label className="settings-row-label" htmlFor="setting-mcp-cwd">
                  工作目录
                </label>
                <div className="field-control">
                  <input
                    id="setting-mcp-cwd"
                    maxLength={httpConstraints.McpStdioTransportInput.cwd['x-utf16-maxLength']}
                    value={draft.cwd}
                    onChange={(event) => update({ cwd: event.target.value })}
                    placeholder="选填，留空使用默认隔离目录"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={Boolean(fieldErrors.cwd)}
                    aria-describedby={fieldErrors.cwd ? 'mcp-cwd-error' : undefined}
                  />
                </div>
                {fieldErrors.cwd ? (
                  <span className="field-error" id="mcp-cwd-error" role="alert">
                    {fieldErrors.cwd}
                  </span>
                ) : null}
              </div>

              <div className="settings-row connection-field">
                <span className="settings-row-label">环境变量</span>
                <div className="field-control">
                  <SecretKeyValueEditor
                    kind="env"
                    entries={draft.secretEntries}
                    storedKeys={storedSecretKeys}
                    clearSecrets={draft.clearSecrets}
                    disabled={busy}
                    error={fieldErrors.secrets}
                    onChangeEntries={(secretEntries) => update({ secretEntries })}
                    onChangeClear={(clearSecrets) => update({ clearSecrets })}
                  />
                </div>
              </div>
            </>
          )}

          <div className="settings-row connection-field">
            <span className="settings-row-label">审批策略</span>
            <fieldset className="field-control">
              <legend className="sr-only">审批策略</legend>
              <div className="mcp-policy-options">
                {mcpApprovalPolicyOptions.map((option) => {
                  const selected = draft.approvalPolicy === option.value
                  return (
                    <label
                      key={option.value}
                      className="mcp-policy-option"
                      data-selected={selected || undefined}
                      data-tone={option.tone}
                    >
                      <input
                        type="radio"
                        name="mcp-approval-policy"
                        value={option.value}
                        checked={selected}
                        onChange={() => update({ approvalPolicy: option.value })}
                      />
                      <span className="mcp-policy-copy">
                        <span className="mcp-policy-title">{option.label}</span>
                        <span className="mcp-policy-desc">{option.description}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          </div>

          <div className="settings-row connection-field">
            <label className="settings-row-label" htmlFor="setting-mcp-timeout">
              单次超时（秒）
            </label>
            <div className="field-control">
              <input
                id="setting-mcp-timeout"
                type="number"
                min={httpConstraints.SaveMcpServerRequest.timeoutSeconds.minimum}
                max={httpConstraints.SaveMcpServerRequest.timeoutSeconds.maximum}
                step={1}
                required
                value={Number.isNaN(draft.timeoutSeconds) ? '' : draft.timeoutSeconds}
                onChange={(event) => update({ timeoutSeconds: event.target.valueAsNumber })}
                aria-invalid={Boolean(fieldErrors.timeout)}
                aria-describedby={fieldErrors.timeout ? 'mcp-timeout-error' : undefined}
              />
              <small className="field-hint">范围 1–300 秒，默认 60 秒。</small>
            </div>
            {fieldErrors.timeout ? (
              <span className="field-error" id="mcp-timeout-error" role="alert">
                {fieldErrors.timeout}
              </span>
            ) : null}
          </div>

          <div className="settings-row connection-field">
            <span className="settings-row-label">启用状态</span>
            <div className="field-control">
              <label className="connection-checkbox">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(event) => update({ enabled: event.target.checked })}
                />
                启用该 MCP 服务器
              </label>
            </div>
          </div>
        </fieldset>
      </div>

      <div className="settings-footer form-footer">
        {!isNew && onDelete ? (
          <Button
            variant="ghost"
            size="sm"
            className="provider-delete-action"
            disabled={busy}
            aria-label="删除 MCP 服务器"
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" />
            <span>删除服务器</span>
          </Button>
        ) : null}

        {footerNotice ? (
          <p
            id="mcp-form-status"
            className="inline-status"
            data-kind={footerNotice.kind}
            role={footerNotice.kind === 'error' ? 'alert' : 'status'}
          >
            {footerNotice.text}
          </p>
        ) : null}

        <div className="form-actions">
          <Button variant="outline" size="sm" disabled={saving} onClick={onCancel}>
            取消
          </Button>
          <Button type="submit" size="sm" disabled={busy || (!isNew && !dirty)} aria-busy={saving}>
            <span className="settings-action-label">
              <span aria-hidden={saving}>{isNew ? '保存服务器' : '保存更改'}</span>
              <span aria-hidden={!saving}>保存中…</span>
            </span>
          </Button>
        </div>
      </div>
    </form>
  )
}
