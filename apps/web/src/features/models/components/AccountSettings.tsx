import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CHATGPT_USAGE_URL } from '@learn-electron/chatgpt-auth/links'
import { Ellipsis, Plus } from 'lucide-react'
import { deleteProvider, useGetProviders, type ChatGPTInstanceView, type ModelRef } from '@/api'
import { Button, ModalDialog, useDetailsMenu } from '@/components'
import { revealElement } from '@/lib'
import { platform } from '@/platform'
import { refreshProviders } from '../cache'
import { useChatGPTConnection, welcomeStorageKey } from '../use-chatgpt-connection'

function accountStatusText(item: ChatGPTInstanceView): string {
  if (item.status === 'authorizing') return '请在系统浏览器中完成此账号的授权…'
  if (item.status === 'busy') return '此账号正在更新，请稍后再试。'
  if (item.status === 'reauth_required') return '授权已失效，请重新登录。'
  if (item.status === 'connected')
    return item.planUsage ? '已授权 · 可使用 ChatGPT 计划' : '已登录，尚未启用 ChatGPT 计划使用。'
  return '未授权，重新授权后可使用 ChatGPT 计划。'
}

function currentActionLabel(kind: 'logout' | 'delete', pending: boolean): string {
  if (kind === 'logout') return pending ? '正在退出…' : '退出登录'
  return pending ? '正在删除…' : '确认删除'
}

function AccountOverflowMenu({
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
  onLogout?: () => void
  onDelete?: () => void
}) {
  const { open, close, detailsProps } = useDetailsMenu()
  return (
    <details className="details-menu" {...detailsProps}>
      <summary
        role="button"
        className="icon-button"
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
        <div className="details-menu-panel account-menu">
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
              删除账号
            </button>
          ) : null}
        </div>
      ) : null}
    </details>
  )
}

