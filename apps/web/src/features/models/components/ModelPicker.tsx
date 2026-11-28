import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, ChevronLeft, ChevronRight, SlidersHorizontal } from 'lucide-react'
import {
  getListProviderModelsQueryKey,
  useGetProviders,
  type Conversation,
  type ModelDefinition,
  type ModelRef,
  type ModelStatus,
  type ProviderInstanceView,
} from '@/api'
import { SearchField, Select, useDetailsMenu } from '@/components'
import {
  isProviderReady,
  matchesCatalog,
  modelKey,
  providerHost,
  recentModelLimit,
  useProviderCatalog,
} from '../catalog'

type ModelPickerProps = {
  model: ModelStatus | null
  settingsHref: string
  accountsSettingsHref: string
  disabled: boolean
  locked?: boolean
  disabledReason?: string | undefined
  opensNewDraft?: boolean
  conversations: readonly Conversation[]
  recentModelKeys: readonly string[]
  placement?: 'up' | 'down'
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
  const host = entry.kind === 'endpoint' ? providerHost(entry.baseUrl) : ''
  const detail =
    entry.kind === 'endpoint' &&
    host &&
    !peers.some((item) => item.kind === 'endpoint' && providerHost(item.baseUrl) === host)
      ? host
      : entry.id
  return `${name} · ${detail}`
}

function splitModelGroups(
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
  const recent: PickerOption[] = []
  for (const key of [...recentModelKeys, ...historyKeys]) {
    const option = remaining.get(key)
    if (!option) continue
    recent.push(option)
    remaining.delete(key)
    if (recent.length === recentModelLimit) break
  }
  return {
    current,
    recent,
    others: [...remaining.values()],
  }
}

export function ModelPicker(props: ModelPickerProps) {
  const { model, disabled, locked = false, disabledReason } = props
  const { open, close, detailsProps } = useDetailsMenu()
  const label = model?.target ? `${model.model.provider} / ${model.model.id}` : '选择模型'
  const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label

  return (
    <details className="details-menu model-picker" {...detailsProps}>
      <summary
        role="button"
        className="model-trigger"
        data-locked={locked || undefined}
        aria-label="选择聊天模型"
        aria-description={disabled && disabledReason ? title : model?.target ? label : undefined}
        aria-expanded={open}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        title={title}
        onClick={(event) => {
          if (disabled) event.preventDefault()
        }}
      >
        <span className="active-model">{model?.target ? model.model.id : label}</span>
        {!locked ? <ChevronDown aria-hidden="true" /> : null}
      </summary>
      {open ? <ModelPickerPanel {...props} onClose={close} /> : null}
    </details>
  )
}

