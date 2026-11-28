import { useState } from 'react'
import { CHATGPT_USAGE_URL } from '@learn-electron/chatgpt-auth/links'
import type { ChatGPTInstanceView } from '@/api'
import { Button, ModalDialog } from '@/components'
import { platform } from '@/platform'
import { welcomeStorageKey, type useChatGPTConnection } from '../use-chatgpt-connection'

export function ChatGPTConnection({
  selected,
  blocked,
  connection,
}: {
  selected: ChatGPTInstanceView
  blocked: boolean
  connection: ReturnType<typeof useChatGPTConnection>
}) {
  const [confirmLogoutId, setConfirmLogoutId] = useState<string | null>(null)
  const {
    busy,
    notice,
    setNotice,
    welcome,
    setWelcome,
    currentLogin,
    loginPending,
    startLogin,
    cancelLogin,
    logout,
  } = connection
  const disabled =
    busy ||
    loginPending ||
    blocked ||
    selected.status === 'authorizing' ||
    selected.status === 'busy'
  const confirmingLogout = confirmLogoutId === selected.id && selected.status === 'connected'
  return (
    <section className="account-connection" aria-label="ChatGPT 连接">
      <div className="account-connection-bar">
        <p role="status" className="account-connection-status">
          {selected.status === 'authorizing'
            ? '请在系统浏览器中完成此账号的授权…'
            : selected.status === 'busy'
              ? '此账号正在更新，请稍后再试。'
              : selected.status === 'reauth_required'
                ? '授权已失效，请重新登录。'
                : selected.status === 'connected'
                  ? selected.planUsage
                    ? '已授权 · 可使用 ChatGPT 计划'
                    : '已登录，尚未启用 ChatGPT 计划使用。'
                  : '连接 ChatGPT，使用你的计划或可用额度。'}
        </p>
        <div className="account-connection-actions">
          <Button
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => void startLogin(selected.id)}
          >
            重新授权
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              void platform
                .openExternalUrl(CHATGPT_USAGE_URL)
                .catch(() => setNotice('无法打开用量页面。'))
            }
          >
            管理用量
          </Button>
          {selected.status === 'connected' ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || blocked}
              onClick={() => setConfirmLogoutId(selected.id)}
            >
              退出登录
            </Button>
          ) : null}
        </div>
      </div>
      {loginPending && selected.status !== 'authorizing' ? (
        <p role="status" className="model-hint">
          已有 ChatGPT 授权进行中，请在系统浏览器中完成。
        </p>
      ) : null}
      {loginPending && currentLogin ? (
        <div className="account-connection-actions">
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              void platform
                .openExternalUrl(currentLogin.authorizationUrl)
                .catch(() => setNotice('请允许浏览器打开登录页面。'))
            }
          >
            重新打开登录
          </Button>
          <Button variant="outline" size="sm" onClick={() => void cancelLogin()}>
            取消登录
          </Button>
        </div>
      ) : null}
      {welcome === selected.id && selected.planUsage ? (
        <div className="account-welcome">
          <p>已获得 ChatGPT 计划使用权限。你可以在 ChatGPT 设置中管理本应用的用量。</p>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setWelcome(null)
              try {
                localStorage.setItem(welcomeStorageKey, 'seen')
              } catch {
                /* Optional display preference. */
              }
            }}
          >
            知道了
          </Button>
        </div>
      ) : null}
      {notice ? (
        <p role="alert" className="inline-status" data-kind="error">
          {notice}
        </p>
      ) : null}
      {confirmingLogout ? (
        <ModalDialog
          labelledBy="chatgpt-inline-logout-title"
          busy={busy}
          onClose={() => setConfirmLogoutId(null)}
        >
          <h2 id="chatgpt-inline-logout-title" className="dialog-title">
            退出「{selected.name}」？
          </h2>
          <p className="dialog-description">使用此账户的对话会保留，重新授权后可以继续发送消息。</p>
          <div className="dialog-actions">
            <Button variant="outline" disabled={busy} onClick={() => setConfirmLogoutId(null)}>
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                void logout(selected.id).then(() => setConfirmLogoutId(null))
              }}
            >
              {busy ? '正在退出…' : '退出登录'}
            </Button>
          </div>
        </ModalDialog>
      ) : null}
    </section>
  )
}
