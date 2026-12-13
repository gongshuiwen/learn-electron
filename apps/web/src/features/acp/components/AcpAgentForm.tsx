import { useLayoutEffect, useState } from 'react'
import { replaceEqualDeep } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import {
  httpConstraints,
  type AcpAgentView,
  type AcpPresetKind,
  type SaveAcpAgentRequest,
} from '@/api'
import {
  BusyLabel,
  Button,
  Checkbox,
  FormField,
  InlineBanner,
  InlineStatus,
  Input,
  Label,
  PaneBody,
  PaneFooter,
  SecretKeyValueEditor,
  SegmentedControl,
  Textarea,
  type SegmentedControlOption,
} from '@/components'
import { useScrollMemory, type ScrollPositions } from '@/lib'
import {
  acpFieldIds,
  acpPresetList,
  acpTimeoutRange,
  applyAcpPreset,
  buildSaveAcpAgentRequest,
  codexQuickCommands,
  initialAcpFormDraft,
  validateAcpForm,
  type AcpFieldErrors,
  type AcpFormDraft,
  type AcpNotice,
} from '../form'

const presetOptions: readonly SegmentedControlOption<AcpPresetKind>[] = acpPresetList.map(
  (spec) => ({
    value: spec.preset,
    label: spec.label,
  }),
)

