import { ChevronRight, Layers2, Plus } from 'lucide-react'
import type { ProviderInstanceView } from '@/api'
import {
  Button,
  CollectionHeader,
  CollectionSection,
  EmptyState,
  Item,
  ItemActions,
  ItemGroup,
  SettingRows,
  StatusDot,
  type StatusDotKind,
} from '@/components'
import { cn } from '@/lib'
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
    <CollectionSection id="setting-provider-directory" tabIndex={-1} aria-label="模型来源">
      <CollectionHeader
        title="模型来源"
        count={hasState ? instances.length : undefined}
        countLabel={`${instances.length} 个来源`}
        action={
          <Button
            id="setting-add-provider"
            variant="ghost"
            size="sm"
            className="text-primary-text"
            disabled={busy || !canAdd}
            onClick={onAdd}
          >
            <Plus aria-hidden="true" />
            添加
          </Button>
        }
      />

      {!hasState ? (
        <EmptyState
          variant="inline"
          compact
          title={loadError ? '无法读取模型来源。' : '正在读取模型来源…'}
        />
      ) : instances.length === 0 ? (
        <EmptyState
          variant="box"
          icon={<Layers2 aria-hidden="true" />}
          title="还没有模型来源"
          hint="添加 OpenAI、DeepSeek、Anthropic、Google Gemini、Ollama 等 API 端点，或连接 ChatGPT 订阅。"
          action={
            <Button size="sm" disabled={busy || !canAdd} onClick={onAdd}>
              <Plus aria-hidden="true" />
              添加来源
            </Button>
          }
        />
      ) : (
        <SettingRows>
          <ItemGroup className="gap-0 has-data-[size=sm]:gap-0 has-data-[size=xs]:gap-0">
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

              let statusKind: StatusDotKind = 'ok'
              if (running) statusKind = 'running'
              else if (isAuthorizing || isUpdating) statusKind = 'pending'
              else if (warn) statusKind = 'warn'

              let meta: string
              if (running) {
                meta =
                  entry.kind === 'endpoint' ? `生成中 · ${entry.models.length} 个模型` : '生成中'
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

              const actionButton =
                isAuthorizing && loginPending ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-7 px-2"
                    disabled={chatgptBusy}
                    onClick={onCancelLogin}
                  >
                    取消登录
                  </Button>
                ) : needsReauth ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-7 px-2"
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
                    className="min-h-7 px-2"
                    disabled={busy || running}
                    onClick={() => onSelect(entry.id)}
                  >
                    填密钥
                  </Button>
                ) : null

              return (
                <Item
                  key={entry.id}
                  role="listitem"
                  id={`source-row-${entry.id}`}
                  data-instance-id={entry.id}
                  className="group relative isolate min-h-12 flex-nowrap gap-2 rounded-none border-0 border-b border-border px-4 py-2 last:border-b-0 hover:bg-accent"
                >
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-start after:absolute after:inset-0"
                    aria-label={
                      '查看 ' + (entry.kind === 'chatgpt' ? 'ChatGPT · ' : '') + entry.name
                    }
                    aria-description={entry.kind === 'endpoint' ? entry.baseUrl : undefined}
                    disabled={busy}
                    onClick={() => onSelect(entry.id)}
                  >
                    <StatusDot kind={statusKind} />
                    <div className="flex min-w-0 flex-1 items-center gap-2 max-[680px]:flex-col max-[680px]:items-start max-[680px]:gap-0.5">
                      <span
                        className="min-w-0 max-w-full truncate text-sm font-medium text-foreground"
                        title={entry.name}
                      >
                        {entry.name}
                      </span>
                      <span
                        className={cn(
                          'ms-auto max-w-[52%] shrink-0 truncate pe-1 text-xs max-[680px]:ms-0 max-[680px]:max-w-full max-[680px]:pe-0',
                          statusKind === 'warn'
                            ? 'text-warning-text'
                            : statusKind === 'running' || statusKind === 'pending'
                              ? 'text-primary-text'
                              : 'text-muted-foreground',
                        )}
                        data-kind={statusKind}
                        title={meta}
                      >
                        {meta}
                      </span>
                    </div>
                  </button>
                  {actionButton ? (
                    <ItemActions className="relative z-(--z-base) shrink-0 gap-1.5">
                      {actionButton}
                    </ItemActions>
                  ) : null}
                  <ChevronRight
                    className="pointer-events-none size-4 shrink-0 text-muted-foreground transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-foreground"
                    aria-hidden="true"
                  />
                </Item>
              )
            })}
          </ItemGroup>
        </SettingRows>
      )}
    </CollectionSection>
  )
}
