import { useId } from 'react'
import { SearchField } from '@/components/ui/search-field'
import { useSettingsScroll, type SettingsScrollPositions } from '@/features/settings/browsing'
import { matchesCatalog } from './catalog'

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
  scrollPositions: SettingsScrollPositions
  onSelect: (modelId: string) => void
}) {
  const legendId = useId()
  const hintId = useId()
  const scroll = useSettingsScroll<HTMLDivElement>(scrollPositions, `model-rows:${instanceId}`)
  const query = search.trim()
  const listed = models.filter(({ id, name }) => matchesCatalog(query, id, name))

  return (
    <div id="setting-model-catalog" tabIndex={-1} className="provider-models">
      {bindingModelId ? (
        <p className="model-hint">
          会话绑定模型 <code>{bindingModelId}</code>
        </p>
      ) : null}
      {models.length > 1 ? (
        <SearchField
          aria-label="搜索可用模型"
          placeholder="搜索模型名称或 ID"
          value={search}
          onChange={(event) => onSearch(event.currentTarget.value)}
        />
      ) : null}
      <fieldset
        disabled={disabled}
        aria-labelledby={legendId}
        aria-describedby={hintId}
        className="min-w-0"
      >
        <legend id={legendId} className="sr-only">
          可用模型目录
        </legend>
        <div className="model-rows" {...scroll}>
          {listed.map(({ id, name }) => (
            <label className="model-row" key={id}>
              <span className="font-medium">{name}</span>
              {name !== id ? <code>{id}</code> : null}
              {id === defaultId ? <small>新会话默认</small> : null}
              <input
                type="radio"
                name="provider-model"
                aria-label={name}
                aria-description={id === name ? undefined : id}
                value={id}
                checked={modelId === id}
                onChange={() => onSelect(id)}
              />
            </label>
          ))}
        </div>
      </fieldset>
      {query && !listed.length ? (
        <p className="model-hint" role="status">
          没有匹配的模型
        </p>
      ) : null}
      {query && modelId && !listed.some(({ id }) => id === modelId) ? (
        <p className="model-hint">
          当前选择 <code>{modelId}</code>
        </p>
      ) : null}
      <p className="model-hint" id={hintId}>
        {hint}
      </p>
    </div>
  )
}
