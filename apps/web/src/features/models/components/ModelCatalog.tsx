import { useId, useRef } from 'react'
import { Layers2, RefreshCw } from 'lucide-react'
import { Button, SearchField } from '@/components'
import { useScrollMemory, type ScrollPositions } from '@/lib'
import { matchesCatalog } from '../catalog'

export type InlineNotice = {
  text: string
  kind: 'neutral' | 'pending' | 'success' | 'error'
}

export function ModelCatalog({
  models,
  modelId,
  defaultId,
  bindingModelId,
  hint,
  disabled,
  instanceId,
  search,
  onSearch,
  scrollPositions,
  onSelect,
  refreshDisabled,
  refreshPending,
  onRefresh,
  saveDisabled,
  savePending,
  canSave,
  preferredLabel,
  error,
  notice,
  onSave,
}: {
  models: readonly { id: string; name: string }[]
  modelId: string
  defaultId: string | undefined
  bindingModelId: string | undefined
  hint: string
  disabled: boolean
  instanceId: string
  search: string
  onSearch: (search: string) => void
  scrollPositions: ScrollPositions
  onSelect: (modelId: string) => void
  refreshDisabled: boolean
  refreshPending: boolean
  onRefresh: () => void
  saveDisabled: boolean
  savePending: boolean
  canSave: boolean
  preferredLabel: string
  error?: string | undefined
  notice: InlineNotice | null
  onSave: () => void
}) {
  const legendId = useId()
  const searchInput = useRef<HTMLInputElement>(null)
  const scroll = useScrollMemory<HTMLDivElement>(scrollPositions, `model-rows:${instanceId}`)
  const query = search.trim()
  const listed = models.filter(({ id, name }) => matchesCatalog(query, id, name))
  const hasModels = models.length > 0
  const target = canSave ? models.find(({ id }) => id === modelId) : undefined

  const refreshButton = (
    <Button
      variant="outline"
      disabled={refreshDisabled}
      aria-busy={refreshPending}
      onClick={onRefresh}
    >
      <RefreshCw aria-hidden="true" />
      <span className="settings-action-label">
        <span aria-hidden={refreshPending}>{hasModels ? '刷新模型' : '获取模型'}</span>
        <span aria-hidden={!refreshPending}>{hasModels ? '刷新中…' : '获取中…'}</span>
      </span>
    </Button>
  )

  if (!hasModels) {
    return (
      <div id="setting-model-catalog" tabIndex={-1} className="models-empty">
        <Layers2 aria-hidden="true" />
        <p>暂无可用模型</p>
        <p className="model-hint">{hint}</p>
        {refreshButton}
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
    )
  }

  return (
    <div id="setting-model-catalog" tabIndex={-1} className="models-panel">
      {bindingModelId ? (
        <p className="model-binding-banner">
          会话绑定模型 <code>{bindingModelId}</code>
        </p>
      ) : null}
      {disabled && hint ? (
        <p className="model-hint pt-2" role="status">
          {hint}
        </p>
      ) : null}
      <div className="model-list-heading">
        <SearchField
          ref={searchInput}
          className="model-search"
          aria-label="搜索可用模型"
          placeholder="名称或 ID"
          clearLabel="清除模型搜索"
          value={search}
          onClear={
            search
              ? () => {
                  onSearch('')
                  searchInput.current?.focus()
                }
              : undefined
          }
          onChange={(event) => onSearch(event.currentTarget.value)}
        />
        <p className="model-result-count" role="status" aria-live="polite">
          {listed.length} 个模型
        </p>
        {refreshButton}
      </div>
      <div className="model-catalog-scroll" {...scroll}>
        {listed.length ? (
          <fieldset disabled={disabled} aria-labelledby={legendId} className="min-w-0">
            <legend id={legendId} className="sr-only">
              可用模型目录
            </legend>
            <div className="model-rows">
              {listed.map(({ id, name }) => (
                <label className="model-row" data-current={modelId === id || undefined} key={id}>
                  <span className="model-option-label">
                    <span title={name}>{name}</span>
                    {name !== id ? <small title={id}>{id}</small> : null}
                  </span>
                  <span className="model-option-trailing">
                    {id === defaultId ? (
                      <span className="model-default-marker">新对话默认</span>
                    ) : null}
                    <input
                      type="radio"
                      className="athena-radio"
                      name="provider-model"
                      aria-label={name}
                      aria-description={id === name ? undefined : id}
                      value={id}
                      checked={modelId === id}
                      onChange={() => onSelect(id)}
                    />
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <p className="catalog-empty" role="status">
            没有匹配的模型
          </p>
        )}
      </div>
      <div
        id="setting-model-default"
        tabIndex={-1}
        className="settings-footer form-footer model-default-footer"
      >
        <div className="model-default-context">
          <p className="model-default-summary" id="model-default-summary">
            <span>{target ? '将用于新对话' : '新对话默认'}</span>
            {target ? (
              <>
                <strong title={target.name}>{target.name}</strong>
                {target.id !== target.name ? <small title={target.id}>{target.id}</small> : null}
              </>
            ) : (
              <strong title={preferredLabel}>{preferredLabel}</strong>
            )}
          </p>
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
        <Button
          className="models-save"
          disabled={saveDisabled || !canSave}
          aria-busy={savePending}
          aria-describedby="model-default-summary"
          onClick={onSave}
        >
          <span className="settings-action-label">
            <span aria-hidden={savePending}>设为默认</span>
            <span aria-hidden={!savePending}>保存中…</span>
          </span>
        </Button>
      </div>
    </div>
  )
}
