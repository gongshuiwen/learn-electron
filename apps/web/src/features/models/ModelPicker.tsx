import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown } from 'lucide-react'
import type {
  Conversation,
  ModelDefinition,
  ModelRef,
  ModelStatus,
  ProviderInstanceView,
} from '@/api/generated/schemas'
import { Button } from '@/components/ui/button'
import { SearchField } from '@/components/ui/search-field'
import { useDetailsMenu } from '@/components/ui/use-details-menu'
import { getListProviderModelsQueryKey, useGetProviders } from '@/api/generated/client'
import { settingsRoutes } from '@/features/settings/routes'
import { isProviderReady, modelKey, recentModelLimit, useProviderCatalog } from './catalog'

type ModelPickerProps = {
  model: ModelStatus | null
  disabled: boolean
  hasHistory: boolean
  conversations: readonly Conversation[]
  recentModelKeys: readonly string[]
  onSelect: (selection: ModelRef) => Promise<boolean>
}

type PickerOption = {
  selection: ModelRef
  key: string
  id: string
  name: string
  detail: string
  searchable: string
}
const pageSize = 24

function providerLabel(entry: ProviderInstanceView, instances: readonly ProviderInstanceView[]) {
  const name = entry.kind === 'chatgpt' ? `ChatGPT · ${entry.name}` : entry.name
  const peers = instances.filter(
    (item) =>
      item.id !== entry.id &&
      item.kind === entry.kind &&
      item.name.toLocaleLowerCase() === entry.name.toLocaleLowerCase(),
  )
  if (!peers.length) return name
  const detail =
    entry.kind === 'endpoint' &&
    !peers.some((item) => item.kind === 'endpoint' && item.baseUrl === entry.baseUrl)
      ? entry.baseUrl
      : entry.id
  return `${name} · ${detail}`
}

function recentGroups(
  catalog: PickerOption[],
  conversations: readonly Conversation[],
  recentModelKeys: readonly string[],
  currentKey: string,
) {
  const remaining = new Map(catalog.map((option) => [option.key, option]))
  const current = remaining.get(currentKey)
  remaining.delete(currentKey)
  const history = [...conversations].sort((left, right) =>
    right.updatedAt.localeCompare(left.updatedAt),
  )
  const historyKeys = history.flatMap(({ binding, selection }) => {
    if (binding?.modelId)
      return [modelKey({ instanceId: binding.instanceId, modelId: binding.modelId })]
    return selection ? [modelKey(selection)] : []
  })
  const recent = []
  for (const key of [...recentModelKeys, ...historyKeys]) {
    const option = remaining.get(key)
    if (!option) continue
    recent.push(option)
    if (recent.length === recentModelLimit) break
    remaining.delete(key)
  }
  return [
    { label: '当前模型', options: current ? [current] : [] },
    { label: '最近使用', options: recent },
  ]
}

export function ModelPicker(props: ModelPickerProps) {
  const { model, disabled } = props
  const { open, close, detailsProps } = useDetailsMenu()
  const label = model?.target ? `${model.model.provider} / ${model.model.id}` : '选择模型'

  return (
    <details className="model-picker" {...detailsProps}>
      <summary
        role="button"
        aria-label="选择聊天模型"
        aria-description={model?.target ? label : undefined}
        aria-expanded={open}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        title={label}
        onClick={(event) => {
          if (disabled) event.preventDefault()
        }}
      >
        <span className="truncate">{model?.target ? model.model.id : label}</span>
        <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
      </summary>
      {open ? <ModelPickerPanel {...props} onClose={close} /> : null}
    </details>
  )
}

