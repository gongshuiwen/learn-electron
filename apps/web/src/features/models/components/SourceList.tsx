import { ChevronRight, Layers2, Plus } from 'lucide-react'
import type { ProviderInstanceView } from '@/api'
import { Button } from '@/components'
import { providerHost } from '../catalog'

export function SourceList({
  instances,
  hasState,
  loadError,
  activeInstanceId,
  busy,
  loginPending,
  chatgptBusy,
  canAdd,
  onAdd,
  onSelect,
  onReauthorize,
  onCancelLogin,
}: {
  instances: readonly ProviderInstanceView[]
  hasState: boolean
  loadError: boolean
  activeInstanceId: string | undefined
  busy: boolean
  loginPending: boolean
  chatgptBusy: boolean
  canAdd: boolean
  onAdd: () => void
  onSelect: (instanceId: string) => void
  onReauthorize: (instanceId: string) => void
  onCancelLogin: () => void
}) {
  const nameCounts = new Map<string, number>()
  for (const entry of instances) {
    const key = entry.name.toLocaleLowerCase()
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1)
  }

  return (
    <section
      id="setting-provider-directory"
      tabIndex={-1}
      className="source-list-section"
      aria-label="模型来源"
    >
      <div className="source-list-header">
        <div className="source-list-heading">
          <h2>模型来源</h2>
          {hasState ? (
            <span
              className="source-list-count"
              role="status"
              aria-label={`${instances.length} 个来源`}
            >
              {instances.length}
            </span>
          ) : null}
        </div>
        <Button
          id="setting-add-provider"
          variant="ghost"
          size="sm"
          className="source-add-trigger"
          disabled={busy || !canAdd}
          onClick={onAdd}
        >
          <Plus aria-hidden="true" />
          添加
        </Button>
      </div>

      {!hasState ? (
        <p className="source-empty-note" role="status">
          {loadError ? '无法读取模型来源。' : '正在读取模型来源…'}
        </p>
      ) : instances.length === 0 ? (
        <div className="source-empty-box">
          <Layers2 aria-hidden="true" />
          <p className="source-empty-title">还没有模型来源</p>
          <p className="source-empty-hint">
            添加 OpenAI、DeepSeek、Anthropic、Google Gemini、Ollama 等 API 端点，或连接 ChatGPT
            订阅。
          </p>
          <Button size="sm" disabled={busy || !canAdd} onClick={onAdd}>
            <Plus aria-hidden="true" />
            添加来源
          </Button>
        </div>
      ) : (
        <ul className="source-rows">
          {instances.map((entry) => {
            const running = entry.id === activeInstanceId
            const host = entry.kind === 'endpoint' ? providerHost(entry.baseUrl) : ''
            const repeated = (nameCounts.get(entry.name.toLocaleLowerCase()) ?? 0) > 1
            const missingKey =
              entry.kind === 'endpoint' &&
              entry.authentication === 'api-key' &&
              !entry.hasCredential
            const isAuthorizing = entry.kind === 'chatgpt' && entry.status === 'authorizing'
            const isUpdating = entry.kind === 'chatgpt' && entry.status === 'busy'
            const needsReauth =
              entry.kind === 'chatgpt' &&
              (entry.status === 'reauth_required' || entry.status === 'signed_out')
            const missingPlan =
              entry.kind === 'chatgpt' && entry.status === 'connected' && !entry.planUsage
            const warn = missingKey || needsReauth || missingPlan

            let statusKind: 'ok' | 'warn' | 'running' | 'pending' = 'ok'
            if (running) statusKind = 'running'
            else if (isAuthorizing || isUpdating) statusKind = 'pending'
            else if (warn) statusKind = 'warn'

            let meta: string
            if (running) {
              meta = entry.kind === 'endpoint' ? `生成中 · ${entry.models.length} 个模型` : '生成中'
            } else if (entry.kind === 'chatgpt') {
              if (isAuthorizing) meta = 'ChatGPT · 授权中'
              else if (isUpdating) meta = 'ChatGPT · 更新中'
              else if (entry.status === 'reauth_required') meta = '授权已失效'
              else if (entry.status === 'signed_out') meta = '未授权'
              else if (!entry.planUsage) meta = '未启用计划'
              else meta = 'ChatGPT · 已授权'
            } else if (missingKey) {
              meta = '需补充 API Key'
            } else {
              const parts: string[] = []
              if (repeated && host) parts.push(host)
              else if (entry.authentication === 'none') parts.push('本地')
              parts.push(`${entry.models.length} 个模型`)
              meta = parts.join(' · ')
            }

            return (
              <li
                key={entry.id}
                id={`source-row-${entry.id}`}
                className="source-row"
                data-instance-id={entry.id}
              >
                <button
                  type="button"
                  className="source-row-main"
                  aria-label={'查看 ' + (entry.kind === 'chatgpt' ? 'ChatGPT · ' : '') + entry.name}
                  aria-description={entry.kind === 'endpoint' ? entry.baseUrl : undefined}
                  disabled={busy}
                  onClick={() => onSelect(entry.id)}
                >
                  <span className="source-status-dot" data-kind={statusKind} aria-hidden="true" />
                  <span className="source-row-name" title={entry.name}>
                    {entry.name}
                  </span>
                  <span className="source-row-meta" data-kind={statusKind} title={meta}>
                    {meta}
                  </span>
                </button>
                <div className="source-row-actions">
                  {isAuthorizing && loginPending ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="source-row-btn"
                      disabled={chatgptBusy}
                      onClick={onCancelLogin}
                    >
                      取消登录
                    </Button>
                  ) : needsReauth ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="source-row-btn"
                      disabled={busy || chatgptBusy || loginPending || running}
                      aria-label={`为 ${entry.name} 重新授权`}
                      onClick={() => onReauthorize(entry.id)}
                    >
                      重新授权
                    </Button>
                  ) : missingKey ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="source-row-btn"
                      disabled={busy || running}
                      onClick={() => onSelect(entry.id)}
                    >
                      填密钥
                    </Button>
                  ) : null}
                  <ChevronRight className="source-row-chevron" aria-hidden="true" />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
