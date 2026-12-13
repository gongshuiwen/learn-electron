import { useState, type ReactNode } from 'react'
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
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Badge,
  BusyLabel,
  Button,
  CatalogScroll,
  DetailToolbar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  InlineBanner,
  InlineStatus,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  PaneColumn,
  PaneFooter,
  PaneHeader,
  PaneSubTab,
  PaneSubTabsBar,
  SearchField,
  SettingRows,
  StatusDot,
  Tabs,
  TabsContent,
  type StatusDotKind,
} from '@/components'
import { useScrollMemory, type ScrollPositions } from '@/lib'
import { platform } from '@/platform'
import type { SourceDetailTab } from '../browsing'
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
          <Button
            variant="outline"
            size="icon-sm"
            className="rounded-lg border-input text-muted-foreground"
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
  onDelete,
  activeTab = 'catalog',
  onTabChange,
  configDirty = false,
  configPanel,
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
  onDelete: () => void
  activeTab?: SourceDetailTab | undefined
  onTabChange?: ((tab: SourceDetailTab) => void) | undefined
  configDirty?: boolean | undefined
  configPanel?: ReactNode | undefined
}) {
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
    if (isEndpoint) emptyHint = '请先在「连接配置」中补充 API Key。'
    else if (account) emptyHint = chatgptStatusText(account)
  }

  const hasTabs = isEndpoint && Boolean(configPanel && onTabChange)
  const headerStatus: readonly [StatusDotKind, string] | null = isEndpoint
    ? selectedBusy
      ? ['running', '生成中']
      : ready
        ? ['ok', '已连接']
        : ['warn', '待配置']
    : account
      ? selectedBusy
        ? ['running', '生成中']
        : account.status === 'authorizing' || account.status === 'busy'
          ? ['pending', '授权中']
          : account.status === 'connected' && account.planUsage
            ? ['ok', '已授权']
            : ['warn', '需授权']
      : null
  const headerMeta = headerStatus ? (
    <>
      <StatusDot kind={headerStatus[0]} />
      <span>{headerStatus[1]}</span>
    </>
  ) : null

  const searchControl = hasModels ? (
    <SearchField
      compact
      className={hasTabs ? 'min-w-[180px] flex-1' : undefined}
      aria-label="搜索可用模型"
      placeholder="过滤模型名称或 ID"
      clearLabel="清除模型搜索"
      value={search}
      onClear={() => onSearchChange('')}
      onChange={(event) => onSearchChange(event.currentTarget.value)}
    />
  ) : null

  const catalogActions = (
    <div className="flex shrink-0 items-center gap-1 [&_[data-slot=button]]:min-h-[30px] [&_[data-slot=button]]:px-2">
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
  )

  const busyBanner = selectedBusy ? (
    <InlineBanner kind="info">当前来源正在生成回复，停止后可编辑配置或调整模型。</InlineBanner>
  ) : null

  const catalogContent = (
    <PaneColumn>
      {!hasTabs ? busyBanner : null}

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
            <InlineBanner flush className="flex flex-wrap items-center justify-between gap-2">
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
            </InlineBanner>
          ) : null}
          {chatgpt.notice ? <InlineStatus kind="error">{chatgpt.notice}</InlineStatus> : null}
        </div>
      ) : null}

      <DetailToolbar>
        {hasTabs ? (
          addingModel ? (
            <AddModelInline
              existingModels={models}
              busy={busy || selectedBusy}
              onAdd={onAddModel}
              onCancel={onToggleAddModel}
            />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {searchControl ?? <span className="text-xs text-muted-foreground">模型目录</span>}
              {catalogActions}
            </div>
          )
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="min-w-0 truncate font-mono text-xs text-muted-foreground"
                  title={subtitle}
                >
                  {subtitle}
                </span>
                {hasModels ? (
                  <Badge variant="secondary" className="shrink-0 tabular-nums">
                    {query ? `${listed.length}/${models.length}` : `${models.length} 个模型`}
                  </Badge>
                ) : null}
              </div>
              {catalogActions}
            </div>
            {searchControl}
          </>
        )}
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
          <SettingRows>
            <ItemGroup
              className="gap-0 divide-y divide-border has-data-[size=sm]:gap-0 has-data-[size=xs]:gap-0"
              aria-label="可用模型目录"
            >
              {listed.map((model) => {
                const isDefault = model.id === defaultModelId
                const isBinding = model.id === repairModelId
                const menuOpen = openMenuModelId === model.id
                return (
                  <Item
                    key={model.id}
                    role="listitem"
                    size="xs"
                    className="group min-h-11 flex-nowrap justify-between gap-2 rounded-none px-3.5 py-2 text-foreground hover:bg-accent data-[binding]:inset-ring data-[binding]:inset-ring-warning-border data-[current]:bg-selected"
                    data-current={isDefault || undefined}
                    data-binding={isBinding || undefined}
                  >
                    <ItemContent className="min-w-0 flex-row items-baseline gap-2">
                      <span
                        className="min-w-0 truncate font-medium text-foreground"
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
                    </ItemContent>

                    <ItemActions className="shrink-0 gap-1.5">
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
                          className="min-h-7 w-[72px] px-1.5 text-xs opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-focus-within:opacity-100 data-[pin]:opacity-100 [@media(hover:none)]:opacity-100"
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
                    </ItemActions>
                  </Item>
                )
              })}
            </ItemGroup>
          </SettingRows>
        ) : (
          <EmptyState variant="inline" title="没有匹配的模型" />
        )}
      </CatalogScroll>

      <PaneFooter className="justify-between">
        {error || notice ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            {error ? <InlineStatus kind="error">{error}</InlineStatus> : null}
            {notice ? <InlineStatus kind={notice.kind}>{notice.text}</InlineStatus> : null}
          </div>
        ) : hasModels && query ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {`显示 ${listed.length} / ${models.length} 个模型`}
          </span>
        ) : null}
      </PaneFooter>
    </PaneColumn>
  )

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      data-instance-id={selected.id}
      aria-label="供应商详情"
    >
      <PaneHeader
        backAriaLabel="返回模型来源"
        onBack={onBack}
        title={selected.name}
        meta={headerMeta}
        borderless={hasTabs}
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
            ) : null}
          </>
        }
      />

      {hasTabs ? (
        <Tabs
          value={activeTab}
          onValueChange={(next: unknown) => {
            if ((next === 'catalog' || next === 'config') && next !== activeTab) {
              onTabChange?.(next)
            }
          }}
          className="flex min-h-0 min-w-0 flex-1 flex-col gap-0"
        >
          <PaneSubTabsBar
            label="模型来源详情视图"
            endSlot={
              subtitle ? (
                <span
                  className="max-w-[240px] truncate font-mono text-xs text-muted-foreground max-[680px]:hidden"
                  title={selected.baseUrl}
                >
                  {subtitle}
                </span>
              ) : undefined
            }
          >
            <PaneSubTab
              value="catalog"
              count={
                hasModels
                  ? query
                    ? `${listed.length}/${models.length}`
                    : models.length
                  : undefined
              }
            >
              模型目录
            </PaneSubTab>
            <PaneSubTab value="config" dirty={configDirty}>
              连接配置
            </PaneSubTab>
          </PaneSubTabsBar>

          {busyBanner}

          <TabsContent value="catalog" className="flex min-h-0 min-w-0 flex-1 flex-col">
            {catalogContent}
          </TabsContent>
          <TabsContent value="config" className="flex min-h-0 min-w-0 flex-1 flex-col">
            {configPanel}
          </TabsContent>
        </Tabs>
      ) : (
        catalogContent
      )}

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
              <AlertDialogCancel disabled={chatgpt.busy}>取消</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={chatgpt.busy}
                onClick={() => {
                  void chatgpt.logout(account.id).then(() => setConfirmLogout(false))
                }}
              >
                <BusyLabel busy={chatgpt.busy} idle="退出登录" pending="正在退出…" />
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </section>
  )
}
