import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { Check, ChevronDown } from 'lucide-react'
import {
  getListProviderModelsQueryKey,
  listProviderModels,
  type ModelDefinition,
  type ModelRef,
  type ProviderInstanceView,
} from '@/api'
import { Popover, PopoverContent, PopoverTrigger, SettingRow } from '@/components'
import { isProviderReady } from '../catalog'

export function DefaultModelControl({
  instances,
  defaultSelection,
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
  const totalModels = groups.reduce((count, group) => count + group.models.length, 0)

  return (
    <SettingRow
      id="setting-model-default"
      tabIndex={-1}
      label="新对话默认模型"
      hint="仅影响新对话，已有对话保持原模型"
      control={
        <div className="relative shrink-0">
          <Popover
            open={open}
            onOpenChange={(next) => {
              if (triggerDisabled && next) return
              setOpen(next)
            }}
          >
            <PopoverTrigger
              disabled={triggerDisabled}
              render={
                <button
                  type="button"
                  className="inline-flex min-h-8 max-w-[260px] items-center gap-2 rounded-md border border-input bg-card px-2.5 py-1 text-sm font-medium text-foreground transition-colors duration-100 enabled:hover:bg-accent disabled:opacity-50 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground"
                  aria-label="选择新对话默认模型"
                  aria-haspopup="listbox"
                  disabled={triggerDisabled}
                />
              }
            >
              <span className="truncate" title={label}>
                {pending ? '保存中…' : label}
              </span>
              <ChevronDown aria-hidden="true" />
            </PopoverTrigger>

            <PopoverContent
              align="end"
              sideOffset={6}
              role="listbox"
              aria-label="新对话默认模型列表"
              className="thin-scroll grid max-h-[min(260px,var(--available-height))] w-[min(276px,calc(100vw-48px))] gap-0.5 overflow-y-auto overscroll-contain p-1.5"
            >
              {groups.map(({ entry, models }) => {
                if (!models.length) return null
                return (
                  <div
                    key={entry.id}
                    className="[&+&]:mt-1 [&+&]:border-t [&+&]:border-border [&+&]:pt-1"
                    role="group"
                    aria-label={entry.name}
                  >
                    <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
                      {entry.name}
                    </div>
                    {models.map((model) => {
                      const selected =
                        defaultSelection?.instanceId === entry.id &&
                        defaultSelection?.modelId === model.id
                      return (
                        <button
                          key={model.id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          className="flex w-full min-w-0 items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start text-sm text-foreground transition-colors duration-100 hover:bg-accent data-[selected]:bg-primary-soft data-[selected]:font-medium data-[selected]:text-primary-text [&>svg]:size-4 [&>svg]:shrink-0"
                          data-selected={selected || undefined}
                          onClick={() => {
                            setOpen(false)
                            if (!selected) onSelect({ instanceId: entry.id, modelId: model.id })
                          }}
                        >
                          <span className="truncate" title={model.name}>
                            {model.name}
                          </span>
                          {selected ? <Check aria-hidden="true" /> : null}
                        </button>
                      )
                    })}
                  </div>
                )
              })}
              {!totalModels ? (
                <p className="px-3 py-4 text-center text-sm text-muted-foreground" role="status">
                  {loadingAny ? '正在读取模型目录…' : '暂无可选模型，请先为来源获取或添加模型'}
                </p>
              ) : null}
            </PopoverContent>
          </Popover>
        </div>
      }
    />
  )
}