function ModelPickerPanel({
  model,
  disabled,
  hasHistory,
  conversations,
  recentModelKeys,
  onSelect,
  onClose,
}: ModelPickerProps & { onClose: () => void }) {
  const [providerId, setProviderId] = useState('')
  const [search, setSearch] = useState('')
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const [visibleLimit, setVisibleLimit] = useState(pageSize)
  const listId = useId()
  const list = useRef<HTMLDivElement>(null)
  const client = useQueryClient()
  const providersResult = useGetProviders()
  const providers = providersResult.isError ? null : providersResult.data
  const instances = providers?.instances ?? []
  const scope = instances.find(({ id }) => id === providerId)
  const instance = scope ?? instances.find(({ id }) => id === model?.target?.instanceId)
  const { account, ready, models, query } = useProviderCatalog(instance)
  const instanceModels = ready && !(account && query.isError) ? models : []
  const currentKey = model?.target ? modelKey(model.target) : ''
  const sources = instances.map((entry) => ({ entry, label: providerLabel(entry, instances) }))
  const catalog = sources.flatMap<PickerOption>(({ entry, label }, providerIndex) => {
    if ((scope && entry !== scope) || !isProviderReady(entry)) return []
    let directory: readonly ModelDefinition[]
    if (entry === instance) directory = instanceModels
    else if (entry.kind === 'endpoint') directory = entry.models
    else {
      // Choosing a provider loads its catalog. Other accounts contribute already cached models.
      const cached = client.getQueryState<ModelDefinition[]>(
        getListProviderModelsQueryKey(entry.id),
      )
      directory = cached?.status === 'success' ? (cached.data ?? []) : []
    }
    const source = `${label}\n${entry.id}\n${entry.kind === 'endpoint' ? entry.baseUrl : ''}`
    return directory.map(({ id, name }, modelIndex) => {
      const selection = { instanceId: entry.id, modelId: id }
      return {
        selection,
        key: modelKey(selection),
        id: `${listId}-${providerIndex}-${modelIndex}`,
        name,
        detail: name === id ? label : `${label} · ${id}`,
        searchable: `${name}\n${id}\n${source}`.toLocaleLowerCase(),
      }
    })
  })
  const terms = search.toLocaleLowerCase().match(/\S+/gu) ?? []
  const showResults = Boolean(scope || terms.length)
  const results = showResults
    ? catalog.filter(({ searchable }) => terms.every((term) => searchable.includes(term)))
    : []
  const groups = (
    showResults
      ? [{ label: '', options: results.slice(0, visibleLimit) }]
      : recentGroups(catalog, conversations, recentModelKeys, currentKey)
  ).filter(({ options }) => options.length)
  const options = groups.flatMap((group) => group.options)
  const activeIndex = Math.max(
    0,
    options.findIndex(({ key }) => key === highlighted),
  )
  const active = options[activeIndex]
  let status: string | undefined
  if (providersResult.isLoading) status = '正在读取模型…'
  else if (providers && !instances.length)
    status = '暂无可用配置，请先在设置中添加提供商或登录 ChatGPT。'
  else if (instance && !ready) {
    if (account?.status === 'authorizing') status = '该账号正在授权，请完成或取消登录。'
    else if (account?.status === 'busy') status = '该账号正在更新，请稍后再试。'
    else status = '该实例尚未授权，请前往设置更新凭据。'
  } else if (account && query.isPending) status = '正在读取模型目录…'
  else if (instance && !instanceModels.length) {
    status = query.isError
      ? '无法读取模型目录，请重试或前往设置。'
      : '暂无模型，请前往设置添加或获取模型。'
  } else if (terms.length && instances.length && !options.length) status = '没有匹配的可用模型。'

  function resetNavigation() {
    setHighlighted(null)
    setVisibleLimit(pageSize)
    if (list.current) list.current.scrollTop = 0
  }

  function select({ key, selection }: PickerOption) {
    if (disabled) return
    if (key === currentKey) onClose()
    else
      void onSelect(selection).then((success) => {
        if (success) onClose()
      })
  }

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) {
      if (event.key === 'Escape') event.stopPropagation()
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (active) select(active)
      return
    }
    if (!active || disabled || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    event.preventDefault()
    const offset = event.key === 'ArrowDown' ? 1 : -1
    const index = (activeIndex + offset + options.length) % options.length
    const next = options[index]
    if (!next) return
    setHighlighted(next.key)
    document.getElementById(next.id)?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className="model-picker-panel" role="dialog" aria-label="聊天模型选择">
      <header className="flex items-center justify-between gap-3">
        <strong>选择模型</strong>
        <a href={settingsRoutes.models} onClick={onClose}>
          管理模型
        </a>
      </header>
      <SearchField
        autoFocus
        role="combobox"
        aria-label="搜索聊天模型或供应商"
        aria-autocomplete="list"
        aria-expanded={Boolean(options.length)}
        aria-controls={options.length ? listId : undefined}
        aria-activedescendant={disabled ? undefined : active?.id}
        autoComplete="off"
        spellCheck={false}
        placeholder="搜索模型或供应商"
        value={search}
        onChange={(event) => {
          setSearch(event.currentTarget.value)
          resetNavigation()
        }}
        onKeyDown={onSearchKeyDown}
      />
      <p>
        {hasHistory ? '切换会新建对话，原对话和草稿保留。' : '仅用于当前对话，不修改默认模型。'}
      </p>
      {sources.length ? (
        <select
          aria-label="供应商实例"
          value={scope?.id ?? ''}
          disabled={disabled}
          onChange={(event) => {
            setProviderId(event.currentTarget.value)
            resetNavigation()
          }}
        >
          <option value="">所有供应商</option>
          {sources.map(({ entry, label }) => (
            <option key={entry.id} value={entry.id}>
              {label}
            </option>
          ))}
        </select>
      ) : null}
      {options.length ? (
        <div
          id={listId}
          ref={list}
          className="model-picker-options"
          role="listbox"
          aria-label="聊天模型列表"
        >
          {groups.map(({ label, options }) => (
            <div
              key={label}
              role={label ? 'group' : 'presentation'}
              aria-label={label || undefined}
            >
              {label ? (
                <div className="model-picker-group" aria-hidden="true">
                  {label}
                </div>
              ) : null}
              {options.map((option) => (
                <button
                  key={option.key}
                  id={option.id}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  disabled={disabled}
                  aria-selected={option.key === currentKey}
                  data-highlighted={option === active && !disabled}
                  className="model-picker-option"
                  title={`${option.name} · ${option.detail}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => select(option)}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{option.name}</span>
                    <small className="block truncate text-muted-foreground">{option.detail}</small>
                  </span>
                  {option.key === currentKey ? (
                    <Check className="size-4 shrink-0 text-action" aria-hidden="true" />
                  ) : null}
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      {results.length > visibleLimit ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => setVisibleLimit((limit) => limit + pageSize)}
        >
          显示更多模型
        </Button>
      ) : null}
      {status ? <p role="status">{status}</p> : null}
      {providersResult.error ? (
        <div role="alert">
          <p>{providersResult.error.message}</p>
          <button type="button" onClick={() => void providersResult.refetch()}>
            重试
          </button>
        </div>
      ) : null}
    </div>
  )
}
