import { useState } from 'react'
import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components'
import { newSecretEntry, type SecretEntryDraft } from '../form'

export function SecretKeyValueEditor({
  kind,
  entries,
  storedKeys,
  clearSecrets,
  disabled,
  error,
  onChangeEntries,
  onChangeClear,
}: {
  kind: 'headers' | 'env'
  entries: readonly SecretEntryDraft[]
  storedKeys: readonly string[]
  clearSecrets: boolean
  disabled: boolean
  error?: string | undefined
  onChangeEntries: (next: SecretEntryDraft[]) => void
  onChangeClear: (clear: boolean) => void
}) {
  const [visibleIds, setVisibleIds] = useState<ReadonlySet<string>>(() => new Set())
  const isHeaders = kind === 'headers'
  const label = isHeaders ? '自定义请求头' : '环境变量'
  const keyPlaceholder = isHeaders ? 'Authorization' : 'API_TOKEN'
  const valuePlaceholder = isHeaders ? 'Bearer ...' : '字面量值'
  const addLabel = isHeaders ? '添加请求头' : '添加环境变量'
  const hasStored = storedKeys.length > 0

  function toggleVisible(id: string) {
    setVisibleIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div id="setting-mcp-secrets" tabIndex={-1} className="mcp-secret-editor">
      {hasStored ? (
        <div className="mcp-secret-stored">
          <span>
            已保存 {storedKeys.length} 项{label}
            （读取时不回显明文；留空保持不变，填写新条目将整体替换）：
          </span>
          <div className="mcp-secret-keys">
            {storedKeys.map((name) => (
              <code key={name} className="mcp-secret-key-pill">
                {name}
              </code>
            ))}
          </div>
          <label className="connection-checkbox">
            <input
              type="checkbox"
              checked={clearSecrets}
              disabled={disabled}
              onChange={(event) => {
                onChangeClear(event.target.checked)
                if (event.target.checked) onChangeEntries([])
              }}
            />
            清除已保存{label}
          </label>
        </div>
      ) : null}

      {!clearSecrets ? (
        <>
          {entries.length > 0 ? (
            <div className="mcp-secret-rows">
              {entries.map((entry, index) => {
                const visible = visibleIds.has(entry.id)
                return (
                  <div key={entry.id} className="mcp-secret-row">
                    <input
                      aria-label={`${label}名称 ${index + 1}`}
                      value={entry.key}
                      disabled={disabled}
                      placeholder={keyPlaceholder}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? 'mcp-secrets-error' : undefined}
                      onChange={(event) =>
                        onChangeEntries(
                          entries.map((item) =>
                            item.id === entry.id ? { ...item, key: event.target.value } : item,
                          ),
                        )
                      }
                    />
                    <div className="password-field">
                      <input
                        aria-label={`${label}值 ${index + 1}`}
                        type={visible ? 'text' : 'password'}
                        value={entry.value}
                        disabled={disabled}
                        placeholder={valuePlaceholder}
                        autoComplete="new-password"
                        spellCheck={false}
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? 'mcp-secrets-error' : undefined}
                        onChange={(event) =>
                          onChangeEntries(
                            entries.map((item) =>
                              item.id === entry.id ? { ...item, value: event.target.value } : item,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        className="icon-button"
                        disabled={disabled}
                        aria-pressed={visible}
                        aria-label={
                          visible ? `隐藏${label}值 ${index + 1}` : `显示${label}值 ${index + 1}`
                        }
                        title={visible ? '隐藏值' : '显示值'}
                        onClick={() => toggleVisible(entry.id)}
                      >
                        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      disabled={disabled}
                      aria-label={`移除${label} ${index + 1}`}
                      title="移除"
                      onClick={() =>
                        onChangeEntries(entries.filter((item) => item.id !== entry.id))
                      }
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </div>
                )
              })}
            </div>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mcp-secret-add"
            disabled={disabled}
            onClick={() => onChangeEntries([...entries, newSecretEntry()])}
          >
            <Plus aria-hidden="true" />
            {addLabel}
          </Button>
        </>
      ) : null}

      <small className="field-hint">
        {isHeaders
          ? '按原文作为 HTTP 请求头发送并加密/受保护存储；禁止 Host、Content-Length 等保留头。'
          : '仅向该 Stdio 子进程注入此处声明的字面量，不继承宿主机 API Key 或访问令牌。'}
      </small>
      {error ? (
        <span className="field-error" id="mcp-secrets-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  )
}
