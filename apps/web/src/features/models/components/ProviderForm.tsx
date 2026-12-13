import { useEffect, useLayoutEffect, useState } from 'react'
import { replaceEqualDeep } from '@tanstack/react-query'
import { Check, Copy, LockKeyhole, Trash2 } from 'lucide-react'
import {
  httpConstraints,
  type EndpointInstanceView,
  type ModelAdapterView,
  type SaveProviderRequest,
} from '@/api'
import {
  BusyLabel,
  Button,
  Checkbox,
  CollectionHeader,
  CollectionSection,
  FormField,
  InlineBanner,
  InlineStatus,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  Label,
  PaneBody,
  PaneFooter,
  PasswordInput,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingRows,
  ToggleGroup,
  ToggleGroupItem,
  useCopyFeedback,
  type SegmentedControlOption,
} from '@/components'
import { cn, isPrimaryShortcut, revealElement, useScrollMemory, type ScrollPositions } from '@/lib'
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

const sourceTypeOptions: readonly SegmentedControlOption<'endpoint' | 'chatgpt'>[] = [
  { value: 'endpoint', label: 'API 端点' },
  { value: 'chatgpt', label: 'ChatGPT 订阅' },
]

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
  const [fieldErrors, setFieldErrors] = useState<ProviderFieldErrors>({})
  const [error, setError] = useState('')
  const { copied: urlCopied, copy: copyBaseUrl } = useCopyFeedback(1600)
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

  function resetDraft() {
    setDraft(initial)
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
      className="connection-form flex min-h-0 min-w-0 flex-1 flex-col"
      data-slot="connection-form"
      noValidate
      onKeyDown={(event) => {
        if (!isPrimaryShortcut(event.nativeEvent, 's')) return
        event.preventDefault()
        if (!busy && !showLogin && (isNew || dirty)) void save()
      }}
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy && !showLogin) void save()
      }}
    >
      <PaneBody scrollFade {...scroll}>
        <fieldset disabled={busy} className="grid min-w-0 gap-5">
          {missingKey ? (
            <InlineBanner kind="warn" flush>
              该来源尚未配置 API Key，保存密钥后将自动拉取可用模型目录。
            </InlineBanner>
          ) : null}

          {isNew ? (
            <div className="grid gap-2.5">
              <SegmentedControl
                aria-label="来源类型"
                value={showLogin ? 'chatgpt' : 'endpoint'}
                options={sourceTypeOptions}
                onChange={(next) => {
                  if (next === 'chatgpt') selectPreset('chatgpt')
                  else setShowLogin(false)
                }}
              />
              {!showLogin ? (
                <ToggleGroup
                  variant="outline"
                  size="sm"
                  spacing={1.5}
                  aria-label="提供商预设"
                  className="w-full flex-wrap"
                  value={[endpointPreset]}
                  onValueChange={(next) => {
                    if (next[0]) selectPreset(next[0])
                  }}
                >
                  {providerPresets.map((preset) => (
                    <ToggleGroupItem key={preset.id} value={preset.id}>
                      {preset.name}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              ) : null}
            </div>
          ) : null}

          {showLogin ? (
            <InlineBanner flush role="note" className="gap-2 bg-card p-4 text-muted-foreground">
              <p>通过系统浏览器授权 ChatGPT 账号，可用模型取决于账号的计划权限。</p>
              <p>使用 OpenAI API Key 时，请选择 OpenAI 预设。凭据仅保存在本机数据目录中。</p>
              {!chatgpt.enabled ? <p role="status">当前运行模式不支持 ChatGPT 登录。</p> : null}
              {chatgpt.pending ? (
                <p role="status">已有 ChatGPT 授权进行中，请在对应账号中完成或取消。</p>
              ) : null}
            </InlineBanner>
          ) : (
            <>
              <CollectionSection aria-label="基础信息">
                <CollectionHeader title="基础信息" />
                <SettingRows>
                  <FormField
                    label="实例名称"
                    htmlFor="setting-connection-name"
                    error={fieldErrors.name}
                    errorId="connection-name-error"
                  >
                    <Input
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
                  </FormField>

                  <FormField label="接口协议" htmlFor="setting-protocol">
                    <Select
                      value={protocol}
                      disabled={Boolean(connection)}
                      onValueChange={(nextValue) => {
                        if (!nextValue) return
                        const methods = adapters.find(({ id }) => id === nextValue)
                          ?.authentication ?? ['api-key']
                        update({
                          protocol: nextValue,
                          compatibility: {},
                          authentication: methods.includes(authentication)
                            ? authentication
                            : methods[0]!,
                        })
                      }}
                    >
                      <SelectTrigger
                        id="setting-protocol"
                        aria-label="接口协议"
                        title={connection ? '更换协议请添加新的来源实例' : undefined}
                        className={cn(
                          'w-full',
                          connection &&
                            'border-border bg-secondary shadow-none disabled:opacity-100 *:data-[slot=select-icon]:hidden',
                        )}
                      >
                        <SelectValue>
                          {adapters.find((adapter) => adapter.id === protocol)?.name ?? protocol}
                        </SelectValue>
                        {connection ? (
                          <LockKeyhole
                            className="size-3.5 text-muted-foreground"
                            aria-hidden="true"
                          />
                        ) : null}
                      </SelectTrigger>
                      <SelectContent align="start">
                        {adapters.map((adapter) => (
                          <SelectItem key={adapter.id} value={adapter.id}>
                            {adapter.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>

                  {isNew ? (
                    <FormField
                      label="初始模型 ID"
                      htmlFor="setting-initial-model-id"
                      error={fieldErrors.initialModelId}
                      errorId="initial-model-error"
                    >
                      <Input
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
                    </FormField>
                  ) : null}
                </SettingRows>
              </CollectionSection>

              <CollectionSection aria-label="连接与鉴权">
                <CollectionHeader title="连接与鉴权" />
                <SettingRows>
                  <FormField
                    label="API 地址"
                    htmlFor="setting-base-url"
                    hint={
                      connection
                        ? '更换地址或协议请添加新的来源实例。'
                        : '填写 API 基地址并保留版本路径，不含生成接口路径。'
                    }
                    error={fieldErrors.baseUrl}
                    errorId="base-url-error"
                  >
                    {connection ? (
                      <InputGroup className="border-border bg-secondary shadow-none">
                        <InputGroupInput
                          id="setting-base-url"
                          aria-label="API 地址"
                          type="url"
                          required
                          readOnly
                          value={baseUrl}
                          onChange={(event) => update({ baseUrl: event.target.value })}
                          placeholder="https://api.example.com/v1"
                          autoComplete="off"
                          spellCheck={false}
                          aria-invalid={Boolean(fieldErrors.baseUrl)}
                          aria-describedby={fieldErrors.baseUrl ? 'base-url-error' : undefined}
                        />
                        <InputGroupAddon align="inline-end" className="gap-1">
                          <InputGroupText aria-hidden="true" className="gap-1 text-xs">
                            <LockKeyhole className="size-3.5" />
                            只读
                          </InputGroupText>
                          <InputGroupButton
                            size="icon-xs"
                            className="text-muted-foreground hover:text-foreground"
                            aria-label="复制 API 地址"
                            title={urlCopied ? '已复制 API 地址' : '复制 API 地址'}
                            disabled={busy || !baseUrl.trim()}
                            onClick={() => void copyBaseUrl(baseUrl)}
                          >
                            {urlCopied ? (
                              <Check className="size-3.5 text-success" aria-hidden="true" />
                            ) : (
                              <Copy className="size-3.5" aria-hidden="true" />
                            )}
                          </InputGroupButton>
                        </InputGroupAddon>
                      </InputGroup>
                    ) : (
                      <Input
                        id="setting-base-url"
                        aria-label="API 地址"
                        type="url"
                        required
                        value={baseUrl}
                        onChange={(event) => update({ baseUrl: event.target.value })}
                        placeholder="https://api.example.com/v1"
                        autoComplete="off"
                        spellCheck={false}
                        aria-invalid={Boolean(fieldErrors.baseUrl)}
                        aria-describedby={fieldErrors.baseUrl ? 'base-url-error' : undefined}
                      />
                    )}
                  </FormField>

                  {supportsNoAuth || authentication === 'none' ? (
                    <FormField label="认证方式" htmlFor="setting-auth-mode">
                      <Select
                        value={authentication}
                        onValueChange={(nextValue) => {
                          if (!nextValue) return
                          update({ authentication: nextValue })
                        }}
                      >
                        <SelectTrigger
                          id="setting-auth-mode"
                          aria-label="认证方式"
                          className="w-full"
                        >
                          <SelectValue>
                            {authentication === 'none' ? '无需认证 / 自定义请求头' : 'API Key'}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent align="start">
                          <SelectItem value="api-key">API Key</SelectItem>
                          {supportsNoAuth ? (
                            <SelectItem value="none">无需认证 / 自定义请求头</SelectItem>
                          ) : null}
                        </SelectContent>
                      </Select>
                    </FormField>
                  ) : null}

                  {authentication === 'api-key' ? (
                    <FormField label="API Key" htmlFor="setting-api-key">
                      <PasswordInput
                        id="setting-api-key"
                        aria-label="API Key"
                        autoComplete="new-password"
                        spellCheck={false}
                        autoFocus={missingKey}
                        value={apiKey}
                        showLabel="显示或隐藏新输入的密钥"
                        onChange={(event) =>
                          update({ apiKey: event.target.value, clearKey: false })
                        }
                        placeholder={
                          connection?.hasCredential ? '已保存，留空保持不变' : '输入 API Key'
                        }
                      />
                      {connection?.hasCredential ? (
                        <Label className="cursor-pointer leading-normal font-normal text-muted-foreground">
                          <Checkbox
                            checked={clearKey}
                            onCheckedChange={(checked) => update({ clearKey: checked, apiKey: '' })}
                          />
                          清除已保存密钥
                        </Label>
                      ) : null}
                    </FormField>
                  ) : null}
                </SettingRows>
              </CollectionSection>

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
      </PaneBody>

      <PaneFooter>
        {!isNew && onDelete ? (
          <Button
            variant="ghost"
            size="sm"
            className="me-auto text-destructive-text hover:text-destructive-text"
            disabled={busy}
            aria-label="删除连接"
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" />
            <span>删除来源</span>
          </Button>
        ) : null}

        {footerNotice ? (
          <InlineStatus id="connection-status" kind={footerNotice.kind}>
            {footerNotice.text}
          </InlineStatus>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          {isNew ? (
            onCancel ? (
              <Button variant="outline" size="sm" disabled={operation !== null} onClick={onCancel}>
                取消
              </Button>
            ) : null
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={operation !== null || !dirty}
              onClick={resetDraft}
            >
              还原
            </Button>
          )}
          {showLogin ? (
            <Button
              size="sm"
              disabled={busy || !chatgpt.enabled || chatgpt.pending}
              aria-busy={operation === 'login'}
              onClick={() => void chatgpt.onLogin()}
            >
              <BusyLabel
                busy={operation === 'login'}
                idle="Continue with ChatGPT"
                pending="正在连接…"
              />
            </Button>
          ) : (
            <Button
              type="submit"
              size="sm"
              disabled={busy || (!isNew && !dirty)}
              aria-busy={operation === 'save'}
            >
              <BusyLabel
                busy={operation === 'save'}
                idle={isNew ? '保存连接' : '保存更改'}
                pending="保存中…"
              />
            </Button>
          )}
        </div>
      </PaneFooter>
    </form>
  )
}
