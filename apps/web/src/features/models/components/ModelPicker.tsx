import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Lock, Search, SlidersHorizontal, Star, X } from 'lucide-react'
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
  Combobox,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComposerTrigger,
  EmptyState,
  InlineBanner,
  InputGroupAddon,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Separator,
  Spinner,
  StatusDot,
  Tabs,
  TabsList,
  TabsTrigger,
  Toggle,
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

// 与提供商列表的 max-[560px] 同步，横排时浮层贴齐输入栏。
const horizontalProviderList = window.matchMedia('(width < 560px)')
const providerTabClass =
  'group flex h-auto min-h-8 w-full flex-none px-2 py-1 font-normal after:hidden hover:bg-accent data-active:bg-selected dark:data-active:bg-selected max-[560px]:min-h-7 max-[560px]:w-auto max-[560px]:px-2.5 max-[560px]:whitespace-nowrap'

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
  hideChevron?: boolean
  onSelect: (selection: ModelRef) => Promise<boolean>
}

type PickerOption = {
  selection: ModelRef
  key: string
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
  const {
    model,
    disabled,
    locked = false,
    disabledReason,
    placement = 'up',
    hideChevron = false,
  } = props
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const anchor = useComposerPopoverAnchor(triggerRef, horizontalProviderList)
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
              className="data-[locked=true]:cursor-default data-[locked=true]:text-muted-foreground"
              tone="default"
              open={open}
              showChevron={!locked && !hideChevron}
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
          {unconfigured ? <StatusDot kind="danger" /> : null}
          <span className="max-w-[min(200px,34cqi)] min-w-0 truncate composer-compact:max-w-[min(124px,32cqi)]">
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
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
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

  const fullCatalog = sources.flatMap<PickerOption>(({ entry, label }) => {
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
      ({ id, name, supportsImages, thinkingLevels, contextWindow, maxOutputTokens }) => {
        const selection = { instanceId: entry.id, modelId: id }
        return {
          selection,
          key: modelKey(selection),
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

  const currentOption = options.find(({ key }) => key === currentKey) ?? null
  const inspected =
    (highlighted ? options.find(({ key }) => key === highlighted) : undefined) ??
    currentOption ??
    options[0]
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
      <Combobox<PickerOption>
        inline
        open
        items={options}
        filter={null}
        autoHighlight
        disabled={busy}
        value={currentOption}
        inputValue={search}
        isItemEqualToValue={(a, b) => a.key === b.key}
        itemToStringLabel={(item) => item.name}
        onOpenChange={(nextOpen, details) => {
          if (!nextOpen && details.reason === 'escape-key') onClose()
        }}
        onInputValueChange={(nextValue, details) => {
          if (details.reason === 'item-press') return
          setSearch(nextValue)
          resetListScroll()
        }}
        onItemHighlighted={(item) => {
          setHighlighted(item?.key ?? null)
        }}
        onValueChange={(nextOption, details) => {
          if (busy) return
          if (nextOption) {
            select(nextOption)
          } else if (details.reason === 'item-press') {
            onClose()
          }
        }}
      >
        <ComboboxInput
          ref={inputRef}
          showTrigger={false}
          disabled={busy}
          className="h-10 w-full shrink-0 rounded-none border-0 border-b border-border bg-transparent px-1 shadow-none hover:border-border focus-within:border-b-primary-text/25! focus-within:ring-0! [&>input]:h-10"
          aria-label="搜索聊天模型或提供商"
          autoComplete="off"
          spellCheck={false}
          placeholder="搜索模型名、ID 或提供商"
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing && event.key === 'Escape') {
              event.stopPropagation()
            }
          }}
        >
          <InputGroupAddon align="inline-start">
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupAddon align="inline-end" className="gap-1.5 pr-2 has-[>button]:pr-2">
            <span
              className="min-w-[3ch] shrink-0 text-right text-xs font-normal tabular-nums"
              aria-hidden="true"
            >
              {searching && options.length > 0 ? options.length : null}
            </span>
            {search ? (
              <Button
                variant="ghost"
                size="icon-xs"
                className="rounded-sm text-muted-foreground [&_svg]:size-4"
                aria-label="清除模型搜索"
                onClick={() => {
                  setSearch('')
                  resetListScroll()
                  inputRef.current?.focus({ preventScroll: true })
                }}
              >
                <X aria-hidden="true" />
              </Button>
            ) : (
              <span className="size-6 shrink-0 pointer-coarse:size-10" aria-hidden="true" />
            )}
          </InputGroupAddon>
        </ComboboxInput>

        {selectError ? (
          <InlineBanner
            kind="error"
            strip
            className="flex shrink-0 items-center justify-between gap-2 border-border px-3 py-1.5 text-xs leading-[1.45]"
          >
            <span>{selectError}</span>
          </InlineBanner>
        ) : hasImageAttachments ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-sidebar px-3 py-1.5 text-xs leading-[1.45] text-muted-foreground">
            <span>草稿含图片附件</span>
            <Toggle
              size="sm"
              variant="outline"
              pressed={visionOnly}
              className="h-6 gap-1.5 px-2"
              onPressedChange={(next) => {
                setVisionOnly(next)
                resetListScroll()
                inputRef.current?.focus({ preventScroll: true })
              }}
            >
              <span
                className="size-1.5 shrink-0 rounded-full border-[1.5px] border-input transition-colors group-aria-pressed/toggle:border-primary group-aria-pressed/toggle:bg-primary"
                aria-hidden="true"
              />
              <span>{visionOnly ? '显示全部' : '仅看支持图片'}</span>
            </Toggle>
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
                      className={providerTabClass}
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
                      className={providerTabClass}
                      title={entryReady ? label : `${label} · ${providerUnreadyHint(entry)}`}
                      onClick={(event) => {
                        event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                        inputRef.current?.focus({ preventScroll: true })
                      }}
                    >
                      <span className="truncate">{label}</span>
                      {!entryReady ? (
                        <StatusDot kind="danger" data-kind="warn" className="ms-auto" />
                      ) : isCurrentProvider ? (
                        <StatusDot kind="active" data-kind="current" className="ms-auto" />
                      ) : null}
                    </TabsTrigger>
                  )
                })}
              </TabsList>
            </Tabs>
          ) : null}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {options.length > 0 ? (
              <ComboboxList
                ref={listRef}
                className="thin-scroll flex max-h-none min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain p-1.5"
                aria-label="聊天模型列表"
              >
                {(option: PickerOption) => {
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
                    <ComboboxItem
                      key={option.key}
                      value={option}
                      disabled={busy}
                      data-current={isCurrent || undefined}
                      data-incompatible={isIncompatible || undefined}
                      className="group min-h-[36px] shrink-0 cursor-pointer px-2.5 py-0 text-start text-sm leading-5 text-foreground transition-colors duration-100 data-highlighted:bg-accent data-highlighted:text-foreground data-[current=true]:bg-selected data-[current=true]:data-highlighted:bg-selected data-[incompatible=true]:opacity-[0.56] [&>[data-slot=combobox-item-indicator]]:hidden"
                      title={`${option.name} · ${option.providerLabel} · ${option.modelId}`}
                    >
                      <span className="min-w-0 flex-1 truncate">{option.name}</span>
                      {trailingMeta ? (
                        <span
                          className="max-w-[44%] shrink-0 truncate text-xs text-muted-foreground data-[mono=true]:font-mono"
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
                          <Spinner aria-hidden="true" />
                        ) : isCurrent ? (
                          <Check />
                        ) : null}
                      </span>
                    </ComboboxItem>
                  )
                }}
              </ComboboxList>
            ) : null}

            {status ? (
              <EmptyState
                variant="pane"
                role="status"
                title={status}
                className="gap-2 px-4 py-6"
                action={
                  canRetryCatalog || searching || filterByVision ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="text-primary-text"
                      onClick={() => {
                        if (canRetryCatalog) {
                          void query.refetch()
                          return
                        }
                        setSearch('')
                        setVisionOnly(false)
                        resetListScroll()
                        inputRef.current?.focus({ preventScroll: true })
                      }}
                    >
                      {canRetryCatalog ? '重试' : '重置筛选'}
                    </Button>
                  ) : null
                }
              />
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
              inspected
                ? `${inspected.providerLabel} · ${formatOptionDetail(inspected)}`
                : undefined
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
      </Combobox>
    </PopoverContent>
  )
}
