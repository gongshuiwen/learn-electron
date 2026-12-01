import { useRef, useState } from 'react'
import { CHATGPT_USAGE_URL } from '@ashore/chatgpt-auth/links'
import {
  Brain,
  Check,
  ChevronLeft,
  Ellipsis,
  Image as ImageIcon,
  Layers2,
  Plus,
  RefreshCw,
  X,
  Zap,
} from 'lucide-react'
import type { ChatGPTInstanceView, ModelDefinition, ProviderInstanceView } from '@/api'
import { Button, ModalDialog, SearchField, useDetailsMenu } from '@/components'
import { useScrollMemory, type ScrollPositions } from '@/lib'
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
  const { open, close, detailsProps } = useDetailsMenu()
  return (
    <details className="details-menu" {...detailsProps}>
      <summary
        role="button"
        className="icon-button source-overflow-trigger"
        aria-label={`${account.name}的账户操作`}
        aria-expanded={open}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onClick={(event) => {
          if (disabled) event.preventDefault()
        }}
      >
        <Ellipsis aria-hidden="true" />
      </summary>
      {open ? (
        <div className="details-menu-panel source-overflow-menu">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              close()
              onReauthorize()
            }}
          >
            重新授权
          </button>
          <button
            type="button"
            onClick={() => {
              close()
              onManageUsage()
            }}
          >
            管理用量
          </button>
          {onLogout || (canDelete && onDelete) ? <hr className="menu-separator" /> : null}
          {onLogout ? (
            <button
              type="button"
              className="danger-action"
              disabled={disabled}
              onClick={() => {
                close()
                onLogout()
              }}
            >
              退出登录
            </button>
          ) : null}
          {canDelete && onDelete ? (
            <button
              type="button"
              className="danger-action"
              disabled={disabled}
              onClick={() => {
                close()
                onDelete()
              }}
            >
              删除连接
            </button>
          ) : null}
        </div>
      ) : null}
    </details>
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
    <section className="source-detail" data-instance-id={selected.id} aria-label="供应商详情">
      <header className="settings-pane-header source-detail-header">
        <div className="source-breadcrumb">
          <button
            type="button"
            className="text-button source-back-btn"
            aria-label="返回模型来源"
            onClick={onBack}
          >
            <ChevronLeft aria-hidden="true" />
            <span>模型</span>
          </button>
          <span className="source-breadcrumb-sep" aria-hidden="true">
            /
          </span>
          <h1 className="settings-pane-title" title={selected.name}>
            {selected.name}
          </h1>
        </div>

        <div className="source-header-actions">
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
              <span className="settings-action-label">
                <span aria-hidden={operation === 'test'}>测试连接</span>
                <span aria-hidden={operation !== 'test'}>测试中…</span>
              </span>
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

          <button
            type="button"
            className="icon-button settings-pane-close"
            aria-label="关闭设置"
            title="关闭设置 (Esc)"
            onClick={onCloseDialog}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="source-detail-body">
        {selectedBusy ? (
          <p className="source-inline-banner" data-kind="info" role="status">
            此来源正在后台生成回复，停止后可编辑连接、刷新目录或调整模型；仍可修改新对话默认模型。
          </p>
        ) : null}

        {repairModelId ? (
          <p className="source-inline-banner" data-kind="warn" role="status">
            会话绑定模型 <code>{repairModelId}</code>
            {!models.some(({ id }) => id === repairModelId) && ready
              ? ' 暂未出现在目录中，请刷新模型或手动添加。'
              : null}
          </p>
        ) : null}

        {account && chatgptEnabled ? (
          <div className="source-account-notices">
            {chatgpt.loginPending && account.status !== 'authorizing' ? (
              <p role="status" className="model-hint">
                已有 ChatGPT 授权进行中，请在系统浏览器中完成。
              </p>
            ) : null}
            {chatgpt.loginPending && chatgpt.currentLogin ? (
              <div className="source-login-actions">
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
              <div className="source-welcome">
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
            {chatgpt.notice ? (
              <p role="alert" className="inline-status" data-kind="error">
                {chatgpt.notice}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="source-toolbar">
          <div className="source-toolbar-meta">
            <span className="source-subtitle" title={isEndpoint ? selected.baseUrl : subtitle}>
              {subtitle}
            </span>
            <div className="source-toolbar-actions">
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
                <span className="settings-action-label">
                  <span aria-hidden={operation === 'models'}>
                    {hasModels ? '刷新模型' : '获取模型'}
                  </span>
                  <span aria-hidden={operation !== 'models'}>
                    {hasModels ? '刷新中…' : '获取中…'}
                  </span>
                </span>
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
              className="model-search"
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
        </div>

        <div
          id="setting-model-catalog"
          tabIndex={-1}
          className={
            openMenuModelId
              ? 'model-catalog-scroll model-catalog-scroll-menu-open'
              : 'model-catalog-scroll'
          }
          {...scroll}
        >
          {!hasModels ? (
            <div className="models-empty">
              <Layers2 aria-hidden="true" />
              <p>暂无可用模型</p>
              <p className="model-hint">{emptyHint}</p>
            </div>
          ) : listed.length ? (
            <ul className="model-rows" aria-label="可用模型目录">
              {listed.map((model) => {
                const isDefault = model.id === defaultModelId
                const isBinding = model.id === repairModelId
                const menuOpen = openMenuModelId === model.id
                return (
                  <li
                    key={model.id}
                    className="model-row"
                    data-current={isDefault || undefined}
                    data-binding={isBinding || undefined}
                  >
                    <div className="model-option-label">
                      <span className="model-option-name" title={model.name}>
                        {model.name}
                      </span>
                      {model.name !== model.id ? (
                        <small className="model-option-id" title={model.id}>
                          {model.id}
                        </small>
                      ) : null}
                    </div>

                    <div className="model-option-trailing">
                      <span className="model-capabilities">
                        {model.supportsImages ? (
                          <span className="model-cap-icon" title="支持图片输入">
                            <ImageIcon aria-hidden="true" />
                            <span className="sr-only">支持图片输入</span>
                          </span>
                        ) : null}
                        {model.thinkingLevels?.length ? (
                          <span className="model-cap-icon" title="支持思考等级">
                            <Brain aria-hidden="true" />
                            <span className="sr-only">支持思考等级</span>
                          </span>
                        ) : null}
                        {isEndpoint && model.contextWindow ? (
                          <span className="model-ctx-label" title={`上下文 ${model.contextWindow}`}>
                            {formatTokenCount(model.contextWindow)}
                          </span>
                        ) : null}
                      </span>

                      {isDefault ? (
                        <span className="model-default-badge">
                          <Check aria-hidden="true" />
                          默认
                        </span>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          className="model-set-default"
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
                          onToggleOpen={() =>
                            setOpenMenuModelId((current) =>
                              current === model.id ? null : model.id,
                            )
                          }
                          onClose={() => setOpenMenuModelId(null)}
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
            <p className="catalog-empty" role="status">
              没有匹配的模型
            </p>
          )}
        </div>

        {error || notice ? (
          <div className="source-detail-status">
            {error ? (
              <p className="inline-status" data-kind="error" role="alert">
                {error}
              </p>
            ) : null}
            {notice ? (
              <p
                className="inline-status"
                data-kind={notice.kind}
                role={notice.kind === 'error' ? 'alert' : 'status'}
              >
                {notice.text}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {confirmLogout && account ? (
        <ModalDialog
          labelledBy="chatgpt-logout-title"
          busy={chatgpt.busy}
          onClose={() => setConfirmLogout(false)}
        >
          <h2 id="chatgpt-logout-title" className="dialog-title">
            退出「{account.name}」？
          </h2>
          <p className="dialog-description">使用此账户的对话会保留，重新授权后可以继续发送消息。</p>
          <div className="dialog-actions">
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
          </div>
        </ModalDialog>
      ) : null}
    </section>
  )
}