function ModelPickerPanel({
  model,
  settingsHref,
  accountsSettingsHref,
  disabled,
  opensNewDraft = false,
  conversations,
  recentModelKeys,
  placement = 'up',
  onSelect,
  onClose,
}: ModelPickerProps & { onClose: () => void }) {
  const [providerId, setProviderId] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const listId = useId()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const client = useQueryClient()
  const providersResult = useGetProviders()
  const providers = providersResult.isError ? null : providersResult.data
  const instances = providers?.instances ?? []
  const hasAccounts = instances.some(({ kind }) => kind === 'chatgpt')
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
  const filtering = Boolean(scope || terms.length)
  const split = splitModelGroups(catalog, conversations, recentModelKeys, currentKey)
  const pagedPool = filtering
    ? catalog.filter(({ searchable }) => terms.every((term) => searchable.includes(term)))
    : split.others
  const lastPage = Math.max(0, Math.ceil(pagedPool.length / pageSize) - 1)
  const shownPage = Math.min(page, lastPage)
  const pageStart = shownPage * pageSize
  const pagedSlice = pagedPool.slice(pageStart, pageStart + pageSize)
  const groups = (
    filtering
      ? [{ label: '', options: pagedSlice }]
      : [
          { label: '当前模型', options: split.current ? [split.current] : [] },
          { label: '最近使用', options: split.recent },
          { label: '其他模型', options: pagedSlice },
        ]
  ).filter(({ options }) => options.length)
  const options = groups.flatMap((group) => group.options)
  const activeIndex = Math.max(
    0,
    options.findIndex(({ key }) => key === highlighted),
  )
  const active = options[activeIndex]
  const fetchModels = instances.some(
    (entry) =>
      entry.kind === 'endpoint' &&
      !entry.models.length &&
      matchesCatalog(search, entry.name, entry.id, providerHost(entry.baseUrl)),
  )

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

  function goToPage(next: number) {
    setPage(next)
    setHighlighted(null)
    if (list.current) list.current.scrollTop = 0
  }

  function resetNavigation() {
    goToPage(0)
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
    <div
      className="details-menu-panel model-picker-panel"
      data-placement={placement}
      role="dialog"
      aria-label="聊天模型选择"
    >
      <SearchField
        ref={input}
        className="model-picker-search"
        autoFocus
        role="combobox"
        aria-label="搜索聊天模型或供应商"
        aria-autocomplete="list"
        aria-expanded={Boolean(options.length)}
        aria-controls={options.length ? listId : undefined}
        aria-activedescendant={disabled ? undefined : active?.id}
        autoComplete="off"
        spellCheck={false}
        placeholder="搜索模型名、ID 或提供商"
        clearLabel="清除模型搜索"
        value={search}
        onClear={
          search
            ? () => {
                setSearch('')
                resetNavigation()
                input.current?.focus()
              }
            : undefined
        }
        onChange={(event) => {
          setSearch(event.currentTarget.value)
          resetNavigation()
        }}
        onKeyDown={onSearchKeyDown}
      />
      {sources.length > 0 ? (
        <Select
          className="model-picker-scope"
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
        </Select>
      ) : null}
      {opensNewDraft && !disabled ? (
        <p className="model-picker-note">选择其他模型将开启新对话，当前草稿会保留。</p>
      ) : null}
      {options.length ? (
        <div
          id={listId}
          ref={list}
          className="model-picker-list"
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
                <div className="model-picker-label" aria-hidden="true">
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
                  className="model-picker-row"
                  title={`${option.name} · ${option.detail}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => select(option)}
                >
                  <span className="model-picker-option">
                    <span>{option.name}</span>
                    <small>{option.detail}</small>
                  </span>
                  {option.key === currentKey ? (
                    <span className="model-picker-check">
                      <Check aria-hidden="true" />
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      {status ? (
        <p className="model-picker-empty" role="status">
          {status}
        </p>
      ) : null}
      {providersResult.error ? (
        <div className="model-picker-error" role="alert">
          <p>{providersResult.error.message}</p>
          <button type="button" onClick={() => void providersResult.refetch()}>
            重试
          </button>
        </div>
      ) : null}
      {lastPage > 0 ? (
        <div className="model-picker-pages" aria-label="模型分页">
          <span role="status">
            {pageStart + 1}–{Math.min(pageStart + pageSize, pagedPool.length)} / {pagedPool.length}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label="上一页"
            disabled={!shownPage}
            onClick={() => goToPage(shownPage - 1)}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="下一页"
            disabled={shownPage === lastPage}
            onClick={() => goToPage(shownPage + 1)}
          >
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      ) : null}
      <div className="model-picker-footer">
        {providers?.chatgpt.enabled && !hasAccounts ? (
          <a href={accountsSettingsHref} className="model-picker-action" onClick={onClose}>
            使用 ChatGPT 登录
          </a>
        ) : null}
        {fetchModels ? (
          <a href={settingsHref} className="model-picker-action" onClick={onClose}>
            获取模型
          </a>
        ) : null}
        <a href={settingsHref} className="model-picker-action" onClick={onClose}>
          <SlidersHorizontal aria-hidden="true" />
          管理模型
        </a>
      </div>
    </div>
  )
}
