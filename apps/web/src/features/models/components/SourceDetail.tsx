import { useRef, useState } from 'react'
import { CHATGPT_USAGE_URL } from '@ashore/chatgpt-auth/links'
import {
  Brain,
  Check,
  Ellipsis,
  Image as ImageIcon,
  Layers2,
  Plus,
  RefreshCw,
  Zap,
} from 'lucide-react'
import type { ChatGPTInstanceView, ModelDefinition, ProviderInstanceView } from '@/api'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  BusyLabel,
  Button,
  CatalogScroll,
  DetailStatus,
  DetailToolbar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  iconButtonVariants,
  InlineBanner,
  InlineStatus,
  PaneColumn,
  PaneHeader,
  SearchField,
} from '@/components'
import { cn, useScrollMemory, type ScrollPositions } from '@/lib'
import { platform } from '@/platform'
import { matchesCatalog, providerHost } from '../catalog'
import { welcomeStorageKey, type useChatGPTConnection } from '../use-chatgpt-connection'
import { AddModelInline } from './AddModelInline'
import { ModelRowMenu } from './ModelRowMenu'

export type InlineNotice = {
  text: string
  kind: 'neutral' | 'pending' | 'success' | 'error'
}

function formatTokenCount(tokens: number): string {
  if (tokens >= 1_000_000) {
    const millions = Math.round(tokens / 100_000) / 10
    return `${millions}M`
  }
  if (tokens >= 1024 && tokens % 1024 === 0) return `${tokens / 1024}K`
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`
  return String(tokens)
}

function chatgptStatusText(account: ChatGPTInstanceView): string {
  if (account.status === 'authorizing') return '请在系统浏览器中完成此账号的授权…'
  if (account.status === 'busy') return '此账号正在更新，请稍后再试。'
  if (account.status === 'reauth_required') return '授权已失效，请重新登录。'
  if (account.status === 'connected') {
    return account.planUsage
      ? '已授权 · 可使用 ChatGPT 计划'
      : '已登录，尚未启用 ChatGPT 计划使用。'
  }
  return '请先完成 ChatGPT 授权，再选择模型。'
}

function ChatGPTOverflowMenu({
  account,
  disabled,
  canDelete,
  onReauthorize,
  onManageUsage,
  onLogout,
  onDelete,
}: {
  account: ChatGPTInstanceView
  disabled: boolean
  canDelete: boolean
  onReauthorize: () => void
  onManageUsage: () => void
  onLogout?: (() => void) | undefined
  onDelete?: (() => void) | undefined
}) {
  return (
    <DropdownMenu disabled={disabled}>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <button
            type="button"
            className={cn(iconButtonVariants({ size: 'sm' }), 'rounded-lg border border-input')}
            aria-label={`${account.name}的账户操作`}
            disabled={disabled}
          />
        }
      >
        <Ellipsis aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label={`${account.name}的账户操作`}
        align="end"
        sideOffset={4}
        className="w-[168px]"
      >
        <DropdownMenuItem disabled={disabled} onClick={onReauthorize}>
          重新授权
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onManageUsage}>管理用量</DropdownMenuItem>
        {onLogout || (canDelete && onDelete) ? <DropdownMenuSeparator /> : null}
        {onLogout ? (
          <DropdownMenuItem variant="destructive" disabled={disabled} onClick={onLogout}>
            退出登录
          </DropdownMenuItem>
        ) : null}
        {canDelete && onDelete ? (
          <DropdownMenuItem variant="destructive" disabled={disabled} onClick={onDelete}>
            删除连接
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function SourceDetail({
  selected,
  models,
  ready,
  defaultModelId,
  repairModelId,
  selectedBusy,
  busy,
  operation,
  search,
  addingModel,
  chatgpt,
  chatgptEnabled,
  notice,
  error,
  scrollPositions,
  onBack,
  onCloseDialog,
  onSearchChange,
  onToggleAddModel,
  onAddModel,
  onUpdateModel,
  onRemoveModel,
  onRefresh,
  onTest,
  onSelectDefault,
  onEdit,
  onDelete,
}: {
  selected: ProviderInstanceView
  models: readonly ModelDefinition[]
  ready: boolean
  defaultModelId: string | undefined
  repairModelId: string | undefined
  selectedBusy: boolean
  busy: boolean
  operation: 'default' | 'models' | 'test' | 'delete' | 'model-edit' | null
  search: string
  addingModel: boolean
  chatgpt: ReturnType<typeof useChatGPTConnection>
  chatgptEnabled: boolean
  notice: InlineNotice | null
  error: string
  scrollPositions: ScrollPositions
  onBack: () => void
  onCloseDialog: () => void
  onSearchChange: (value: string) => void
  onToggleAddModel: () => void
  onAddModel: (modelId: string) => Promise<void>
  onUpdateModel: (
    model: ModelDefinition,
    patch: { supportsImages?: boolean; supportsThinking?: boolean; contextWindow?: number },
  ) => void
  onRemoveModel: (modelId: string) => void
  onRefresh: () => void
  onTest: (modelId: string) => void
  onSelectDefault: (modelId: string) => void
  onEdit: () => void
  onDelete: () => void
}) {
  const searchInput = useRef<HTMLInputElement>(null)
  const [openMenuModelId, setOpenMenuModelId] = useState<string | null>(null)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const scroll = useScrollMemory<HTMLDivElement>(scrollPositions, `model-rows:${selected.id}`)

  const isEndpoint = selected.kind === 'endpoint'
  const account = selected.kind === 'chatgpt' ? selected : null
  const query = search.trim()
  const listed = models.filter(({ id, name }) => matchesCatalog(query, id, name))
  const hasModels = models.length > 0
  const testModelId =
    (defaultModelId && models.some(({ id }) => id === defaultModelId)
      ? defaultModelId
      : undefined) ??
    (repairModelId && models.some(({ id }) => id === repairModelId) ? repairModelId : undefined) ??
    models[0]?.id ??
    ''
  const canTest = Boolean(ready && testModelId && !busy && !selectedBusy)
  const refreshDisabled = busy || selectedBusy || !ready
  const accountActionDisabled =
    busy ||
    chatgpt.busy ||
    chatgpt.loginPending ||
    selectedBusy ||
    account?.status === 'authorizing' ||
    account?.status === 'busy'
  const canDeleteAccount =
    Boolean(account) &&
    !busy &&
    !chatgpt.busy &&
    !selectedBusy &&
    (account?.status === 'signed_out' || account?.status === 'reauth_required')
  const needsReauth =
    account !== null && (account.status === 'reauth_required' || account.status === 'signed_out')
  const subtitle = isEndpoint
    ? providerHost(selected.baseUrl) || selected.baseUrl
    : account
      ? chatgptStatusText(account)
      : ''

  let emptyHint = isEndpoint
    ? '可点击「获取模型」，或点「添加模型」手动填写模型 ID。'
    : '暂无可用模型，请点击「获取模型」重试。'
  if (!ready) {
    if (isEndpoint) emptyHint = '请先在「配置」中补充 API Key。'
    else if (account) emptyHint = chatgptStatusText(account)
  }

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      data-instance-id={selected.id}
      aria-label="供应商详情"
    >
      <PaneHeader
        backLabel="模型"
        backAriaLabel="返回模型来源"
        onBack={onBack}
        title={selected.name}
        onClose={onCloseDialog}
        actions={
          <>
            {needsReauth && account && chatgptEnabled ? (
              <Button
                size="sm"
                disabled={accountActionDisabled}
                aria-label={`为 ${account.name} 重新授权`}
                onClick={() => void chatgpt.startLogin(account.id)}
              >
                重新授权
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                disabled={!canTest}
                aria-busy={operation === 'test'}
                onClick={() => onTest(testModelId)}
              >
                <Zap aria-hidden="true" />
                <BusyLabel busy={operation === 'test'} idle="测试连接" pending="测试中…" />
              </Button>
            )}

            {account && chatgptEnabled ? (
              <ChatGPTOverflowMenu
                account={account}
                disabled={accountActionDisabled}
                canDelete={canDeleteAccount}
                onReauthorize={() => void chatgpt.startLogin(account.id)}
                onManageUsage={() =>
                  void platform
                    .openExternalUrl(CHATGPT_USAGE_URL)
                    .catch(() => chatgpt.setNotice('无法打开用量页面。'))
                }
                onLogout={account.status === 'connected' ? () => setConfirmLogout(true) : undefined}
                onDelete={canDeleteAccount ? onDelete : undefined}
              />
            ) : isEndpoint ? (
              <Button variant="outline" size="sm" disabled={busy || selectedBusy} onClick={onEdit}>
                配置
              </Button>
            ) : null}
          </>
        }
      />

      <PaneColumn>
        {selectedBusy ? (
          <InlineBanner kind="info">
            此来源正在后台生成回复，停止后可编辑连接、刷新目录或调整模型；仍可修改新对话默认模型。
          </InlineBanner>
        ) : null}

        {repairModelId ? (
          <InlineBanner kind="warn">
            会话绑定模型 <code>{repairModelId}</code>
            {!models.some(({ id }) => id === repairModelId) && ready
              ? ' 暂未出现在目录中，请刷新模型或手动添加。'
              : null}
          </InlineBanner>
        ) : null}

        {account && chatgptEnabled ? (
          <div className="grid gap-2 px-5 pt-2.5 empty:hidden">
            {chatgpt.loginPending && account.status !== 'authorizing' ? (
              <InlineStatus>已有 ChatGPT 授权进行中，请在系统浏览器中完成。</InlineStatus>
            ) : null}
            {chatgpt.loginPending && chatgpt.currentLogin ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    void platform
                      .openExternalUrl(chatgpt.currentLogin!.authorizationUrl)
                      .catch(() => chatgpt.setNotice('请允许浏览器打开登录页面。'))
                  }
                >
                  重新打开登录
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={chatgpt.busy}
                  onClick={() => void chatgpt.cancelLogin()}
                >
                  取消登录
                </Button>
              </div>
            ) : null}
            {chatgpt.welcome === account.id && account.planUsage ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-accent px-3 py-2 text-sm leading-5 text-foreground">
                <p>已获得 ChatGPT 计划使用权限。可在模型列表中设默认，或在菜单中管理用量。</p>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    chatgpt.setWelcome(null)
                    try {
                      localStorage.setItem(welcomeStorageKey, 'seen')
                    } catch {
                      // Optional display preference.
                    }
                  }}
                >
                  知道了
                </Button>
              </div>
            ) : null}
            {chatgpt.notice ? <InlineStatus kind="error">{chatgpt.notice}</InlineStatus> : null}
          </div>
        ) : null}

        <DetailToolbar>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className="min-w-0 truncate font-mono text-xs text-muted-foreground"
              title={isEndpoint ? selected.baseUrl : subtitle}
            >
              {subtitle}
            </span>
            <div className="flex shrink-0 items-center gap-1 [&_svg]:size-4 [&_[data-slot=button]]:min-h-[30px] [&_[data-slot=button]]:px-2">
              {isEndpoint ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || selectedBusy}
                  onClick={onToggleAddModel}
                >
                  <Plus aria-hidden="true" />
                  添加模型
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                disabled={refreshDisabled}
                aria-busy={operation === 'models'}
                onClick={onRefresh}
              >
                <RefreshCw aria-hidden="true" />
                <BusyLabel
                  busy={operation === 'models'}
                  idle={hasModels ? '刷新模型' : '获取模型'}
                  pending={hasModels ? '刷新中…' : '获取中…'}
                />
              </Button>
            </div>
          </div>

          {addingModel && isEndpoint ? (
            <AddModelInline
              existingModels={models}
              busy={busy || selectedBusy}
              onAdd={onAddModel}
              onCancel={onToggleAddModel}
            />
          ) : hasModels ? (
            <SearchField
              ref={searchInput}
              compact
              aria-label="搜索可用模型"
              placeholder="过滤模型名称或 ID"
              clearLabel="清除模型搜索"
              value={search}
              onClear={
                search
                  ? () => {
                      onSearchChange('')
                      searchInput.current?.focus()
                    }
                  : undefined
              }
              onChange={(event) => onSearchChange(event.currentTarget.value)}
            />
          ) : null}
        </DetailToolbar>

        <CatalogScroll id="setting-model-catalog" tabIndex={-1} {...scroll}>
          {!hasModels ? (
            <EmptyState
              variant="pane"
              icon={<Layers2 aria-hidden="true" />}
              title="暂无可用模型"
              hint={emptyHint}
            />
          ) : listed.length ? (
            <ul className="grid" aria-label="可用模型目录">
              {listed.map((model) => {
                const isDefault = model.id === defaultModelId
                const isBinding = model.id === repairModelId
                const menuOpen = openMenuModelId === model.id
                return (
                  <li
                    key={model.id}
                    className="group relative flex min-h-11 items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground transition-colors duration-100 hover:bg-accent data-[binding]:inset-ring data-[binding]:inset-ring-warning-border data-[current]:bg-primary-soft [&+&]:before:pointer-events-none [&+&]:before:absolute [&+&]:before:inset-x-2.5 [&+&]:before:top-0 [&+&]:before:border-t [&+&]:before:border-border [&+&]:before:content-['']"
                    data-current={isDefault || undefined}
                    data-binding={isBinding || undefined}
                  >
                    <div className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span
                        className="min-w-0 truncate font-medium text-foreground group-data-[current]:font-semibold"
                        title={model.name}
                      >
                        {model.name}
                      </span>
                      {model.name !== model.id ? (
                        <small
                          className="min-w-0 truncate font-mono text-xs font-normal text-muted-foreground max-[680px]:hidden"
                          title={model.id}
                        >
                          {model.id}
                        </small>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="inline-flex items-center gap-1.5 pe-1 text-muted-foreground">
                        {model.supportsImages ? (
                          <span className="[&_svg]:size-4" title="支持图片输入">
                            <ImageIcon aria-hidden="true" />
                            <span className="sr-only">支持图片输入</span>
                          </span>
                        ) : null}
                        {model.thinkingLevels?.length ? (
                          <span className="[&_svg]:size-4" title="支持思考等级">
                            <Brain aria-hidden="true" />
                            <span className="sr-only">支持思考等级</span>
                          </span>
                        ) : null}
                        {isEndpoint && model.contextWindow ? (
                          <span
                            className="font-mono text-xs tabular-nums"
                            title={`上下文 ${model.contextWindow}`}
                          >
                            {formatTokenCount(model.contextWindow)}
                          </span>
                        ) : null}
                      </span>

                      {isDefault ? (
                        <span className="inline-flex w-[72px] shrink-0 items-center justify-end gap-1 text-xs font-medium text-primary-text [&_svg]:size-4">
                          <Check aria-hidden="true" />
                          默认
                        </span>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          className="min-h-7 w-[72px] px-1.5 text-xs opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-focus-within:opacity-100 data-[pin]:opacity-100 max-[680px]:opacity-100 pointer-coarse:opacity-100"
                          data-pin={menuOpen || undefined}
                          disabled={busy || !ready}
                          aria-label={`将 ${model.name} 设为默认`}
                          onClick={() => onSelectDefault(model.id)}
                        >
                          设为默认
                        </Button>
                      )}

                      {isEndpoint ? (
                        <ModelRowMenu
                          model={model}
                          open={menuOpen}
                          disabled={busy || selectedBusy}
                          onOpenChange={(next) => setOpenMenuModelId(next ? model.id : null)}
                          onChange={(patch) => onUpdateModel(model, patch)}
                          onRemove={() => onRemoveModel(model.id)}
                        />
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : (
            <EmptyState variant="inline" title="没有匹配的模型" />
          )}
        </CatalogScroll>

        {error || notice ? (
          <DetailStatus>
            {error ? <InlineStatus kind="error">{error}</InlineStatus> : null}
            {notice ? <InlineStatus kind={notice.kind}>{notice.text}</InlineStatus> : null}
          </DetailStatus>
        ) : null}
      </PaneColumn>

      {confirmLogout && account ? (
        <AlertDialog
          open
          onOpenChange={(next, details) => {
            if (next) return
            if (chatgpt.busy) {
              details.cancel()
              return
            }
            setConfirmLogout(false)
          }}
        >
          <AlertDialogContent>
            <AlertDialogTitle>退出「{account.name}」？</AlertDialogTitle>
            <AlertDialogDescription>
              使用此账户的对话会保留，重新授权后可以继续发送消息。
            </AlertDialogDescription>
            <AlertDialogFooter>
              <Button
                variant="outline"
                disabled={chatgpt.busy}
                onClick={() => setConfirmLogout(false)}
              >
                取消
              </Button>
              <Button
                variant="destructive"
                disabled={chatgpt.busy}
                onClick={() => {
                  void chatgpt.logout(account.id).then(() => setConfirmLogout(false))
                }}
              >
                {chatgpt.busy ? '正在退出…' : '退出登录'}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </section>
  )
}
