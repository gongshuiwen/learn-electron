import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, X } from 'lucide-react'
import {
  createProvider,
  deleteProvider,
  getListProviderModelsQueryKey,
  refreshProviderModels,
  selectDefaultModel,
  testProvider,
  updateProvider,
  useGetProviders,
  useListModelAdapters,
  type EndpointInstanceView,
  type ModelDefinitionInput,
  type ModelRef,
  type ProviderInstanceView,
  type SaveProviderRequest,
} from '@/api'
import { Button, ModalDialog } from '@/components'
import { revealElement, useScrollMemory } from '@/lib'
import type {
  ProviderBrowsing,
  ProviderBrowsingControls,
  ProviderLeaveControls,
  ProviderRevealTarget,
} from '../browsing'
import { publishProviders, refreshChatModels, refreshProviders } from '../cache'
import { useProviderCatalog } from '../catalog'
import { patchEndpointModels, updateModelDefinition } from '../connection-form'
import { useChatGPTConnection } from '../use-chatgpt-connection'
import { DefaultModelControl } from './DefaultModelControl'
import { ProviderForm } from './ProviderForm'
import { SourceDetail, type InlineNotice } from './SourceDetail'
import { SourceList } from './SourceList'

type ProviderAction = 'default' | 'models' | 'test' | 'delete' | 'model-edit'

const emptyInstances: readonly ProviderInstanceView[] = []

function changeAdvanced(view: ProviderBrowsing, key: string, open: boolean) {
  if (view.advancedOpen.has(key) === open) return view
  const advancedOpen = new Set(view.advancedOpen)
  if (open) advancedOpen.add(key)
  else advancedOpen.delete(key)
  return { ...view, advancedOpen }
}

