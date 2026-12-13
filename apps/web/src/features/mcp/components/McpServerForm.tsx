import { useLayoutEffect, useState } from 'react'
import { replaceEqualDeep } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import {
  httpConstraints,
  type McpApprovalPolicy,
  type McpServerView,
  type SaveMcpServerRequest,
} from '@/api'
import {
  BusyLabel,
  Button,
  Checkbox,
  CollectionHeader,
  CollectionSection,
  FormField,
  InlineStatus,
  Input,
  Label,
  PaneBody,
  PaneFooter,
  RadioCardGroup,
  RadioCardItem,
  SecretKeyValueEditor,
  SegmentedControl,
  SettingRows,
  Textarea,
  type SegmentedControlOption,
} from '@/components'
import { isPrimaryShortcut, useScrollMemory, type ScrollPositions } from '@/lib'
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

export function McpServerForm({
  existing,
  stdioEnabled,
  busy,
  saving,
  statusNotice,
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
  statusNotice?: McpNotice | null
  scrollPositions: ScrollPositions
  scrollKey: string
  onSave: (request: SaveMcpServerRequest) => Promise<void>
  onDelete?: (() => void) | undefined
  onCancel?: (() => void) | undefined
  onDirtyChange: (dirty: boolean) => void
}) {
  const isNew = !existing
  const [initial] = useState(() => initialMcpFormDraft(existing))
  const [draft, setDraft] = useState(initial)
  const [fieldErrors, setFieldErrors] = useState<McpFieldErrors>({})
  const [error, setError] = useState('')
  const scroll = useScrollMemory<HTMLDivElement>(scrollPositions, scrollKey)

  const dirty = replaceEqualDeep(initial, draft) !== initial
  const isHttp = draft.transportType === 'http'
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

  function resetDraft() {
    setDraft(initial)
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
          draft: existing ? { ...draft, enabled: existing.enabled } : draft,
          existing,
          parsedArgs: validation.parsedArgs,
          parsedSecrets: validation.parsedSecrets,
        }),
      )
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '保存失败，请重试。')
    }
  }

  const transportOptions: readonly SegmentedControlOption<'http' | 'stdio'>[] = [
    { value: 'http', label: 'Streamable HTTP' },
    {
      value: 'stdio',
      label: '本地 Stdio',
      disabled: !stdioEnabled,
      title: !stdioEnabled ? '当前服务已禁用本地 Stdio MCP' : undefined,
    },
  ]

  const footerNotice: McpNotice | null = error
    ? { text: error, kind: 'error' }
    : statusNotice
      ? statusNotice
      : dirty
        ? { text: '未保存更改', kind: 'neutral' }
        : null

  return (
    <form
      id="setting-mcp-form"
      tabIndex={-1}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      noValidate
      onKeyDown={(event) => {
        if (!isPrimaryShortcut(event.nativeEvent, 's')) return
        event.preventDefault()
        if (!busy && (isNew || dirty)) void submit()
      }}
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void submit()
      }}
    >
      <PaneBody scrollFade {...scroll}>
        <fieldset disabled={busy} className="grid min-w-0 gap-5">
          <CollectionSection aria-label="连接方式与目标">
            <CollectionHeader title="连接方式与目标" />
            <SettingRows>
              <FormField
                label="传输方式"
                hint={!stdioEnabled ? '当前服务已禁用本地 Stdio MCP，仅支持 HTTP。' : undefined}
              >
                <SegmentedControl
                  aria-label="MCP 传输方式"
                  value={draft.transportType}
                  options={transportOptions}
                  onChange={selectTransport}
                />
              </FormField>

              <FormField
                label="名称"
                htmlFor="setting-mcp-name"
                error={fieldErrors.name}
                errorId="mcp-name-error"
              >
                <Input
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
              </FormField>

              <FormField
                label="说明"
                htmlFor="setting-mcp-description"
                error={fieldErrors.description}
                errorId="mcp-description-error"
              >
                <Input
                  id="setting-mcp-description"
                  maxLength={httpConstraints.SaveMcpServerRequest.description['x-utf16-maxLength']}
                  value={draft.description}
                  onChange={(event) => update({ description: event.target.value })}
                  placeholder="选填，便于在会话中辨识用途"
                  autoComplete="off"
                  aria-invalid={Boolean(fieldErrors.description)}
                  aria-describedby={fieldErrors.description ? 'mcp-description-error' : undefined}
                />
              </FormField>

              {isHttp ? (
                <FormField
                  label="HTTP 地址"
                  htmlFor="setting-mcp-url"
                  hint="支持 Streamable HTTP 协议的 http/https 端点。"
                  error={fieldErrors.url}
                  errorId="mcp-url-error"
                >
                  <Input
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
                </FormField>
              ) : (
                <>
                  <FormField
                    label="启动命令"
                    htmlFor="setting-mcp-command"
                    error={fieldErrors.command}
                    errorId="mcp-command-error"
                  >
                    <Input
                      id="setting-mcp-command"
                      required
                      maxLength={
                        httpConstraints.McpStdioTransportInput.command['x-utf16-maxLength']
                      }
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
                  </FormField>

                  <FormField
                    label="启动参数"
                    htmlFor="setting-mcp-args"
                    labelAlign="inset"
                    hint="每行一个参数，直接按数组传递给子进程，不经 shell 拆分引号。"
                    error={fieldErrors.args}
                    errorId="mcp-args-error"
                  >
                    <Textarea
                      id="setting-mcp-args"
                      className="font-mono"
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
                  </FormField>

                  <FormField
                    label="工作目录"
                    htmlFor="setting-mcp-cwd"
                    error={fieldErrors.cwd}
                    errorId="mcp-cwd-error"
                  >
                    <Input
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
                  </FormField>
                </>
              )}
            </SettingRows>
          </CollectionSection>

          <CollectionSection aria-label="凭据与运行策略">
            <CollectionHeader title="凭据与运行策略" />
            <SettingRows>
              <FormField
                label={isHttp ? '自定义请求头' : '环境变量'}
                hint={
                  isHttp
                    ? '按原文作为 HTTP 请求头发送并加密/受保护存储；禁止 Host、Content-Length 等保留头。'
                    : '仅向该 Stdio 子进程注入此处声明的字面量，不继承宿主机 API Key 或访问令牌。'
                }
                error={fieldErrors.secrets}
                errorId="mcp-secrets-error"
                persistentHintId="mcp-secrets-hint"
                labelAlign={
                  storedSecretKeys.length
                    ? 'inset'
                    : draft.secretEntries.length
                      ? 'control'
                      : 'compact'
                }
              >
                <SecretKeyValueEditor
                  id="setting-mcp-secrets"
                  hintId="mcp-secrets-hint"
                  errorId="mcp-secrets-error"
                  kind={isHttp ? 'headers' : 'env'}
                  entries={draft.secretEntries}
                  storedKeys={storedSecretKeys}
                  clearSecrets={draft.clearSecrets}
                  disabled={busy}
                  error={fieldErrors.secrets}
                  onChangeEntries={(secretEntries) => update({ secretEntries })}
                  onChangeClear={(clearSecrets) => update({ clearSecrets })}
                />
              </FormField>

              <FormField label="审批策略" labelAlign="inset" controlAs="fieldset" legend="审批策略">
                <RadioCardGroup
                  aria-label="审批策略"
                  disabled={busy}
                  value={draft.approvalPolicy}
                  onValueChange={(next) => update({ approvalPolicy: next as McpApprovalPolicy })}
                >
                  {mcpApprovalPolicyOptions.map((option) => (
                    <RadioCardItem
                      key={option.value}
                      value={option.value}
                      title={option.label}
                      description={option.description}
                      checked={draft.approvalPolicy === option.value}
                      tone={option.tone === 'warning' ? 'warning' : 'default'}
                    />
                  ))}
                </RadioCardGroup>
              </FormField>

              <FormField
                label="单次超时（秒）"
                htmlFor="setting-mcp-timeout"
                hint="范围 1–300 秒，默认 60 秒。"
                error={fieldErrors.timeout}
                errorId="mcp-timeout-error"
              >
                <Input
                  id="setting-mcp-timeout"
                  type="number"
                  className="w-32 tabular-nums max-[680px]:w-full"
                  min={httpConstraints.SaveMcpServerRequest.timeoutSeconds.minimum}
                  max={httpConstraints.SaveMcpServerRequest.timeoutSeconds.maximum}
                  step={1}
                  required
                  value={Number.isNaN(draft.timeoutSeconds) ? '' : draft.timeoutSeconds}
                  onChange={(event) => update({ timeoutSeconds: event.target.valueAsNumber })}
                  aria-invalid={Boolean(fieldErrors.timeout)}
                  aria-describedby={fieldErrors.timeout ? 'mcp-timeout-error' : undefined}
                />
              </FormField>

              {isNew ? (
                <FormField label="启用状态" labelAlign="text">
                  <Label className="cursor-pointer leading-5 font-normal text-muted-foreground">
                    <Checkbox
                      checked={draft.enabled}
                      disabled={busy}
                      onCheckedChange={(checked) => update({ enabled: checked })}
                    />
                    启用该 MCP 服务器
                  </Label>
                </FormField>
              ) : null}
            </SettingRows>
          </CollectionSection>
        </fieldset>
      </PaneBody>

      <PaneFooter>
        {!isNew && onDelete ? (
          <Button
            variant="ghost"
            size="sm"
            className="me-auto text-destructive-text hover:text-destructive-text"
            disabled={busy}
            aria-label="删除 MCP 服务器"
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" />
            <span>删除服务器</span>
          </Button>
        ) : null}

        {footerNotice ? (
          <InlineStatus id="mcp-form-status" kind={footerNotice.kind}>
            {footerNotice.text}
          </InlineStatus>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          {isNew ? (
            onCancel ? (
              <Button variant="outline" size="sm" disabled={saving} onClick={onCancel}>
                取消
              </Button>
            ) : null
          ) : (
            <Button variant="outline" size="sm" disabled={saving || !dirty} onClick={resetDraft}>
              还原
            </Button>
          )}
          <Button type="submit" size="sm" disabled={busy || (!isNew && !dirty)} aria-busy={saving}>
            <BusyLabel busy={saving} idle={isNew ? '保存服务器' : '保存更改'} pending="保存中…" />
          </Button>
        </div>
      </PaneFooter>
    </form>
  )
}
