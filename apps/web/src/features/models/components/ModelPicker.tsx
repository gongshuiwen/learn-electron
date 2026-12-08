import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, Loader2, Lock, Search, SlidersHorizontal, Star, X } from 'lucide-react'
import {
  getListProviderModelsQueryKey,
  useGetProviders,
  type Conversation,
  type ModelDefinition,
  type ModelRef,
  type ModelStatus,
  type ProviderInstanceView,
} from '@/api'
import { useDismissableLayer } from '@/components'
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
  chatgptSettingsHref?: string | undefined
  disabled: boolean
  locked?: boolean
  disabledReason?: string | undefined
  opensNewDraft?: boolean
  hasImageAttachments?: boolean
  conversations: readonly Conversation[]
  recentModelKeys: readonly string[]
  placement?: 'up' | 'down'
  onSelect: (selection: ModelRef) => Promise<boolean>
}

type PickerOption = {
  selection: ModelRef
  key: string
  id: string
  modelId: string
  name: string
  providerLabel: string
  supportsImages: boolean
  supportsThinking: boolean
  contextWindow: number
  maxOutputTokens: number
  searchable: string
}

const recentRailId = '__recent__'

function formatTokenCount(tokens: number): string {
  if (tokens >= 1_000_000) {
    const millions = Math.round(tokens / 100_000) / 10
    return `${millions}M`
  }
  if (tokens >= 1024 && tokens % 1024 === 0) return `${tokens / 1024}K`
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`
  return String(tokens)
}

function formatOptionDetail(option: PickerOption): string {
  const parts = [option.modelId, formatTokenCount(option.contextWindow)]
  if (option.supportsImages) parts.push('支持图片')
  if (option.supportsThinking) parts.push('支持思考')
  return parts.join(' · ')
}

function providerUnreadyHint(entry: ProviderInstanceView): string {
  if (entry.kind === 'chatgpt') {
    if (entry.status === 'authorizing') return '正在授权'
    if (entry.status === 'busy') return '正在更新'
    return '尚未授权'
  }
  return '缺少凭据'
}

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

function collectQuickOptions(
  catalog: PickerOption[],
  conversations: readonly Conversation[],
  recentModelKeys: readonly string[],
  currentKey: string,
): PickerOption[] {
  const remaining = new Map(catalog.map((option) => [option.key, option]))
  const quick: PickerOption[] = []
  const current = remaining.get(currentKey)
  if (current) {
    quick.push(current)
    remaining.delete(currentKey)
  }
  const history = [...conversations].sort((left, right) =>
    right.updatedAt.localeCompare(left.updatedAt),
  )
  const historyKeys = history.flatMap(({ binding, selection }) => {
    if (binding?.modelId)
      return [modelKey({ instanceId: binding.instanceId, modelId: binding.modelId })]
    return selection ? [modelKey(selection)] : []
  })
  let recentCount = 0
  for (const key of [...recentModelKeys, ...historyKeys]) {
    const option = remaining.get(key)
    if (!option) continue
    quick.push(option)
    remaining.delete(key)
    if (++recentCount === recentModelLimit) break
  }
  return quick
}

function rankSearchMatches(
  options: PickerOption[],
  terms: readonly string[],
  currentKey: string,
  recentSet: ReadonlySet<string>,
): PickerOption[] {
  const phrase = terms.join(' ')
  const score = (option: PickerOption): number => {
    const lowerName = option.name.toLocaleLowerCase()
    const lowerId = option.modelId.toLocaleLowerCase()
    let rank = 0
    if (lowerName === phrase || lowerId === phrase) rank += 100
    else if (lowerName.startsWith(phrase) || lowerId.startsWith(phrase)) rank += 60
    if (option.key === currentKey) rank += 20
    if (recentSet.has(option.key)) rank += 10
    return rank
  }
  return [...options].sort((left, right) => score(right) - score(left))
}

export function ModelPicker(props: ModelPickerProps) {
  const { model, disabled, locked = false, disabledReason } = props
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const label = model?.target ? `${model.model.provider} / ${model.model.id}` : '选择模型'
  const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label
  const unconfigured = Boolean(model && !model.configured && !locked)

  const close = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div className="model-picker">
      <button
        ref={triggerRef}
        type="button"
        className="model-trigger"
        data-locked={locked || undefined}
        data-open={open || undefined}
        aria-label="选择聊天模型"
        aria-description={disabled && disabledReason ? title : model?.target ? label : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        title={title}
        onClick={() => {
          if (disabled && !open) return
          setOpen((previous) => !previous)
        }}
      >
        {locked ? <Lock className="model-lock-icon" aria-hidden="true" /> : null}
        {unconfigured ? <span className="model-status-dot" aria-hidden="true" /> : null}
        <span className="active-model">{model?.target ? model.model.id : label}</span>
        {!locked ? <ChevronDown aria-hidden="true" /> : null}
      </button>
      {open ? <ModelPickerPanel {...props} triggerRef={triggerRef} onClose={close} /> : null}
    </div>
  )
}

function ModelPickerPanel({
  model,
  settingsHref,
  chatgptSettingsHref,
  disabled,
  opensNewDraft = false,
  hasImageAttachments = false,
  conversations,
  recentModelKeys,
  placement = 'up',
  triggerRef,
  onSelect,
  onClose,
}: ModelPickerProps & {
  triggerRef: RefObject<HTMLButtonElement | null>
  onClose: (restoreFocus?: boolean) => void
}) {
  const [selectedRail, setSelectedRail] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [visionOnly, setVisionOnly] = useState(false)
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const [selectingKey, setSelectingKey] = useState<string | null>(null)
  const [selectError, setSelectError] = useState<string | null>(null)
  const [panelStyle, setPanelStyle] = useState<CSSProperties | undefined>(undefined)
  const [resolvedPlacement, setResolvedPlacement] = useState<'up' | 'down'>(placement)
  const listId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const lastPointer = useRef({ x: -1, y: -1 })
  const client = useQueryClient()

  const providersResult = useGetProviders()
  const providers = providersResult.isError ? null : providersResult.data
  const instances = providers?.instances ?? []
  const hasAccounts = instances.some(({ kind }) => kind === 'chatgpt')
  const sources = instances.map((entry) => ({ entry, label: providerLabel(entry, instances) }))
  const multi = sources.length > 1
  const currentKey = model?.target ? modelKey(model.target) : ''
  const terms = search.normalize('NFKC').toLocaleLowerCase().match(/\S+/gu) ?? []
  const searching = terms.length > 0

  const validSelectedRail =
    selectedRail === recentRailId
      ? multi
        ? recentRailId
        : null
      : selectedRail && instances.some(({ id }) => id === selectedRail)
        ? selectedRail
        : null

  const scopeForQuery =
    !searching && validSelectedRail && validSelectedRail !== recentRailId
      ? instances.find(({ id }) => id === validSelectedRail)
      : !multi
        ? instances[0]
        : !validSelectedRail && !model?.target
          ? (instances.find((entry) => isProviderReady(entry)) ?? instances[0])
          : undefined
  const instance = scopeForQuery ?? instances.find(({ id }) => id === model?.target?.instanceId)
  const { account, ready, models, query } = useProviderCatalog(instance)
  const instanceModels = ready && !(account && query.isError) ? models : []

  const fullCatalog = sources.flatMap<PickerOption>(({ entry, label }, providerIndex) => {
    if (!isProviderReady(entry)) return []
    let directory: readonly ModelDefinition[]
    if (entry === instance) directory = instanceModels
    else if (entry.kind === 'endpoint') directory = entry.models
    else {
      // Selecting a provider loads its catalog; other accounts contribute already cached models.
      const cached = client.getQueryState<ModelDefinition[]>(
        getListProviderModelsQueryKey(entry.id),
      )
      directory = cached?.status === 'success' ? (cached.data ?? []) : []
    }
    const source = `${label}\n${entry.id}\n${entry.kind === 'endpoint' ? entry.baseUrl : ''}`
    return directory.map(
      (
        { id, name, supportsImages, thinkingLevels, contextWindow, maxOutputTokens },
        modelIndex,
      ) => {
        const selection = { instanceId: entry.id, modelId: id }
        return {
          selection,
          key: modelKey(selection),
          id: `${listId}-${providerIndex}-${modelIndex}`,
          modelId: id,
          name,
          providerLabel: label,
          supportsImages: Boolean(supportsImages),
          supportsThinking: Boolean(thinkingLevels?.length),
          contextWindow,
          maxOutputTokens,
          searchable: `${name}\n${id}\n${source}`.normalize('NFKC').toLocaleLowerCase(),
        }
      },
    )
  })

  const quickOptions = collectQuickOptions(fullCatalog, conversations, recentModelKeys, currentKey)
  const hasQuickTab = multi && quickOptions.length > 0
  const fallbackRail = hasQuickTab
    ? recentRailId
    : (instances.find(({ id }) => id === model?.target?.instanceId)?.id ??
      instances.find((entry) => isProviderReady(entry))?.id ??
      instances[0]?.id ??
      '')
  const activeRail = validSelectedRail ?? fallbackRail
  const activeScope =
    !searching && activeRail && activeRail !== recentRailId
      ? instances.find(({ id }) => id === activeRail)
      : undefined
  const showRail = multi && !searching
  const showProviderColumn = searching || activeRail === recentRailId

  const recentKeySet = new Set(quickOptions.map(({ key }) => key))
  const filterByVision = hasImageAttachments && visionOnly
  let options: PickerOption[]
  if (searching) {
    const matched = fullCatalog.filter(
      (option) =>
        (!filterByVision || option.supportsImages) &&
        terms.every((term) => option.searchable.includes(term)),
    )
    options = rankSearchMatches(matched, terms, currentKey, recentKeySet)
  } else if (activeRail === recentRailId) {
    options = filterByVision ? quickOptions.filter((option) => option.supportsImages) : quickOptions
  } else if (activeScope) {
    options = fullCatalog.filter(
      (option) =>
        option.selection.instanceId === activeScope.id &&
        (!filterByVision || option.supportsImages),
    )
  } else {
    options = []
  }

  const duplicateNames = new Set<string>()
  const seenNames = new Set<string>()
  for (const option of options) {
    const normalized = option.name.toLocaleLowerCase()
    if (seenNames.has(normalized)) duplicateNames.add(normalized)
    else seenNames.add(normalized)
  }

  const activeIndex = options.length
    ? Math.max(
        0,
        options.findIndex(({ key }) => key === highlighted),
      )
    : -1
  const active = activeIndex >= 0 ? options[activeIndex] : undefined
  const inspected = active ?? options.find(({ key }) => key === currentKey)
  const fetchModels = instances.some(
    (entry) =>
      entry.kind === 'endpoint' &&
      !entry.models.length &&
      matchesCatalog(search, entry.name, entry.id, providerHost(entry.baseUrl)),
  )

  const inspectedInstance = activeScope ?? (!options.length ? instance : undefined)
  const inspectedAccount = inspectedInstance?.kind === 'chatgpt' ? inspectedInstance : undefined
  const inspectedReady = isProviderReady(inspectedInstance)
  const inspectedQueryError = Boolean(
    inspectedInstance && inspectedInstance === instance && inspectedAccount && query.isError,
  )
  const inspectedQueryPending = Boolean(
    inspectedInstance && inspectedInstance === instance && inspectedAccount && query.isPending,
  )

  let status: string | undefined
  let canRetryCatalog = false
  if (providersResult.isLoading) status = '正在读取模型…'
  else if (providers && !instances.length)
    status = '暂无可用配置，请先在设置中添加提供商或登录 ChatGPT。'
  else if (inspectedInstance && !inspectedReady) {
    if (inspectedAccount?.status === 'authorizing') status = '该账号正在授权，请完成或取消登录。'
    else if (inspectedAccount?.status === 'busy') status = '该账号正在更新，请稍后再试。'
    else status = '该实例尚未授权，请前往设置更新凭据。'
  } else if (inspectedQueryPending) status = '正在读取模型目录…'
  else if (inspectedQueryError) {
    status = '无法读取模型目录，请重试或前往设置。'
    canRetryCatalog = true
  } else if (!options.length) {
    if (searching || filterByVision) status = '没有匹配的可用模型。'
    else if (inspectedInstance) status = '暂无模型，请前往设置添加或获取模型。'
    else if (providers) status = '暂无可用模型，请前往设置添加提供商或获取模型。'
  }

  const busy = disabled || Boolean(selectingKey)

  useLayoutEffect(() => {
    const updatePosition = () => {
      const trigger = triggerRef.current
      if (!trigger) return
      const anchor = trigger.closest('.composer-cluster') ?? trigger.closest('.composer') ?? trigger
      const anchorRect = anchor.getBoundingClientRect()
      const triggerRect = trigger.getBoundingClientRect()
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight
      const isNarrow = viewportWidth <= 560
      const targetWidth = multi ? 464 : 340
      const width = isNarrow
        ? Math.max(240, Math.min(anchorRect.width, viewportWidth - 24))
        : Math.min(targetWidth, viewportWidth - 24)
      const rawLeft = isNarrow ? anchorRect.left : triggerRect.left
      const left = Math.max(8, Math.min(rawLeft, viewportWidth - width - 8))

      const margin = 8
      const edgeGap = 10
      const spaceAbove = Math.max(0, anchorRect.top - margin - edgeGap)
      const spaceBelow = Math.max(0, viewportHeight - anchorRect.bottom - margin - edgeGap)
      const openDown =
        placement === 'down'
          ? spaceBelow >= 240 || spaceBelow >= spaceAbove
          : spaceAbove < 200 && spaceBelow > spaceAbove
      const available = openDown ? spaceBelow : spaceAbove
      const height = Math.max(0, Math.min(360, Math.floor(available)))

      setResolvedPlacement(openDown ? 'down' : 'up')
      setPanelStyle(
        openDown
          ? { position: 'fixed', top: anchorRect.bottom + margin, left, width, height }
          : {
              position: 'fixed',
              bottom: viewportHeight - anchorRect.top + margin,
              left,
              width,
              height,
            },
      )
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    const composer =
      triggerRef.current?.closest('.composer-cluster') ?? triggerRef.current?.closest('.composer')
    const observer = composer ? new ResizeObserver(updatePosition) : null
    if (composer && observer) observer.observe(composer)
    return () => {
      window.removeEventListener('resize', updatePosition)
      observer?.disconnect()
    }
  }, [multi, placement, triggerRef])

  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  const { onBlur: onPanelBlur } = useDismissableLayer({
    open: true,
    refs: [panelRef, triggerRef],
    onDismiss: (reason) => onClose(reason === 'escape'),
  })

  function resetListScroll() {
    setHighlighted(null)
    if (listRef.current) listRef.current.scrollTop = 0
  }

  function select(option: PickerOption) {
    if (busy) return
    if (option.key === currentKey) {
      onClose(true)
      return
    }
    setSelectError(null)
    setSelectingKey(option.key)
    void onSelect(option.selection).then((success) => {
      if (success) onClose(true)
      else {
        setSelectingKey(null)
        setSelectError(`无法切换到 ${option.name}，请重试或选择其他模型。`)
      }
    })
  }

  function onRailKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const railOrder = [
      ...(hasQuickTab ? [recentRailId] : []),
      ...sources.map(({ entry }) => entry.id),
    ]
    if (railOrder.length <= 1) return
    const currentIndex = railOrder.indexOf(activeRail)
    if (currentIndex < 0) return
    let nextIndex: number
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight')
      nextIndex = (currentIndex + 1) % railOrder.length
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft')
      nextIndex = (currentIndex - 1 + railOrder.length) % railOrder.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = railOrder.length - 1
    else return

    event.preventDefault()
    const nextRail = railOrder[nextIndex]
    if (!nextRail) return
    setSelectedRail(nextRail)
    setSelectError(null)
    resetListScroll()
    const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    const targetTab = tabs[nextIndex]
    targetTab?.focus({ preventScroll: true })
    targetTab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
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
    if (!options.length || busy) return
    let nextIndex: number
    if (event.key === 'ArrowDown') nextIndex = (activeIndex + 1) % options.length
    else if (event.key === 'ArrowUp')
      nextIndex = (activeIndex - 1 + options.length) % options.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = options.length - 1
    else return

    event.preventDefault()
    const next = options[nextIndex]
    if (!next) return
    setHighlighted(next.key)
    document.getElementById(next.id)?.scrollIntoView({ block: 'nearest' })
  }

  return createPortal(
    <div
      ref={panelRef}
      className="details-menu-panel model-picker-panel"
      style={panelStyle}
      data-placement={resolvedPlacement}
      data-split={showRail || undefined}
      role="dialog"
      aria-label="聊天模型选择"
      onBlur={onPanelBlur}
    >
      <div className="model-picker-search-bar">
        <Search className="model-picker-search-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="搜索聊天模型或提供商"
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={options.length > 0 ? listId : undefined}
          aria-activedescendant={busy ? undefined : active?.id}
          autoComplete="off"
          spellCheck={false}
          placeholder="搜索模型名、ID 或提供商"
          value={search}
          onChange={(event) => {
            setSearch(event.currentTarget.value)
            resetListScroll()
          }}
          onKeyDown={onSearchKeyDown}
        />
        {searching && options.length > 0 ? (
          <span className="model-picker-search-count" aria-hidden="true">
            {options.length}
          </span>
        ) : null}
        {search ? (
          <button
            type="button"
            className="search-clear"
            aria-label="清除模型搜索"
            onClick={() => {
              setSearch('')
              resetListScroll()
              inputRef.current?.focus({ preventScroll: true })
            }}
          >
            <X aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {selectError ? (
        <div className="model-picker-strip" data-kind="error" role="alert">
          <span>{selectError}</span>
        </div>
      ) : hasImageAttachments ? (
        <div className="model-picker-strip">
          <span>草稿含图片附件</span>
          <button
            type="button"
            className="model-picker-strip-action"
            aria-pressed={visionOnly}
            onClick={() => {
              setVisionOnly((previous) => !previous)
              resetListScroll()
              inputRef.current?.focus({ preventScroll: true })
            }}
          >
            {visionOnly ? '显示全部' : '仅看支持图片'}
          </button>
        </div>
      ) : null}

      <div className="model-picker-body">
        {showRail ? (
          <div
            className="model-picker-rail"
            role="tablist"
            aria-label="提供商列表"
            onKeyDown={onRailKeyDown}
          >
            {hasQuickTab ? (
              <>
                <button
                  type="button"
                  role="tab"
                  tabIndex={activeRail === recentRailId ? 0 : -1}
                  className="model-picker-rail-item"
                  aria-selected={activeRail === recentRailId}
                  onClick={() => {
                    setSelectedRail(recentRailId)
                    setSelectError(null)
                    resetListScroll()
                    inputRef.current?.focus({ preventScroll: true })
                  }}
                >
                  <Star className="model-picker-rail-star" aria-hidden="true" />
                  <span className="truncate">常用</span>
                </button>
                <div className="model-picker-rail-sep" role="separator" />
              </>
            ) : null}
            {sources.map(({ entry, label }) => {
              const entryReady = isProviderReady(entry)
              const isCurrentProvider = entry.id === model?.target?.instanceId
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="tab"
                  tabIndex={activeRail === entry.id ? 0 : -1}
                  className="model-picker-rail-item"
                  aria-selected={activeRail === entry.id}
                  title={entryReady ? label : `${label} · ${providerUnreadyHint(entry)}`}
                  onClick={(event) => {
                    setSelectedRail(entry.id)
                    setSelectError(null)
                    resetListScroll()
                    event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                    inputRef.current?.focus({ preventScroll: true })
                  }}
                >
                  <span className="truncate">{label}</span>
                  {!entryReady ? (
                    <span className="model-picker-rail-dot" data-kind="warn" aria-hidden="true" />
                  ) : isCurrentProvider ? (
                    <span
                      className="model-picker-rail-dot"
                      data-kind="current"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              )
            })}
          </div>
        ) : null}

        <div className="model-picker-pane">
          {options.length > 0 ? (
            <div
              id={listId}
              ref={listRef}
              className="model-picker-list"
              role="listbox"
              aria-label="聊天模型列表"
            >
              {options.map((option) => {
                const isCurrent = option.key === currentKey
                const isSelecting = option.key === selectingKey
                const isIncompatible = hasImageAttachments && !option.supportsImages
                const showDisambiguator =
                  !showProviderColumn &&
                  option.modelId !== option.name &&
                  duplicateNames.has(option.name.toLocaleLowerCase())
                const trailingMeta = isIncompatible
                  ? '不支持图片'
                  : showProviderColumn
                    ? option.providerLabel
                    : showDisambiguator
                      ? option.modelId
                      : ''

                return (
                  <button
                    key={option.key}
                    id={option.id}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    disabled={busy}
                    aria-selected={isCurrent}
                    data-current={isCurrent || undefined}
                    data-highlighted={
                      option === active && !busy && (highlighted !== null || !isCurrent)
                        ? 'true'
                        : undefined
                    }
                    data-incompatible={isIncompatible || undefined}
                    className="model-picker-row"
                    title={`${option.name} · ${option.providerLabel} · ${option.modelId}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onPointerMove={(event) => {
                      if (
                        event.clientX === lastPointer.current.x &&
                        event.clientY === lastPointer.current.y
                      )
                        return
                      lastPointer.current = { x: event.clientX, y: event.clientY }
                      if (option.key !== highlighted) setHighlighted(option.key)
                    }}
                    onClick={() => select(option)}
                  >
                    <span className="model-picker-name">{option.name}</span>
                    {trailingMeta ? (
                      <span
                        className="model-picker-meta"
                        data-mono={showDisambiguator || undefined}
                      >
                        {trailingMeta}
                      </span>
                    ) : null}
                    <span className="option-indicator" aria-hidden="true">
                      {isSelecting ? (
                        <Loader2 className="animate-spin" />
                      ) : isCurrent ? (
                        <Check />
                      ) : null}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : null}

          {status ? (
            <div className="model-picker-empty">
              <p role="status">{status}</p>
              {canRetryCatalog ? (
                <button
                  type="button"
                  className="model-picker-inline-action"
                  onClick={() => void query.refetch()}
                >
                  重试
                </button>
              ) : searching || filterByVision ? (
                <button
                  type="button"
                  className="model-picker-inline-action"
                  onClick={() => {
                    setSearch('')
                    setVisionOnly(false)
                    resetListScroll()
                    inputRef.current?.focus({ preventScroll: true })
                  }}
                >
                  重置筛选
                </button>
              ) : null}
            </div>
          ) : null}

          {providersResult.error ? (
            <div className="model-picker-error" role="alert">
              <p>{providersResult.error.message}</p>
              <button type="button" onClick={() => void providersResult.refetch()}>
                重试
              </button>
            </div>
          ) : null}

          {opensNewDraft && !selectError ? (
            <p className="model-picker-hint">选择其他模型将开启新对话，当前草稿会保留。</p>
          ) : null}
        </div>
      </div>

      <div className="model-picker-footer">
        <span
          className="model-picker-detail"
          title={
            inspected ? `${inspected.providerLabel} · ${formatOptionDetail(inspected)}` : undefined
          }
        >
          {inspected ? formatOptionDetail(inspected) : ''}
        </span>
        <div className="model-picker-actions">
          {providers?.chatgpt.enabled && !hasAccounts ? (
            <a
              href={chatgptSettingsHref ?? `${settingsHref}?add=chatgpt`}
              className="model-picker-action"
              onClick={() => onClose(false)}
            >
              使用 ChatGPT 登录
            </a>
          ) : null}
          {fetchModels ? (
            <a href={settingsHref} className="model-picker-action" onClick={() => onClose(false)}>
              获取模型
            </a>
          ) : null}
          <a href={settingsHref} className="model-picker-action" onClick={() => onClose(false)}>
            <SlidersHorizontal aria-hidden="true" />
            管理模型
          </a>
        </div>
      </div>
    </div>,
    document.body,
  )
}
