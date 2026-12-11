import { useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Loader2, Lock, Search, SlidersHorizontal, Star, X } from 'lucide-react'
import {
  getListProviderModelsQueryKey,
  useGetProviders,
  type Conversation,
  type ModelDefinition,
  type ModelRef,
  type ModelStatus,
  type ProviderInstanceView,
} from '@/api'
import {
  Button,
  ComposerTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Separator,
  Tabs,
  TabsList,
  TabsTrigger,
  useComposerPopoverAnchor,
} from '@/components'
import { cn } from '@/lib'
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
  const { model, disabled, locked = false, disabledReason, placement = 'up' } = props
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const anchor = useComposerPopoverAnchor(triggerRef, { narrowMatchContainer: true })
  const label = model?.target ? `${model.model.provider} / ${model.model.id}` : '选择模型'
  const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label
  const unconfigured = Boolean(model && !model.configured && !locked)

  return (
    <div className="min-w-0">
      <Popover
        open={open}
        onOpenChange={(next, details) => {
          if (disabled && next) return
          if (
            !next &&
            details.reason === 'escape-key' &&
            details.event instanceof KeyboardEvent &&
            details.event.isComposing
          ) {
            details.cancel()
            return
          }
          setOpen(next)
        }}
      >
        <PopoverTrigger
          render={
            <ComposerTrigger
              ref={triggerRef}
              className="data-[locked=true]:cursor-default data-[locked=true]:text-muted-foreground @max-[521px]/chat-primary:gap-1 @max-[521px]/chat-primary:px-[7px] @max-[521px]/chat-primary:text-xs"
              tone="default"
              open={open}
              showChevron={!locked}
              data-locked={locked || undefined}
              aria-label="选择聊天模型"
              aria-description={
                disabled && disabledReason ? title : model?.target ? label : undefined
              }
              aria-haspopup="dialog"
              aria-disabled={disabled}
              tabIndex={disabled ? -1 : 0}
              title={title}
            />
          }
        >
          {locked ? (
            <Lock
              data-slot="model-lock-icon"
              className="size-3.5 shrink-0 text-muted-foreground opacity-80"
              aria-hidden="true"
            />
          ) : null}
          {unconfigured ? (
            <span
              className="size-1.5 shrink-0 rounded-full bg-destructive-text"
              aria-hidden="true"
            />
          ) : null}
          <span className="max-w-[min(200px,34cqi)] truncate max-[800px]:max-w-[160px] @max-[521px]/chat-primary:max-w-[min(124px,32cqi)]">
            {model?.target ? model.model.id : label}
          </span>
        </PopoverTrigger>
        {open ? (
          <ModelPickerPanel
            {...props}
            placement={placement}
            anchor={anchor}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </Popover>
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
  placement,
  anchor,
  onSelect,
  onClose,
}: ModelPickerProps & {
  placement: 'up' | 'down'
  anchor: ReturnType<typeof useComposerPopoverAnchor>
  onClose: () => void
}) {
  const [selectedRail, setSelectedRail] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [visionOnly, setVisionOnly] = useState(false)
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const [selectingKey, setSelectingKey] = useState<string | null>(null)
  const [selectError, setSelectError] = useState<string | null>(null)
  const listId = useId()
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

  function resetListScroll() {
    setHighlighted(null)
    if (listRef.current) listRef.current.scrollTop = 0
  }

  function select(option: PickerOption) {
    if (busy) return
    if (option.key === currentKey) {
      onClose()
      return
    }
    setSelectError(null)
    setSelectingKey(option.key)
    void onSelect(option.selection).then((success) => {
      if (success) onClose()
      else {
        setSelectingKey(null)
        setSelectError(`无法切换到 ${option.name}，请重试或选择其他模型。`)
      }
    })
  }

  function onSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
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

  return (
    <PopoverContent
      anchor={anchor}
      side={placement === 'down' ? 'bottom' : 'top'}
      align="start"
      sideOffset={8}
      collisionPadding={8}
      initialFocus={inputRef}
      role="dialog"
      aria-label="聊天模型选择"
      data-split={showRail || undefined}
      className={cn(
        'flex h-[min(360px,var(--available-height))] flex-col overflow-hidden rounded-lg p-0',
        multi ? 'w-[min(464px,calc(100vw-24px))]' : 'w-[min(340px,calc(100vw-24px))]',
      )}
    >
      <div className="group/search flex shrink-0 items-center gap-2 border-b border-border px-3 transition-colors duration-100 focus-within:border-b-primary-text/25">
        <Search
          className="size-4 shrink-0 text-muted-foreground transition-colors duration-100 group-focus-within/search:text-muted-foreground"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          className="h-10 w-full min-w-0 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-none"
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
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums" aria-hidden="true">
            {options.length}
          </span>
        ) : null}
        {search ? (
          <button
            type="button"
            className="grid size-6 shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground [&_svg]:size-4 [&_svg]:text-current"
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
        <div
          className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-destructive-soft px-3 py-1.5 text-xs leading-[1.45] text-destructive-text"
          data-kind="error"
          role="alert"
        >
          <span>{selectError}</span>
        </div>
      ) : hasImageAttachments ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-sidebar px-3 py-1.5 text-xs leading-[1.45] text-muted-foreground">
          <span>草稿含图片附件</span>
          <button
            type="button"
            className="shrink-0 font-medium text-primary-text hover:underline"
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

      <div className="flex min-h-0 flex-1 overflow-hidden max-[560px]:flex-col">
        {showRail ? (
          <Tabs
            orientation="vertical"
            value={activeRail}
            className="flex shrink-0"
            onValueChange={(nextValue) => {
              setSelectedRail(String(nextValue))
              setSelectError(null)
              resetListScroll()
            }}
          >
            <TabsList
              variant="line"
              activateOnFocus
              className="thin-scroll flex h-full w-[156px] shrink-0 flex-col items-stretch justify-start gap-0.5 overflow-y-auto overscroll-contain rounded-none border-e border-border bg-sidebar/68 p-1.5 max-[560px]:no-scrollbar max-[560px]:h-auto max-[560px]:w-full max-[560px]:flex-row max-[560px]:items-center max-[560px]:overflow-x-auto max-[560px]:overflow-y-hidden max-[560px]:border-e-0 max-[560px]:border-b max-[560px]:bg-transparent max-[560px]:px-2 max-[560px]:py-1.5 max-[560px]:[scroll-padding-inline:8px]"
              aria-label="提供商列表"
            >
              {hasQuickTab ? (
                <>
                  <TabsTrigger
                    value={recentRailId}
                    className="group flex h-auto min-h-8 w-full flex-none px-2 py-1 font-normal after:hidden hover:bg-accent aria-selected:bg-accent aria-selected:font-medium aria-selected:text-foreground data-active:bg-accent dark:data-active:bg-accent max-[560px]:min-h-7 max-[560px]:w-auto max-[560px]:px-2.5 max-[560px]:whitespace-nowrap"
                    onClick={() => inputRef.current?.focus({ preventScroll: true })}
                  >
                    <Star
                      className="size-3.5 shrink-0 text-muted-foreground group-aria-selected:text-foreground"
                      aria-hidden="true"
                    />
                    <span className="truncate">常用</span>
                  </TabsTrigger>
                  <Separator className="mx-1 my-0.5 max-[560px]:mx-0.5 max-[560px]:my-0 max-[560px]:h-4 max-[560px]:w-px max-[560px]:bg-border" />
                </>
              ) : null}
              {sources.map(({ entry, label }) => {
                const entryReady = isProviderReady(entry)
                const isCurrentProvider = entry.id === model?.target?.instanceId
                return (
                  <TabsTrigger
                    key={entry.id}
                    value={entry.id}
                    className="flex h-auto min-h-8 w-full flex-none px-2 py-1 font-normal after:hidden hover:bg-accent aria-selected:bg-accent aria-selected:font-medium aria-selected:text-foreground data-active:bg-accent dark:data-active:bg-accent max-[560px]:min-h-7 max-[560px]:w-auto max-[560px]:px-2.5 max-[560px]:whitespace-nowrap"
                    title={entryReady ? label : `${label} · ${providerUnreadyHint(entry)}`}
                    onClick={(event) => {
                      event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                      inputRef.current?.focus({ preventScroll: true })
                    }}
                  >
                    <span className="truncate">{label}</span>
                    {!entryReady ? (
                      <span
                        className="ms-auto size-1.5 shrink-0 rounded-full bg-destructive-text"
                        data-kind="warn"
                        aria-hidden="true"
                      />
                    ) : isCurrentProvider ? (
                      <span
                        className="ms-auto size-1.5 shrink-0 rounded-full bg-primary-text"
                        data-kind="current"
                        aria-hidden="true"
                      />
                    ) : null}
                  </TabsTrigger>
                )
              })}
            </TabsList>
          </Tabs>
        ) : null}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {options.length > 0 ? (
            <div
              id={listId}
              ref={listRef}
              className="thin-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain p-1.5"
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
                    className="group flex min-h-[36px] w-full shrink-0 items-center gap-2 rounded-md px-2.5 text-start text-sm leading-5 text-foreground transition-colors duration-100 data-[current=true]:bg-primary-soft data-[incompatible=true]:opacity-[0.56] enabled:data-[highlighted=true]:bg-accent enabled:data-[current=true]:data-[highlighted=true]:bg-primary-soft pointer-coarse:min-h-10"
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
                    <span className="min-w-0 flex-1 truncate group-data-[current=true]:font-semibold">
                      {option.name}
                    </span>
                    {trailingMeta ? (
                      <span
                        className="max-w-[44%] shrink-0 truncate text-xs text-muted-foreground group-data-[current=true]:text-muted-foreground data-[mono=true]:font-mono"
                        data-mono={showDisambiguator || undefined}
                      >
                        {trailingMeta}
                      </span>
                    ) : null}
                    <span
                      data-slot="option-indicator"
                      className="inline-grid size-4 shrink-0 place-items-center text-primary-text [&_svg]:size-4 [&_svg]:shrink-0"
                      aria-hidden="true"
                    >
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
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-4 py-6 text-center text-sm leading-5 text-muted-foreground">
              <p role="status">{status}</p>
              {canRetryCatalog ? (
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-primary-text"
                  onClick={() => void query.refetch()}
                >
                  重试
                </Button>
              ) : searching || filterByVision ? (
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-primary-text"
                  onClick={() => {
                    setSearch('')
                    setVisionOnly(false)
                    resetListScroll()
                    inputRef.current?.focus({ preventScroll: true })
                  }}
                >
                  重置筛选
                </Button>
              ) : null}
            </div>
          ) : null}

          {providersResult.error ? (
            <div
              className="flex items-center justify-between gap-2 px-3 py-2 text-sm text-destructive-text"
              role="alert"
            >
              <p>{providersResult.error.message}</p>
              <Button
                variant="link"
                size="xs"
                className="h-auto px-0 underline"
                onClick={() => void providersResult.refetch()}
              >
                重试
              </Button>
            </div>
          ) : null}

          {opensNewDraft && !selectError ? (
            <p className="shrink-0 px-3 pt-0.5 pb-2 text-xs leading-4 text-muted-foreground">
              选择其他模型将开启新对话，当前草稿会保留。
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-x-2 gap-y-1 border-t border-border bg-sidebar px-2.5 py-1.5 max-[560px]:flex-wrap">
        <span
          className="min-w-0 flex-1 truncate font-mono text-xs leading-4 text-muted-foreground tabular-nums empty:hidden max-[560px]:basis-[160px]"
          title={
            inspected ? `${inspected.providerLabel} · ${formatOptionDetail(inspected)}` : undefined
          }
        >
          {inspected ? formatOptionDetail(inspected) : ''}
        </span>
        <div className="ms-auto flex shrink-0 items-center gap-1">
          {providers?.chatgpt.enabled && !hasAccounts ? (
            <a
              href={chatgptSettingsHref ?? `${settingsHref}?add=chatgpt`}
              className="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-foreground transition-colors duration-100 hover:bg-accent pointer-coarse:min-h-9 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
              onClick={onClose}
            >
              使用 ChatGPT 登录
            </a>
          ) : null}
          {fetchModels ? (
            <a
              href={settingsHref}
              className="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-foreground transition-colors duration-100 hover:bg-accent pointer-coarse:min-h-9 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
              onClick={onClose}
            >
              获取模型
            </a>
          ) : null}
          <a
            href={settingsHref}
            className="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-foreground transition-colors duration-100 hover:bg-accent pointer-coarse:min-h-9 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
            onClick={onClose}
          >
            <SlidersHorizontal aria-hidden="true" />
            管理模型
          </a>
        </div>
      </div>
    </PopoverContent>
  )
}
