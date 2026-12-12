import { Fragment, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import {
  getListProviderModelsQueryKey,
  listProviderModels,
  type ModelDefinition,
  type ModelRef,
  type ProviderInstanceView,
} from '@/api'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  SettingRow,
  Spinner,
} from '@/components'
import { isProviderReady } from '../catalog'

function optionKeyOf(ref: ModelRef): string {
  return `${ref.instanceId}\0${ref.modelId}`
}

export function DefaultModelControl({
  instances,
  defaultSelection: savedSelection,
  busy,
  pending,
  onSelect,
}: {
  instances: readonly ProviderInstanceView[]
  defaultSelection: ModelRef | null | undefined
  busy: boolean
  pending: boolean
  onSelect: (selection: ModelRef) => void
}) {
  const [open, setOpen] = useState(false)
  const [requested, setRequested] = useState<ModelRef>()
  const defaultSelection = pending && requested ? requested : savedSelection

  const readyAccounts = instances.filter(
    (entry) => entry.kind === 'chatgpt' && isProviderReady(entry),
  )
  const accountQueries = useQueries({
    queries: readyAccounts.map((account) => ({
      queryKey: getListProviderModelsQueryKey(account.id),
      queryFn: ({ signal }: { signal: AbortSignal }) => listProviderModels(account.id, { signal }),
      enabled: open,
      meta: { domain: 'model-catalog' },
    })),
  })

  const accountCatalogs = new Map<string, readonly ModelDefinition[]>()
  readyAccounts.forEach((account, index) => {
    const data = accountQueries[index]?.data
    if (data) accountCatalogs.set(account.id, data)
  })

  const groups = instances
    .filter((entry) => isProviderReady(entry))
    .map((entry) => {
      const models =
        entry.kind === 'endpoint' ? entry.models : (accountCatalogs.get(entry.id) ?? [])
      return { entry, models }
    })
    .filter(({ entry, models }) => models.length > 0 || entry.kind === 'chatgpt')

  const visibleGroups = groups.filter(({ models }) => models.length > 0)
  const optionsByKey = new Map<string, ModelRef>()
  for (const { entry, models } of visibleGroups) {
    for (const model of models) {
      const ref: ModelRef = { instanceId: entry.id, modelId: model.id }
      optionsByKey.set(optionKeyOf(ref), ref)
    }
  }

  const loadingAny = open && accountQueries.some((query) => query.isPending)

  const activeInstance = defaultSelection
    ? instances.find(({ id }) => id === defaultSelection.instanceId)
    : undefined
  const activeModels =
    activeInstance?.kind === 'endpoint'
      ? activeInstance.models
      : activeInstance
        ? (accountCatalogs.get(activeInstance.id) ?? [])
        : []
  const activeModelName = defaultSelection
    ? (activeModels.find(({ id }) => id === defaultSelection.modelId)?.name ??
      defaultSelection.modelId)
    : undefined
  const label = defaultSelection
    ? `${activeInstance?.name ?? '实例不可用'} · ${activeModelName ?? defaultSelection.modelId}`
    : '尚未设置'

  const triggerDisabled = busy || (!groups.length && !defaultSelection)
  const totalModels = visibleGroups.reduce((count, group) => count + group.models.length, 0)
  const selectedKey = defaultSelection ? optionKeyOf(defaultSelection) : null

  return (
    <SettingRow
      id="setting-model-default"
      tabIndex={-1}
      label="新对话默认模型"
      hint="仅影响新对话，已有对话保持原模型"
      control={
        <div className="w-[280px] max-w-full max-[680px]:w-full">
          <Select<string>
            open={open}
            disabled={triggerDisabled}
            value={selectedKey}
            onOpenChange={(next) => {
              if (triggerDisabled && next) return
              setOpen(next)
            }}
            onValueChange={(next) => {
              if (!next || next === selectedKey) return
              const matched = optionsByKey.get(next)
              if (!matched) return
              setRequested(matched)
              onSelect(matched)
            }}
          >
            <SelectTrigger
              aria-label="选择新对话默认模型"
              aria-busy={pending}
              className="w-full font-medium aria-busy:text-muted-foreground aria-busy:disabled:opacity-100 aria-busy:*:data-[slot=select-icon]:hidden"
            >
              <SelectValue title={label}>{label}</SelectValue>
              {pending ? <span className="shrink-0 text-xs">保存中…</span> : null}
              {pending ? <Spinner className="text-primary-text" aria-hidden="true" /> : null}
            </SelectTrigger>

            <SelectContent
              align="end"
              sideOffset={6}
              aria-label="新对话默认模型列表"
              className="thin-scroll max-h-[min(260px,var(--available-height))] w-[min(276px,calc(100vw-48px))] overscroll-contain"
            >
              {visibleGroups.map(({ entry, models }, index) => (
                <Fragment key={entry.id}>
                  {index > 0 ? <SelectSeparator /> : null}
                  <SelectGroup className="p-0.5">
                    <SelectLabel className="px-2 py-1 font-medium">{entry.name}</SelectLabel>
                    {models.map((model) => {
                      const key = optionKeyOf({ instanceId: entry.id, modelId: model.id })
                      return (
                        <SelectItem key={model.id} value={key} className="py-1.5 ps-2.5">
                          {model.name}
                        </SelectItem>
                      )
                    })}
                  </SelectGroup>
                </Fragment>
              ))}
              {!totalModels ? (
                <p className="px-3 py-4 text-center text-sm text-muted-foreground" role="status">
                  {loadingAny ? '正在读取模型目录…' : '暂无可选模型，请先为来源获取或添加模型'}
                </p>
              ) : null}
            </SelectContent>
          </Select>
        </div>
      }
    />
  )
}
