import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { type ModelStatus, type ModelRef } from '@/api/generated/schemas'
import { Button } from '@/components/ui/button'
import { SearchField } from '@/components/ui/search-field'
import { useDetailsMenu } from '@/components/ui/use-details-menu'
import { useGetProviders } from '@/api/generated/client'
import { settingsRoutes } from '@/features/settings/routes'
import { matchesCatalog, matchesProvider, resolveModelId, useProviderCatalog } from './catalog'

type ModelPickerProps = {
  model: ModelStatus | null
  disabled: boolean
  hasHistory: boolean
  onSelect: (selection: ModelRef) => Promise<boolean>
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
  onSelect,
  onClose,
}: ModelPickerProps & { onClose: () => void }) {
  const [choice, setChoice] = useState<{ instanceId: string; modelId?: string }>(
    model?.target ?? { instanceId: '' },
  )
  const { instanceId } = choice
  const [search, setSearch] = useState('')
  const providersResult = useGetProviders()
  const providers = providersResult.isError ? null : providersResult.data
  const instance = providers?.instances.find(({ id }) => id === instanceId)
  const { account, ready, models: availableModels, query } = useProviderCatalog(instance)
  const models = account && query.isError ? [] : availableModels
  const modelId = resolveModelId(models, choice.modelId)
  const unchanged = instanceId === model?.target?.instanceId && modelId === model.target.modelId
  const instances = providers?.instances ?? []
  const shownInstances = instances.filter(
    (entry) =>
      entry.id === instanceId ||
      matchesProvider(search, entry) ||
      (entry.kind === 'endpoint' &&
        entry.models.some(({ id, name }) => matchesCatalog(search, id, name ?? ''))),
  )
  const shownModels = models.filter(
    ({ id, name }) => id === modelId || matchesCatalog(search, id, name ?? ''),
  )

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
        aria-label="搜索聊天模型或供应商"
        placeholder="搜索模型或供应商"
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault()
        }}
      />
      <p>
        {hasHistory ? '切换会新建对话，原对话和草稿保留。' : '仅用于当前对话，不修改默认模型。'}
      </p>
      {providersResult.isLoading ? (
        <p role="status">正在读取模型…</p>
      ) : providers ? (
        <>
          <label>
            供应商实例
            <select
              aria-label="供应商实例"
              value={instanceId}
              disabled={disabled}
              onChange={(event) => setChoice({ instanceId: event.currentTarget.value })}
            >
              <option value="" disabled>
                请选择供应商实例
              </option>
              {shownInstances.map((entry) => {
                const name = entry.kind === 'chatgpt' ? `ChatGPT · ${entry.name}` : entry.name
                const peers = instances.filter(
                  (item) =>
                    item.kind === entry.kind &&
                    item.name.toLocaleLowerCase() === entry.name.toLocaleLowerCase(),
                )
                const detail =
                  entry.kind === 'endpoint' &&
                  !peers.some(
                    (item) =>
                      item.id !== entry.id &&
                      item.kind === 'endpoint' &&
                      item.baseUrl === entry.baseUrl,
                  )
                    ? entry.baseUrl
                    : entry.id
                return (
                  <option key={entry.id} value={entry.id}>
                    {peers.length > 1 ? `${name} · ${detail}` : name}
                  </option>
                )
              })}
            </select>
          </label>
          {instance ? (
            <label>
              模型
              <select
                aria-label="聊天模型"
                value={modelId}
                disabled={disabled || !ready || !models.length}
                onChange={(event) => setChoice({ instanceId, modelId: event.currentTarget.value })}
              >
                {!modelId ? <option value="">请选择可用模型</option> : null}
                {shownModels.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name ?? model.id}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {!providers.instances.length ? (
            <p role="status">暂无可用配置，请先在设置中添加提供商或登录 ChatGPT。</p>
          ) : instance && !ready ? (
            <p role="status">
              {instance.kind === 'chatgpt' && instance.status === 'authorizing'
                ? '该账号正在授权，请完成或取消登录。'
                : instance.kind === 'chatgpt' && instance.status === 'busy'
                  ? '该账号正在更新，请稍后再试。'
                  : '该实例尚未授权，请前往设置更新凭据。'}
            </p>
          ) : account && ready && query.isPending ? (
            <p role="status">正在读取模型目录…</p>
          ) : instance && !models.length ? (
            <p role="status">
              {query.error
                ? '无法读取模型目录，请重试或前往设置。'
                : '暂无模型，请前往设置添加或获取模型。'}
            </p>
          ) : null}
          <Button
            type="button"
            className="w-full"
            disabled={disabled || !ready || !modelId || unchanged}
            onClick={() => {
              if (instance && modelId)
                void onSelect({ instanceId: instance.id, modelId }).then((success) => {
                  if (success) onClose()
                })
            }}
          >
            {hasHistory ? '使用并新建对话' : '使用此模型'}
          </Button>
        </>
      ) : null}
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
