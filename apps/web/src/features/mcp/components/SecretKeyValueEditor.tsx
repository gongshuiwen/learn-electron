import { Plus, Trash2 } from 'lucide-react'
import {
  Badge,
  Button,
  Checkbox,
  CheckboxLabel,
  iconButtonVariants,
  Input,
  PasswordInput,
} from '@/components'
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
  const isHeaders = kind === 'headers'
  const label = isHeaders ? '自定义请求头' : '环境变量'
  const keyPlaceholder = isHeaders ? 'Authorization' : 'API_TOKEN'
  const valuePlaceholder = isHeaders ? 'Bearer ...' : '字面量值'
  const addLabel = isHeaders ? '添加请求头' : '添加环境变量'
  const hasStored = storedKeys.length > 0

  return (
    <div id="setting-mcp-secrets" tabIndex={-1} className="grid min-w-0 gap-2">
      {hasStored ? (
        <div className="grid gap-1.5 rounded-lg border border-border bg-accent px-2.5 py-2 text-xs leading-[1.45] text-muted-foreground">
          <span>
            已保存 {storedKeys.length} 项{label}
            （读取时不回显明文；留空保持不变，填写新条目将整体替换）：
          </span>
          <div className="flex flex-wrap gap-1">
            {storedKeys.map((name) => (
              <Badge key={name} variant="outline" className="font-mono">
                {name}
              </Badge>
            ))}
          </div>
          <CheckboxLabel>
            <Checkbox
              checked={clearSecrets}
              disabled={disabled}
              onCheckedChange={(checked) => {
                onChangeClear(checked)
                if (checked) onChangeEntries([])
              }}
            />
            清除已保存{label}
          </CheckboxLabel>
        </div>
      ) : null}

      {!clearSecrets ? (
        <>
          {entries.length > 0 ? (
            <div className="grid gap-1.5">
              {entries.map((entry, index) => (
                <div
                  key={entry.id}
                  className="grid min-w-0 grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)_auto] items-center gap-1.5 max-[680px]:grid-cols-[minmax(0,1fr)_auto] max-[680px]:[&>:first-child]:col-span-full"
                >
                  <Input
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
                  <PasswordInput
                    aria-label={`${label}值 ${index + 1}`}
                    showLabel={`显示${label}值 ${index + 1}`}
                    hideLabel={`隐藏${label}值 ${index + 1}`}
                    showTitle="显示值"
                    hideTitle="隐藏值"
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
                    className={iconButtonVariants({ size: 'sm' })}
                    disabled={disabled}
                    aria-label={`移除${label} ${index + 1}`}
                    title="移除"
                    onClick={() => onChangeEntries(entries.filter((item) => item.id !== entry.id))}
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="justify-self-start"
            disabled={disabled}
            onClick={() => onChangeEntries([...entries, newSecretEntry()])}
          >
            <Plus aria-hidden="true" />
            {addLabel}
          </Button>
        </>
      ) : null}

      <small className="text-xs leading-4 text-muted-foreground">
        {isHeaders
          ? '按原文作为 HTTP 请求头发送并加密/受保护存储；禁止 Host、Content-Length 等保留头。'
          : '仅向该 Stdio 子进程注入此处声明的字面量，不继承宿主机 API Key 或访问令牌。'}
      </small>
      {error ? (
        <span
          className="col-[-2/-1] leading-5 text-destructive-text wrap-anywhere"
          id="mcp-secrets-error"
          role="alert"
        >
          {error}
        </span>
      ) : null}
    </div>
  )
}
