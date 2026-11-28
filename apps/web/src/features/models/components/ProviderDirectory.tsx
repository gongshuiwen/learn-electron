import { useRef } from 'react'
import { ChevronRight, Layers2, Plus } from 'lucide-react'
import type { ProviderInstanceView } from '@/api'
import { Button, SearchField } from '@/components'
import { useScrollMemory, type ScrollPositions } from '@/lib'
import { matchesCatalog, matchesProvider, providerHost } from '../catalog'

export function ProviderDirectory({
  instances,
  hasState,
  loadError,
  standaloneEmpty = false,
  search,
  selectedId,
  adding,
  busy,
  canAdd,
  scrollPositions,
  onSearchChange,
  onAdd,
  onSelect,
}: {
  instances: readonly ProviderInstanceView[]
  hasState: boolean
  loadError: boolean
  standaloneEmpty?: boolean
  search: string
  selectedId: string | undefined
  adding: boolean
  busy: boolean
  canAdd: boolean
  scrollPositions: ScrollPositions
  onSearchChange: (value: string) => void
  onAdd: () => void
  onSelect: (instanceId: string) => void
}) {
  const searchRef = useRef<HTMLInputElement>(null)
  const listScroll = useScrollMemory<HTMLDivElement>(scrollPositions, 'providers:models')
  const listed = instances.filter((entry) => matchesProvider(search, entry))
  const nameCounts = new Map<string, number>()
  for (const entry of instances) {
    const key = entry.name.toLocaleLowerCase()
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1)
  }

  if (standaloneEmpty) {
    return (
      <nav
        id="setting-provider-directory"
        tabIndex={-1}
        className="providers-panel providers-panel-empty"
        aria-label="供应商实例"
      >
        <div className="models-empty">
          <Layers2 aria-hidden="true" />
          <h2 className="providers-empty-title">还没有提供商</h2>
          <p className="model-hint">
            添加 OpenAI、DeepSeek、Anthropic、Google Gemini、Ollama 等 API 端点，或连接 ChatGPT
            订阅。
          </p>
          <Button disabled={busy || !canAdd} onClick={onAdd}>
            <Plus aria-hidden="true" />
            添加提供商
          </Button>
        </div>
      </nav>
    )
  }

  return (
    <nav
      id="setting-provider-directory"
      tabIndex={-1}
      className="providers-panel"
      aria-label="供应商实例"
    >
      <header className="settings-section-header">
        <div className="settings-section-heading">
          <h2>提供商</h2>
          {hasState ? (
            <span
              className="settings-section-meta"
              role="status"
              aria-label={`${listed.length} 家提供商`}
            >
              {listed.length}
            </span>
          ) : null}
        </div>
        <Button variant="outline" disabled={busy || !canAdd} onClick={onAdd}>
          <Plus aria-hidden="true" />
          添加提供商
        </Button>
      </header>

      {instances.length > 0 ? (
        <SearchField
          ref={searchRef}
          className="provider-search"
          aria-label="搜索供应商"
          placeholder="搜索名称或域名"
          clearLabel="清除提供商搜索"
          value={search}
          onClear={
            search
              ? () => {
                  onSearchChange('')
                  searchRef.current?.focus({ preventScroll: true })
                }
              : undefined
          }
          onChange={(event) => onSearchChange(event.currentTarget.value)}
        />
      ) : null}

      <div className="provider-list" {...listScroll}>
        {!hasState ? (
          <p className="catalog-empty" role="status">
            {loadError ? '无法读取供应商。' : '正在读取供应商…'}
          </p>
        ) : null}
        {hasState && instances.length === 0 ? (
          <div className="provider-empty">
            <p>还没有提供商</p>
            <p>点击「添加提供商」配置 API 端点或连接 ChatGPT 订阅。</p>
          </div>
        ) : null}
        {search.trim() && !listed.length ? (
          <p className="catalog-empty" role="status">
            没有匹配的提供商
          </p>
        ) : null}
        {listed.map((entry) => {
          const host = entry.kind === 'endpoint' ? providerHost(entry.baseUrl) : ''
          const repeated = (nameCounts.get(entry.name.toLocaleLowerCase()) ?? 0) > 1
          const needsKey =
            entry.kind === 'endpoint' && entry.authentication === 'api-key' && !entry.hasCredential
          const secondary =
            entry.kind === 'chatgpt'
              ? entry.status === 'authorizing'
                ? 'ChatGPT · 授权中'
                : entry.status === 'busy'
                  ? 'ChatGPT · 更新中'
                  : entry.status === 'connected' && entry.planUsage
                    ? 'ChatGPT · 已授权'
                    : 'ChatGPT · 待授权'
              : needsKey
                ? '需要 API Key'
                : host && (repeated || (search.trim() && !matchesCatalog(search, entry.name)))
                  ? host
                  : ''
          return (
            <button
              key={entry.id}
              type="button"
              className="provider-option"
              aria-label={'选择 ' + (entry.kind === 'chatgpt' ? 'ChatGPT · ' : '') + entry.name}
              aria-description={entry.kind === 'endpoint' ? entry.baseUrl : undefined}
              aria-pressed={!adding && selectedId === entry.id}
              data-selected={(!adding && selectedId === entry.id) || undefined}
              data-instance-id={entry.id}
              title={entry.name}
              disabled={busy}
              onClick={() => onSelect(entry.id)}
            >
              <span className="provider-option-label">
                <span>{entry.name}</span>
                {secondary ? <small title={secondary}>{secondary}</small> : null}
              </span>
              {entry.kind === 'endpoint' ? (
                <span className="provider-model-count" aria-label={`${entry.models.length} 个模型`}>
                  {entry.models.length}
                </span>
              ) : null}
              <ChevronRight className="provider-chevron" aria-hidden="true" />
            </button>
          )
        })}
      </div>
    </nav>
  )
}