export function AccountSettings({
  activeInstanceId,
  repairTarget,
}: {
  activeInstanceId: string | undefined
  repairTarget: ModelRef | undefined
}) {
  const queryClient = useQueryClient()
  const providers = useGetProviders()
  const state = providers.data
  const accounts = (state?.instances ?? []).filter(
    (entry): entry is ChatGPTInstanceView => entry.kind === 'chatgpt',
  )
  const chatgpt = useChatGPTConnection({ state: state?.chatgpt ?? null })
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [confirmAction, setConfirmAction] = useState<{
    kind: 'logout' | 'delete'
    account: ChatGPTInstanceView
  } | null>(null)
  const enabled = state?.chatgpt.enabled ?? false
  const defaultInstanceId = state?.defaultSelection?.instanceId
  const error = providers.error ? '无法读取模型连接，请稍后重试。' : ''

  const deleteMutation = useMutation({
    mutationFn: async (accountId: string) => {
      await deleteProvider(accountId)
      await refreshProviders(queryClient).catch(() => {
        chatgpt.setNotice('操作已完成，但状态刷新失败，请重新打开设置。')
      })
    },
    onError: async (caught) => {
      const refreshed = await refreshProviders(queryClient).then(
        () => true,
        () => false,
      )
      chatgpt.setNotice(caught.message + (refreshed ? '' : ' 状态刷新失败，请重新打开设置。'))
    },
  })
  const busy = deleteMutation.isPending

  useEffect(() => {
    if (repairTarget?.instanceId) revealElement(`account-row-${repairTarget.instanceId}`)
  }, [repairTarget])

  return (
    <section
      id="setting-chatgpt-account"
      tabIndex={-1}
      className="account-settings"
      aria-label="账户设置"
    >
      <header className="settings-section-header">
        <div className="settings-section-heading">
          <h2 id="account-title">ChatGPT</h2>
          {accounts.length === 0 ? (
            <span className="settings-section-meta">
              {state ? (enabled ? '未授权' : '当前模式不可用') : '读取中…'}
            </span>
          ) : null}
        </div>
        {accounts.length > 0 ? (
          <Button
            variant="outline"
            disabled={busy || chatgpt.busy || !enabled || chatgpt.loginPending}
            onClick={() => {
              chatgpt.setNotice(null)
              setAddDialogOpen(true)
            }}
          >
            <Plus aria-hidden="true" />
            添加账户
          </Button>
        ) : (
          <Button
            disabled={busy || chatgpt.busy || !enabled || chatgpt.loginPending}
            aria-label="使用 ChatGPT 登录"
            onClick={() => {
              chatgpt.setNotice(null)
              setAddDialogOpen(true)
            }}
          >
            登录
          </Button>
        )}
      </header>

      {error ? (
        <p className="inline-status account-status" data-kind="error" role="alert">
          {error}
        </p>
      ) : null}

      {accounts.length > 0 ? (
        <ul className="account-list" aria-labelledby="account-title">
          {accounts.map((item) => {
            const isAuthorizing = item.status === 'authorizing'
            const isBusy =
              busy ||
              chatgpt.busy ||
              chatgpt.loginPending ||
              item.status === 'busy' ||
              isAuthorizing ||
              item.id === activeInstanceId
            const canDelete =
              !busy &&
              !chatgpt.busy &&
              item.id !== activeInstanceId &&
              (item.status === 'signed_out' || item.status === 'reauth_required')
            return (
              <li
                key={item.id}
                id={`account-row-${item.id}`}
                tabIndex={-1}
                className="account-profile"
                data-instance-id={item.id}
                data-authorized={item.status === 'connected'}
              >
                <span className="account-avatar" aria-hidden="true">
                  {Array.from(item.name)[0]}
                </span>
                <div className="account-identity">
                  <div className="account-name-line">
                    <strong title={item.name}>{item.name}</strong>
                    {item.id === defaultInstanceId ? (
                      <span className="account-default">默认模型所属</span>
                    ) : null}
                  </div>
                  <p className="account-address" role="status">
                    {accountStatusText(item)}
                  </p>
                </div>
                <div className="account-row-actions">
                  {isAuthorizing && chatgpt.loginPending && chatgpt.currentLogin ? (
                    <>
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
                    </>
                  ) : item.status === 'connected' ? (
                    <AccountOverflowMenu
                      account={item}
                      disabled={isBusy}
                      canDelete={false}
                      onReauthorize={() => void chatgpt.startLogin(item.id)}
                      onManageUsage={() =>
                        void platform
                          .openExternalUrl(CHATGPT_USAGE_URL)
                          .catch(() => chatgpt.setNotice('无法打开用量页面。'))
                      }
                      onLogout={() => setConfirmAction({ kind: 'logout', account: item })}
                    />
                  ) : (
                    <>
                      <Button
                        variant="outline"
                        disabled={isBusy}
                        aria-label={`为 ${item.name} 重新授权`}
                        onClick={() => void chatgpt.startLogin(item.id)}
                      >
                        重新授权
                      </Button>
                      <AccountOverflowMenu
                        account={item}
                        disabled={busy || chatgpt.busy || isAuthorizing}
                        canDelete={canDelete}
                        onReauthorize={() => void chatgpt.startLogin(item.id)}
                        onManageUsage={() =>
                          void platform
                            .openExternalUrl(CHATGPT_USAGE_URL)
                            .catch(() => chatgpt.setNotice('无法打开用量页面。'))
                        }
                        onDelete={() => setConfirmAction({ kind: 'delete', account: item })}
                      />
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}

      {chatgpt.welcome && accounts.some((item) => item.id === chatgpt.welcome && item.planUsage) ? (
        <div className="account-welcome">
          <p>
            已获得 ChatGPT 计划使用权限。你可以在「模型」设置中选择默认模型，或在 ChatGPT
            设置中管理用量。
          </p>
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
        <p className="inline-status account-status" data-kind="error" role="alert">
          {chatgpt.notice}
        </p>
      ) : null}

      {addDialogOpen ? (
        <ModalDialog
          labelledBy="add-account-dialog-title"
          busy={chatgpt.startingNewLogin}
          onClose={() => setAddDialogOpen(false)}
        >
          <h2 id="add-account-dialog-title" className="dialog-title">
            {accounts.length ? '添加 ChatGPT 账户' : '连接 ChatGPT'}
          </h2>
          <p className="dialog-description">
            通过系统浏览器授权 ChatGPT
            账号，可用模型取决于账号的计划权限。凭据仅保存在本机后端数据目录中。
          </p>
          {chatgpt.notice ? (
            <p className="inline-status account-status" data-kind="error" role="alert">
              {chatgpt.notice}
            </p>
          ) : null}
          <div className="dialog-actions">
            <Button
              variant="outline"
              disabled={chatgpt.startingNewLogin}
              onClick={() => setAddDialogOpen(false)}
            >
              取消
            </Button>
            <Button
              disabled={busy || chatgpt.busy || !enabled || chatgpt.loginPending}
              aria-busy={chatgpt.startingNewLogin}
              onClick={() => {
                void chatgpt.startLogin().then(() => setAddDialogOpen(false))
              }}
            >
              {chatgpt.startingNewLogin ? '正在连接…' : 'Continue with ChatGPT'}
            </Button>
          </div>
        </ModalDialog>
      ) : null}

      {confirmAction ? (
        <ModalDialog
          labelledBy="account-confirm-title"
          busy={busy || chatgpt.busy}
          onClose={() => setConfirmAction(null)}
        >
          <h2 id="account-confirm-title" className="dialog-title">
            {confirmAction.kind === 'logout'
              ? `退出「${confirmAction.account.name}」？`
              : `删除「${confirmAction.account.name}」？`}
          </h2>
          <p className="dialog-description">
            {confirmAction.kind === 'logout'
              ? '使用此账户的对话会保留，重新授权后可以继续发送消息。'
              : '将移除该账户的本地连接记录，关联的历史对话仍可查看。'}
          </p>
          <div className="dialog-actions">
            <Button
              variant="outline"
              disabled={busy || chatgpt.busy}
              onClick={() => setConfirmAction(null)}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={busy || chatgpt.busy}
              onClick={() => {
                const current = confirmAction
                const run =
                  current.kind === 'logout'
                    ? chatgpt.logout(current.account.id)
                    : deleteMutation.mutateAsync(current.account.id).catch(() => {})
                void run.then(() => setConfirmAction(null))
              }}
            >
              {currentActionLabel(confirmAction.kind, busy || chatgpt.busy)}
            </Button>
          </div>
        </ModalDialog>
      ) : null}
    </section>
  )
}