export function ModelsSettings({
  activeRun,
  activeInstanceId,
  repairTarget,
  revealTarget,
  escapeHandlerRef,
  resetRootHandlerRef,
  onCloseDialog,
  browsing,
  setBrowsing,
  scrollPositions,
  registerLeaveStatus,
  requestLeave,
}: {
  activeRun: boolean
  activeInstanceId: string | undefined
  repairTarget: ModelRef | undefined
  revealTarget: ProviderRevealTarget | null
  escapeHandlerRef: MutableRefObject<(() => boolean) | null>
  resetRootHandlerRef: MutableRefObject<(() => void) | null>
  onCloseDialog: () => void
} & ProviderBrowsingControls &
  ProviderLeaveControls) {
  const queryClient = useQueryClient()
  const providers = useGetProviders()
  const adapterResult = useListModelAdapters({ query: { staleTime: Infinity } })
  const adapters = adapterResult.data ?? []
  const state = providers.data
  const instances = state?.instances ?? emptyInstances
  const route = browsing.route

  const [formFocus, setFormFocus] = useState<string | null>(null)
  const [formRevision, setFormRevision] = useState(0)
  const [formDirty, setFormDirty] = useState(false)
  const [addingModel, setAddingModel] = useState(false)
  const [listNotice, setListNotice] = useState<InlineNotice | null>(null)
  const [detailNotice, setDetailNotice] = useState<InlineNotice | null>(null)
  const [formNotice, setFormNotice] = useState<InlineNotice | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const revealed = useRef<ProviderRevealTarget | null>(null)
  const listScroll = useScrollMemory<HTMLDivElement>(scrollPositions, 'settings-models-list')

  const selectedId = route.view === 'source' || route.view === 'edit' ? route.instanceId : undefined
  const selected = selectedId ? instances.find(({ id }) => id === selectedId) : undefined
  const deletingTarget = deletingId ? instances.find(({ id }) => id === deletingId) : undefined
  const selection = state?.defaultSelection

  const { ready, models, query } = useProviderCatalog(selected, route.view === 'source')
  const selectedBusy = Boolean(selected && selected.id === activeInstanceId)
  const defaultModelId =
    selection && selected && selection.instanceId === selected.id ? selection.modelId : undefined
  const repairModelId =
    repairTarget && selected && repairTarget.instanceId === selected.id
      ? repairTarget.modelId
      : undefined
  const queryError =
    providers.error || adapterResult.error
      ? '无法读取模型连接，请稍后重试。'
      : query.error
        ? `模型目录暂不可用，请点击${models.length ? '刷新模型' : '获取模型'}重试。`
        : ''

  const openList = useCallback(() => {
    setFormFocus(null)
    setFormDirty(false)
    setAddingModel(false)
    setDetailNotice(null)
    setFormNotice(null)
    setBrowsing((view) => ({ ...view, route: { view: 'list' } }))
  }, [setBrowsing])

  const openSource = useCallback(
    (instanceId: string, forceSourceView = false) => {
      const target = instances.find(({ id }) => id === instanceId)
      setFormFocus(null)
      setFormDirty(false)
      setAddingModel(false)
      setDetailNotice(null)
      setFormNotice(null)
      if (
        !forceSourceView &&
        target?.kind === 'endpoint' &&
        target.authentication === 'api-key' &&
        !target.hasCredential
      ) {
        setBrowsing((view) => ({
          ...view,
          route: { view: 'edit', instanceId, smartKeyLanding: true },
        }))
        return
      }
      setBrowsing((view) => ({ ...view, route: { view: 'source', instanceId } }))
    },
    [instances, setBrowsing],
  )

  const chatgpt = useChatGPTConnection({
    state: state?.chatgpt ?? null,
    onCreated(instanceId) {
      openSource(instanceId, true)
    },
    onConnected(instanceId) {
      if (selectedId && selectedId !== instanceId) {
        setDetailNotice({ text: 'ChatGPT 登录成功，可在模型来源中查看账号。', kind: 'success' })
        return
      }
      openSource(instanceId, true)
      setDetailNotice({
        text:
          selection?.instanceId === instanceId
            ? '登录成功。'
            : '登录成功，可在模型列表中设为新对话默认模型。',
        kind: 'success',
      })
    },
  })

  const setChatGPTNotice = chatgpt.setNotice
  const openAdd = useCallback(
    (presetId = 'custom') => {
      setFormFocus(null)
      setFormDirty(false)
      setAddingModel(false)
      setFormNotice(null)
      setChatGPTNotice(null)
      setBrowsing((view) => ({ ...view, route: { view: 'add', presetId } }))
    },
    [setChatGPTNotice, setBrowsing],
  )

  const action = useMutation({
    mutationFn: async ({
      action: kind,
      target,
      run,
    }: {
      action: ProviderAction
      target: 'list' | 'detail' | 'form'
      run: () => Promise<InlineNotice | void>
    }) => {
      const setTarget =
        target === 'list' ? setListNotice : target === 'form' ? setFormNotice : setDetailNotice
      if (kind === 'test') setTarget({ text: '正在测试连接…', kind: 'pending' })
      else if (kind === 'models') setTarget({ text: '正在获取模型…', kind: 'pending' })
      else if (kind === 'default' || kind === 'model-edit')
        setTarget({ text: '正在保存…', kind: 'pending' })

      const feedback = await run()
      await refreshProviders(queryClient).catch(() => {
        setTarget({ text: '操作已完成，但状态刷新失败，请重新打开设置。', kind: 'error' })
      })
      if (feedback) setTarget(feedback)
    },
    onError: async (error, { target }) => {
      const setTarget =
        target === 'list' ? setListNotice : target === 'form' ? setFormNotice : setDetailNotice
      const refreshed = await refreshProviders(queryClient).then(
        () => true,
        () => false,
      )
      setTarget({
        text: error.message + (refreshed ? '' : ' 状态刷新失败，请重新打开设置。'),
        kind: 'error',
      })
    },
  })

  const saveMutation = useMutation({
    gcTime: 0,
    mutationFn: async (body: SaveProviderRequest) => {
      const editingId =
        route.view === 'edit' && selected?.kind === 'endpoint' ? selected.id : undefined
      const wasMissingKey = Boolean(
        route.view === 'edit' &&
        selected?.kind === 'endpoint' &&
        selected.authentication === 'api-key' &&
        !selected.hasCredential &&
        body.apiKey,
      )
      const saved = editingId ? await updateProvider(editingId, body) : await createProvider(body)
      const entry = editingId
        ? saved.instances.find(({ id }) => id === editingId)
        : saved.instances.find(
            (item) =>
              item.kind === 'endpoint' && !state?.instances.some(({ id }) => id === item.id),
          )
      await publishProviders(queryClient, saved)
      setFormDirty(false)
      setFormRevision((value) => value + 1)

      if (entry) {
        setBrowsing((view) => ({ ...view, route: { view: 'source', instanceId: entry.id } }))
        if (wasMissingKey && entry.kind === 'endpoint' && entry.models.length === 0) {
          void refreshProviderModels(entry.id)
            .then(() => refreshProviders(queryClient))
            .catch(() => {})
        }
      } else {
        setBrowsing((view) => ({ ...view, route: { view: 'list' } }))
      }
      setDetailNotice({ text: '已保存', kind: 'success' })
      await refreshChatModels(queryClient).catch(() =>
        setDetailNotice({
          text: '连接已保存，但聊天状态刷新失败，请重新打开设置。',
          kind: 'error',
        }),
      )
    },
  })

  const operation = action.isPending ? action.variables.action : null
  const busy = saveMutation.isPending || action.isPending
  const formOperation = saveMutation.isPending
    ? 'save'
    : chatgpt.startingNewLogin
      ? 'login'
      : operation === 'test'
        ? 'test'
        : null
  const leaveStatus =
    formOperation === 'save' || formOperation === 'login' ? 'busy' : formDirty ? 'dirty' : 'clean'

  useLayoutEffect(() => registerLeaveStatus(leaveStatus), [leaveStatus, registerLeaveStatus])

  // Register Escape back-step & active-nav reset handlers with SettingsDialog.
  useLayoutEffect(() => {
    escapeHandlerRef.current = () => {
      if (addingModel) {
        setAddingModel(false)
        return true
      }
      if (route.view === 'edit') {
        requestLeave(leaveStatus, () => {
          if (route.smartKeyLanding || !selected) openList()
          else openSource(selected.id, true)
        })
        return true
      }
      if (route.view === 'add' || route.view === 'source') {
        requestLeave(leaveStatus, () => openList())
        return true
      }
      return false
    }
    resetRootHandlerRef.current = () => {
      if (route.view === 'list') return
      requestLeave(leaveStatus, () => openList())
    }
    return () => {
      escapeHandlerRef.current = null
      resetRootHandlerRef.current = null
    }
  })

  // Handle search jumps into models views & fields.
  useEffect(() => {
    if (!revealTarget || revealed.current === revealTarget) return
    const needsData =
      revealTarget.view === 'edit' ||
      revealTarget.view === 'advanced' ||
      revealTarget.view === 'add'
    if (needsData && (providers.isPending || adapterResult.isPending)) return

    const frame = requestAnimationFrame(() => {
      revealed.current = revealTarget
      if (revealTarget.view === 'list') {
        requestLeave(leaveStatus, () => {
          openList()
          requestAnimationFrame(() => revealElement(revealTarget.id, 'setting-provider-directory'))
        })
        return
      }
      if (revealTarget.view === 'add') {
        requestLeave(leaveStatus, () => openAdd('custom'))
        return
      }
      if (revealTarget.view === 'source' && revealTarget.instanceId) {
        const targetId = revealTarget.instanceId
        const targetModel = revealTarget.modelId
        requestLeave(leaveStatus, () => {
          openSource(targetId, true)
          if (targetModel) {
            setBrowsing((view) => ({
              ...view,
              route: { view: 'source', instanceId: targetId },
              modelSearches: new Map(view.modelSearches).set(targetId, targetModel),
            }))
          }
          requestAnimationFrame(() => revealElement('setting-model-catalog'))
        })
        return
      }
      if (revealTarget.view === 'edit' || revealTarget.view === 'advanced') {
        const endpoint =
          selected?.kind === 'endpoint'
            ? selected
            : instances.find((item): item is EndpointInstanceView => item.kind === 'endpoint')
        if (endpoint) {
          const alreadyEditing = route.view === 'edit' && route.instanceId === endpoint.id
          const apply = () => {
            if (!alreadyEditing) setFormDirty(false)
            setBrowsing((view) => ({
              ...changeAdvanced(
                view,
                `edit:${endpoint.id}`,
                revealTarget.view === 'advanced' || view.advancedOpen.has(`edit:${endpoint.id}`),
              ),
              route: { view: 'edit', instanceId: endpoint.id },
            }))
            setFormFocus(revealTarget.id)
          }
          if (alreadyEditing) apply()
          else requestLeave(leaveStatus, apply)
        } else if (adapters.length) {
          const alreadyAdding = route.view === 'add'
          const addKey = alreadyAdding ? `new:${route.presetId}` : 'new:custom'
          const apply = () => {
            if (!alreadyAdding) setFormDirty(false)
            setBrowsing((view) => ({
              ...changeAdvanced(
                view,
                addKey,
                revealTarget.view === 'advanced' || view.advancedOpen.has(addKey),
              ),
              route: alreadyAdding ? route : { view: 'add', presetId: 'custom' },
            }))
            setFormFocus(revealTarget.id)
          }
          if (alreadyAdding) apply()
          else requestLeave(leaveStatus, apply)
        }
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [
    revealTarget,
    providers.isPending,
    adapterResult.isPending,
    adapters.length,
    instances,
    route,
    selected,
    leaveStatus,
    requestLeave,
    setBrowsing,
    openList,
    openAdd,
    openSource,
  ])

  function execute(
    actionName: ProviderAction,
    target: 'list' | 'detail' | 'form',
    run: () => Promise<InlineNotice | void>,
  ) {
    action.mutate({ action: actionName, target, run })
  }

  async function save(body: SaveProviderRequest): Promise<void> {
    try {
      await saveMutation.mutateAsync(body)
    } finally {
      saveMutation.reset()
    }
  }

  async function addManualModel(endpoint: EndpointInstanceView, modelId: string): Promise<void> {
    const contextWindow = endpoint.models[0]?.contextWindow ?? 32768
    const maxOutputTokens = Math.min(endpoint.models[0]?.maxOutputTokens ?? 4096, contextWindow)
    const body = patchEndpointModels(endpoint, (existing) => [
      { id: modelId, name: modelId, contextWindow, maxOutputTokens },
      ...existing.map((item) => updateModelDefinition(item, {})),
    ])
    const saved = await updateProvider(endpoint.id, body)
    await publishProviders(queryClient, saved)
    setAddingModel(false)
    setDetailNotice({ text: `已添加模型 ${modelId}`, kind: 'success' })
    await refreshChatModels(queryClient).catch(() => {})
  }

  function mutateEndpointModels(
    endpoint: EndpointInstanceView,
    transform: (
      existing: readonly ModelDefinitionInput[],
    ) => ReturnType<typeof updateModelDefinition>[],
    successText: string,
  ) {
    execute('model-edit', 'detail', async () => {
      const saved = await updateProvider(endpoint.id, patchEndpointModels(endpoint, transform))
      await publishProviders(queryClient, saved)
      return { text: successText, kind: 'success' }
    })
  }

  const formKey =
    route.view === 'add' ? `new:${route.presetId}` : selected ? `edit:${selected.id}` : ''

  return (
    <>
      {route.view === 'list' ? (
        <>
          <header className="settings-pane-header">
            <h1 className="settings-pane-title">模型</h1>
            <button
              type="button"
              className="icon-button settings-pane-close"
              aria-label="关闭设置"
              title="关闭设置 (Esc)"
              onClick={onCloseDialog}
            >
              <X aria-hidden="true" />
            </button>
          </header>

          <div className="settings-pane-body models-list-body" {...listScroll}>
            {activeRun ? (
              <p role="status" className="source-inline-banner" data-kind="info">
                回复仍在后台生成。可更改新对话的默认模型；修改正在使用的来源需先停止生成。
              </p>
            ) : null}

            <div className="settings-rows">
              <DefaultModelControl
                instances={instances}
                defaultSelection={selection}
                busy={busy}
                pending={operation === 'default'}
                onSelect={(nextRef) =>
                  execute('default', 'list', async () => {
                    const saved = await selectDefaultModel(nextRef)
                    await publishProviders(queryClient, saved)
                    return { text: '已设为新对话的默认模型', kind: 'success' }
                  })
                }
              />
            </div>

            {listNotice ? (
              <p
                className="inline-status"
                data-kind={listNotice.kind}
                role={listNotice.kind === 'error' ? 'alert' : 'status'}
              >
                {listNotice.text}
              </p>
            ) : null}

            {chatgpt.notice ? (
              <p className="inline-status" data-kind="error" role="alert">
                {chatgpt.notice}
              </p>
            ) : null}

            <SourceList
              instances={instances}
              hasState={Boolean(state)}
              loadError={Boolean(providers.error)}
              activeInstanceId={activeInstanceId}
              busy={busy}
              loginPending={chatgpt.loginPending}
              chatgptBusy={chatgpt.busy}
              canAdd={Boolean(state && adapters.length)}
              onAdd={() => openAdd('custom')}
              onSelect={(instanceId) => openSource(instanceId)}
              onReauthorize={(instanceId) => void chatgpt.startLogin(instanceId)}
              onCancelLogin={() => void chatgpt.cancelLogin()}
            />
          </div>
        </>
      ) : route.view === 'source' ? (
        selected ? (
          <SourceDetail
            selected={selected}
            models={models}
            ready={ready}
            defaultModelId={defaultModelId}
            repairModelId={repairModelId}
            selectedBusy={selectedBusy}
            busy={busy}
            operation={operation}
            search={browsing.modelSearches.get(selected.id) ?? ''}
            addingModel={addingModel}
            chatgpt={chatgpt}
            chatgptEnabled={state?.chatgpt.enabled ?? false}
            notice={deletingId ? null : detailNotice}
            error={queryError}
            scrollPositions={scrollPositions}
            onBack={() => openList()}
            onCloseDialog={onCloseDialog}
            onSearchChange={(value) =>
              setBrowsing((view) => ({
                ...view,
                modelSearches: new Map(view.modelSearches).set(selected.id, value),
              }))
            }
            onToggleAddModel={() => setAddingModel((current) => !current)}
            onAddModel={(modelId) =>
              selected.kind === 'endpoint' ? addManualModel(selected, modelId) : Promise.resolve()
            }
            onUpdateModel={(model, patch) => {
              if (selected.kind !== 'endpoint') return
              mutateEndpointModels(
                selected,
                (existing) =>
                  existing.map((item) =>
                    item.id === model.id
                      ? updateModelDefinition(item, patch)
                      : updateModelDefinition(item, {}),
                  ),
                `已更新 ${model.name} 参数`,
              )
            }}
            onRemoveModel={(modelId) => {
              if (selected.kind !== 'endpoint') return
              mutateEndpointModels(
                selected,
                (existing) =>
                  existing
                    .filter((item) => item.id !== modelId)
                    .map((item) => updateModelDefinition(item, {})),
                `已移除模型 ${modelId}`,
              )
            }}
            onRefresh={() =>
              execute('models', 'detail', async () => {
                const nextModels = await refreshProviderModels(selected.id)
                if (selected.kind === 'chatgpt') {
                  const queryKey = getListProviderModelsQueryKey(selected.id)
                  await queryClient.cancelQueries({ queryKey })
                  queryClient.setQueryData(queryKey, nextModels)
                }
                return { text: `已获取 ${nextModels.length} 个模型`, kind: 'success' }
              })
            }
            onTest={(modelId) =>
              execute('test', 'detail', async () => {
                await testProvider(selected.id, { modelId })
                return { text: '连接正常', kind: 'success' }
              })
            }
            onSelectDefault={(modelId) =>
              execute('default', 'detail', async () => {
                const saved = await selectDefaultModel({ instanceId: selected.id, modelId })
                await publishProviders(queryClient, saved)
                return { text: '已设为新对话的默认模型', kind: 'success' }
              })
            }
            onEdit={() => {
              setFormDirty(false)
              setFormNotice(null)
              setBrowsing((view) => ({
                ...view,
                route: { view: 'edit', instanceId: selected.id },
              }))
            }}
            onDelete={() => {
              setDetailNotice(null)
              setDeletingId(selected.id)
            }}
          />
        ) : (
          <>
            <header className="settings-pane-header source-detail-header">
              <div className="source-breadcrumb">
                <button
                  type="button"
                  className="text-button source-back-btn"
                  aria-label="返回模型来源"
                  onClick={() => openList()}
                >
                  <ChevronLeft aria-hidden="true" />
                  <span>模型</span>
                </button>
              </div>
              <button
                type="button"
                className="icon-button settings-pane-close"
                aria-label="关闭设置"
                title="关闭设置 (Esc)"
                onClick={onCloseDialog}
              >
                <X aria-hidden="true" />
              </button>
            </header>
            <div className="models-empty">
              <p role="status">
                {state ? '会话绑定的连接实例已移除。返回对话后可另开对话。' : '正在读取模型来源…'}
              </p>
            </div>
          </>
        )
      ) : (
        /* route.view === 'edit' || route.view === 'add' */
        <section className="source-detail" aria-label="连接配置">
          <header className="settings-pane-header source-detail-header">
            <div className="source-breadcrumb">
              <button
                type="button"
                className="text-button source-back-btn"
                aria-label={
                  route.view === 'edit' && !route.smartKeyLanding && selected
                    ? `返回 ${selected.name}`
                    : '返回模型来源'
                }
                onClick={() =>
                  requestLeave(leaveStatus, () => {
                    if (route.view === 'edit' && !route.smartKeyLanding && selected) {
                      openSource(selected.id, true)
                    } else {
                      openList()
                    }
                  })
                }
              >
                <ChevronLeft aria-hidden="true" />
                <span>
                  {route.view === 'edit' && !route.smartKeyLanding && selected
                    ? selected.name
                    : '模型'}
                </span>
              </button>
              <span className="source-breadcrumb-sep" aria-hidden="true">
                /
              </span>
              <h1 className="settings-pane-title">
                {route.view === 'add'
                  ? '添加来源'
                  : route.smartKeyLanding && selected
                    ? selected.name
                    : '配置'}
              </h1>
            </div>
            <button
              type="button"
              className="icon-button settings-pane-close"
              aria-label="关闭设置"
              title="关闭设置 (Esc)"
              onClick={onCloseDialog}
            >
              <X aria-hidden="true" />
            </button>
          </header>

          {route.view === 'add' || selected?.kind === 'endpoint' ? (
            <ProviderForm
              key={`${formKey}:${formRevision}`}
              mode={route.view === 'add' ? route.presetId : (selected as EndpointInstanceView)}
              adapters={adapters}
              busy={busy || chatgpt.busy || selectedBusy}
              operation={formOperation}
              statusNotice={formNotice}
              scrollPositions={scrollPositions}
              scrollKey={`connection:${formKey}`}
              chatgpt={{
                enabled: state?.chatgpt.enabled ?? false,
                pending: chatgpt.loginPending,
                notice: chatgpt.notice,
                onLogin: () => chatgpt.startLogin(),
              }}
              onSave={save}
              onDelete={
                route.view === 'edit' && selected && !selectedBusy
                  ? () => {
                      setDetailNotice(null)
                      setDeletingId(selected.id)
                    }
                  : undefined
              }
              onCancel={() =>
                requestLeave(leaveStatus, () => {
                  if (route.view === 'edit' && !route.smartKeyLanding && selected) {
                    openSource(selected.id, true)
                  } else {
                    openList()
                  }
                })
              }
              focusTarget={formFocus}
              onDirtyChange={setFormDirty}
              advancedOpen={browsing.advancedOpen.has(formKey)}
              onAdvancedOpenChange={(open) =>
                setBrowsing((view) => changeAdvanced(view, formKey, open))
              }
            />
          ) : (
            <div className="models-empty">
              <p role="status">正在读取连接配置…</p>
            </div>
          )}
        </section>
      )}

      {deletingTarget ? (
        <ModalDialog
          labelledBy="delete-provider-title"
          busy={busy}
          onClose={() => setDeletingId(null)}
        >
          <h2 id="delete-provider-title" className="dialog-title">
            删除「{deletingTarget.name}」？
          </h2>
          <p className="dialog-description">
            删除该连接及其本地凭据，关联的历史对话仍可查看。
            {selection?.instanceId === deletingTarget.id ? ' 删除后需要重新设置默认模型。' : ''}
          </p>
          {detailNotice?.kind === 'error' ? (
            <p className="inline-status" data-kind="error" role="alert">
              {detailNotice.text}
            </p>
          ) : null}
          <div className="dialog-actions">
            <Button variant="outline" disabled={busy} onClick={() => setDeletingId(null)}>
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() =>
                execute('delete', 'detail', async () => {
                  await deleteProvider(deletingTarget.id)
                  setDeletingId(null)
                  setFormDirty(false)
                  setBrowsing((view) => ({ ...view, route: { view: 'list' } }))
                })
              }
            >
              {operation === 'delete' ? '正在删除…' : '确认删除连接'}
            </Button>
          </div>
        </ModalDialog>
      ) : null}
    </>
  )
}