export function AcpAgentForm({
  existing,
  initialPreset,
  busy,
  saving,
  selectedBusy = false,
  scrollPositions,
  scrollKey,
  onSave,
  onDelete,
  onCancel,
  onDirtyChange,
}: {
  existing: AcpAgentView | null
  initialPreset?: AcpPresetKind | undefined
  busy: boolean
  saving: boolean
  selectedBusy?: boolean
  scrollPositions: ScrollPositions
  scrollKey: string
  onSave: (request: SaveAcpAgentRequest) => Promise<void>
  onDelete?: (() => void) | undefined
  onCancel: () => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const isNew = !existing
  const [initial] = useState(() => initialAcpFormDraft(existing, initialPreset))
  const [draft, setDraft] = useState(initial)
  const [fieldErrors, setFieldErrors] = useState<AcpFieldErrors>({})
  const [error, setError] = useState('')
  const scroll = useScrollMemory<HTMLDivElement>(scrollPositions, scrollKey)

  const dirty = replaceEqualDeep(initial, draft) !== initial
  const storedEnvKeys = existing?.envKeys ?? []

  useLayoutEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  function update(patch: Partial<AcpFormDraft>) {
    setDraft((current) => ({ ...current, ...patch }))
    setFieldErrors({})
    setError('')
  }

  async function submit(): Promise<void> {
    setError('')
    const validation = validateAcpForm(draft)
    if (!validation.ok) {
      setFieldErrors(validation.errors)
      requestAnimationFrame(() =>
        document.getElementById(acpFieldIds[validation.firstField])?.focus(),
      )
      return
    }
    setFieldErrors({})
    try {
      await onSave(
        buildSaveAcpAgentRequest({
          draft,
          parsedArgs: validation.parsedArgs,
          parsedEnv: validation.parsedEnv,
        }),
      )
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '保存失败，请重试。')
    }
  }

  const footerNotice: AcpNotice | null = error
    ? { text: error, kind: 'error' }
    : dirty
      ? { text: '未保存更改', kind: 'neutral' }
      : null

  return (
    <form
      id="setting-acp-form"
      tabIndex={-1}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void submit()
      }}
    >
      <PaneBody {...scroll}>
        {selectedBusy ? (
          <InlineBanner kind="info" flush className="mb-4">
            该 ACP 代理正在被当前任务使用，请先停止任务后再编辑或删除。
          </InlineBanner>
        ) : null}

        {existing?.enabled && existing.status === 'error' && existing.lastError ? (
          <InlineBanner kind="warn" flush role="alert" className="mb-4">
            最近探测异常：{existing.lastError}
          </InlineBanner>
        ) : null}

        <fieldset disabled={busy} className="min-w-0">
          <FormField
            label="代理类型"
            hint={
              isNew
                ? '选择预设将自动填充常用启动命令与参数，保存后可按需微调。'
                : '仅用于分类展示与图标标记，修改不会覆盖当前命令。'
            }
          >
            <SegmentedControl
              aria-label="ACP 代理类型"
              value={draft.preset}
              options={presetOptions}
              onChange={(next) => {
                setDraft((current) => applyAcpPreset(current, next, isNew))
                setFieldErrors({})
                setError('')
              }}
            />
          </FormField>

          <FormField
            label="名称"
            htmlFor="setting-acp-name"
            error={fieldErrors.name}
            errorId="acp-name-error"
          >
            <Input
              id="setting-acp-name"
              name="name"
              required
              maxLength={httpConstraints.SaveAcpAgentRequest.name['x-trimmed-utf16-maxLength']}
              value={draft.name}
              onChange={(event) => update({ name: event.target.value })}
              placeholder="例如：Antigravity (agy) 或 OpenAI Codex"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? 'acp-name-error' : undefined}
            />
          </FormField>

          <FormField
            label="启动命令"
            htmlFor="setting-acp-command"
            error={fieldErrors.command}
            errorId="acp-command-error"
          >
            <Input
              id="setting-acp-command"
              name="command"
              required
              maxLength={httpConstraints.SaveAcpAgentRequest.command['x-utf16-maxLength']}
              value={draft.command}
              onChange={(event) => update({ command: event.target.value })}
              placeholder="例如：agy、npx、pnpm 或可执行文件路径"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={Boolean(fieldErrors.command)}
              aria-describedby={fieldErrors.command ? 'acp-command-error' : undefined}
            />
          </FormField>

          <FormField
            label="启动参数"
            htmlFor="setting-acp-args"
            labelAlign="inset"
            hint="每行一个参数，直接按数组传递给本地子进程，不经 shell 拆分引号。"
            error={fieldErrors.args}
            errorId="acp-args-error"
          >
            <div className="grid min-w-0 gap-2">
              <Textarea
                id="setting-acp-args"
                name="args"
                className="font-mono"
                rows={3}
                value={draft.argsText}
                onChange={(event) => update({ argsText: event.target.value })}
                placeholder={'acp\n或\n-y\n@agentclientprotocol/codex-acp'}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={Boolean(fieldErrors.args)}
                aria-describedby={fieldErrors.args ? 'acp-args-error' : undefined}
              />
              {draft.preset === 'codex' ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span>Windows 若 npx 缺少原生包，可快捷切换：</span>
                  {codexQuickCommands.map((option) => (
                    <Button
                      key={option.id}
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={busy}
                      onClick={() =>
                        update({
                          command: option.command,
                          argsText: option.args.join('\n'),
                        })
                      }
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          </FormField>

          <FormField
            label="环境变量"
            hint="仅向该 ACP 子进程注入此处声明的字面量，不继承宿主机 API Key 或访问令牌。"
            error={fieldErrors.env}
            errorId="acp-env-error"
            persistentHintId="acp-env-hint"
            labelAlign={
              storedEnvKeys.length ? 'inset' : draft.envEntries.length ? 'control' : 'compact'
            }
          >
            <SecretKeyValueEditor
              id="setting-acp-env"
              hintId="acp-env-hint"
              errorId="acp-env-error"
              kind="env"
              entries={draft.envEntries}
              storedKeys={storedEnvKeys}
              clearSecrets={draft.clearEnv}
              disabled={busy}
              error={fieldErrors.env}
              onChangeEntries={(envEntries) => update({ envEntries })}
              onChangeClear={(clearEnv) => update({ clearEnv })}
            />
          </FormField>

          <FormField
            label="握手超时（秒）"
            htmlFor="setting-acp-timeout"
            hint={`范围 ${acpTimeoutRange.minSeconds}–${acpTimeoutRange.maxSeconds} 秒，默认 ${acpTimeoutRange.defaultSeconds} 秒。`}
            error={fieldErrors.timeout}
            errorId="acp-timeout-error"
          >
            <Input
              id="setting-acp-timeout"
              name="timeoutSeconds"
              type="number"
              min={acpTimeoutRange.minSeconds}
              max={acpTimeoutRange.maxSeconds}
              step={1}
              required
              value={Number.isNaN(draft.timeoutSeconds) ? '' : draft.timeoutSeconds}
              onChange={(event) => update({ timeoutSeconds: event.target.valueAsNumber })}
              aria-invalid={Boolean(fieldErrors.timeout)}
              aria-describedby={fieldErrors.timeout ? 'acp-timeout-error' : undefined}
            />
          </FormField>

          <FormField label="启用状态" labelAlign="text">
            <Label className="cursor-pointer leading-5 font-normal text-muted-foreground">
              <Checkbox
                checked={draft.enabled}
                disabled={busy}
                onCheckedChange={(checked) => update({ enabled: checked })}
              />
              启用该 ACP 代理
            </Label>
          </FormField>
        </fieldset>
      </PaneBody>

      <PaneFooter>
        {!isNew && onDelete ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="me-auto text-destructive-text hover:text-destructive-text"
            disabled={busy}
            aria-label="删除 ACP 代理"
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" />
            <span>删除代理</span>
          </Button>
        ) : null}

        {footerNotice ? (
          <InlineStatus id="acp-form-status" kind={footerNotice.kind}>
            {footerNotice.text}
          </InlineStatus>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onCancel}>
            取消
          </Button>
          <Button type="submit" size="sm" disabled={busy || (!isNew && !dirty)} aria-busy={saving}>
            <BusyLabel busy={saving} idle={isNew ? '保存代理' : '保存更改'} pending="保存中…" />
          </Button>
        </div>
      </PaneFooter>
    </form>
  )
}
