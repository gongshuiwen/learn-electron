import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, Plus, Trash2, Zap } from 'lucide-react'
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
  type ModelRef,
  type SaveProviderRequest,
} from '@/api'
import { Button, ModalDialog } from '@/components'
import { revealElement } from '@/lib'
import type {
  ProviderBrowsing,
  ProviderBrowsingControls,
  ProviderLeaveControls,
  ProviderRevealTarget,
} from '../browsing'
import { publishProviders, refreshChatModels, refreshProviders } from '../cache'
import { providerHost, resolveModelId, useProviderCatalog } from '../catalog'
import { useChatGPTConnection } from '../use-chatgpt-connection'
import { ChatGPTConnection } from './ChatGPTConnection'
import { ModelCatalog, type InlineNotice } from './ModelCatalog'
import { ProviderDirectory } from './ProviderDirectory'
import { ProviderForm } from './ProviderForm'

type ProviderAction = 'default' | 'models' | 'test' | 'delete'

function changeAdvanced(view: ProviderBrowsing, key: string, open: boolean) {
  if (view.advancedOpen.has(key) === open) return view
  const advancedOpen = new Set(view.advancedOpen)
  if (open) advancedOpen.add(key)
  else advancedOpen.delete(key)
  return { ...view, advancedOpen }
}

export function ModelProviders({
  activeInstanceId,
  repairTarget,
  revealTarget,
  browsing,
  setBrowsing,
  scrollPositions,
  registerLeaveStatus,
  requestLeave,
}: {
  activeInstanceId: string | undefined
  repairTarget: ModelRef | undefined
  revealTarget: ProviderRevealTarget | null
} & ProviderBrowsingControls &
  ProviderLeaveControls) {
  const queryClient = useQueryClient()
  const providers = useGetProviders()
  const adapterResult = useListModelAdapters({
    query: { staleTime: Infinity },
  })
  const adapters = adapterResult.data ?? []
  const state = providers.data
  const allInstances = state?.instances ?? []
  const { instanceId: browsingId, search } = browsing.directory
  const detailsOpen = browsing.modelDetails
  const detailTab = browsing.modelTab
  const [adding, setAdding] = useState<'custom' | 'chatgpt' | null>(null)
  const [formFocus, setFormFocus] = useState<string | null>(null)
  const [formRevision, setFormRevision] = useState(0)
  const [formDirty, setFormDirty] = useState(false)
  const [modelDraft, setModelDraft] = useState<ModelRef | null>(null)
  const [connectionNotice, setConnectionNotice] = useState<InlineNotice | null>(null)
  const [modelNotice, setModelNotice] = useState<InlineNotice | null>(null)
  const [deleting, setDeleting] = useState(false)
  const revealed = useRef<ProviderRevealTarget | null>(null)
  const connectionScrollKey = `connection:${adding ? 'new' : (browsingId ?? '')}`

  const selection = state?.defaultSelection
  const currentConnectionId = selection?.instanceId
  const selectedId = adding
    ? undefined
    : (allInstances.find(({ id }) => id === browsingId)?.id ??
      (repairTarget?.instanceId === browsingId ? browsingId : undefined) ??
      allInstances.find(({ id }) => id === currentConnectionId)?.id ??
      allInstances[0]?.id)
  const selected = allInstances.find(({ id }) => id === selectedId)

  const { account, ready, models, query } = useProviderCatalog(selected)
  const queryError =
    providers.error || adapterResult.error
      ? '无法读取模型连接，请稍后重试。'
      : query.error
        ? `模型目录暂不可用，请点击${models.length ? '刷新模型' : '获取模型'}重试。`
        : ''
  const selectedBusy = Boolean(selectedId && selectedId === activeInstanceId)
  const defaultModelId = selection?.instanceId === selectedId ? selection?.modelId : undefined
  const repairModelId = repairTarget?.instanceId === selectedId ? repairTarget?.modelId : undefined
  const draftModelId = modelDraft?.instanceId === selectedId ? modelDraft?.modelId : undefined
  const modelDirty = Boolean(draftModelId && draftModelId !== defaultModelId)
  const modelId = resolveModelId(models, draftModelId ?? repairModelId ?? defaultModelId)
  const using = Boolean(modelId && defaultModelId === modelId)
  const showModels = !adding && (selected?.kind === 'chatgpt' || detailTab === 'models')
  const showConnectionForm =
    Boolean(adding) || (selected?.kind === 'endpoint' && detailTab === 'connection')
  const formKey = adding ? `new:${adding}` : selected ? `edit:${selected.id}` : ''

  const preferredInstance = selection
    ? allInstances.find(({ id }) => id === selection.instanceId)
    : undefined
  const preferredModelName =
    preferredInstance?.kind === 'endpoint'
      ? (preferredInstance.models.find(({ id }) => id === selection?.modelId)?.name ??
        selection?.modelId)
      : selection?.modelId
  const preferredLabel = selection
    ? selection.instanceId === selectedId
      ? (preferredModelName ?? selection.modelId)
      : `${preferredInstance?.name ?? '实例不可用'} · ${preferredModelName ?? selection.modelId}`
    : '尚未设置'

  let modelHint = using
    ? '新对话使用此模型，已有对话保持原模型。'
    : '选择后点击「设为默认」，仅影响新对话。'
  if (!ready) {
    if (!account) modelHint = '请先在「连接配置」中补充 API Key。'
    else if (account.status === 'busy') modelHint = '账号正在更新，请稍后选择模型。'
    else if (account.status === 'connected')
      modelHint = '账号尚未获得 ChatGPT 计划使用权限，请检查账号或重新授权。'
    else modelHint = '请先完成 ChatGPT 授权，再选择模型。'
  } else if (!models.length) {
    modelHint =
      selected?.kind === 'endpoint'
        ? '可点击「获取模型」，或在「连接配置」中手动填写模型 ID。'
        : '暂无可用模型，请点击「获取模型」重试。'
  } else if (!modelId) {
    modelHint = repairModelId
      ? '原模型未出现在列表中，请获取模型。'
      : '当前模型不可用，请重新选择。'
  }

  function selectInstance(instanceId: string, nextTab?: 'models' | 'connection'): void {
    setAdding(null)
    setFormFocus(null)
    setFormDirty(false)
    setBrowsing((view) => ({
      ...view,
      directory: { ...view.directory, instanceId },
      modelDetails: true,
      ...(nextTab ? { modelTab: nextTab } : {}),
    }))
    if (instanceId !== selectedId) {
      setModelDraft(null)
      setConnectionNotice(null)
      setModelNotice(null)
    }
    setDeleting(false)
  }

  const chatgpt = useChatGPTConnection({
    state: state?.chatgpt ?? null,
    onCreated(instanceId) {
      selectInstance(instanceId, 'models')
    },
    onConnected(instanceId) {
      if (selectedId && selectedId !== instanceId) {
        setModelNotice({ text: 'ChatGPT 登录成功，可在提供商列表中查看账号。', kind: 'success' })
        return
      }
      selectInstance(instanceId, 'models')
      setModelNotice({
        text:
          currentConnectionId === instanceId ? '登录成功。' : '登录成功，可设为新对话默认模型。',
        kind: 'success',
      })
    },
  })

  const action = useMutation({
    mutationFn: async ({
      action: kind,
      run,
    }: {
      action: ProviderAction
      run: () => Promise<InlineNotice | void>
    }) => {
      if (kind === 'test') setConnectionNotice({ text: '正在测试连接…', kind: 'pending' })
      else if (kind === 'models') setModelNotice({ text: '正在获取模型…', kind: 'pending' })
      else if (kind === 'default') setModelNotice({ text: '正在保存…', kind: 'pending' })
      const feedback = await run()
      await refreshProviders(queryClient).catch(() => {
        const failed: InlineNotice = {
          text: '操作已完成，但状态刷新失败，请重新打开设置。',
          kind: 'error',
        }
        if (kind === 'test') setConnectionNotice(failed)
        else setModelNotice(failed)
      })
      if (feedback) {
        if (kind === 'test' && selected?.kind === 'endpoint') setConnectionNotice(feedback)
        else setModelNotice(feedback)
      }
    },
    onError: async (error, { action: kind }) => {
      const refreshed = await refreshProviders(queryClient).then(
        () => true,
        () => false,
      )
      const feedback: InlineNotice = {
        text: error.message + (refreshed ? '' : ' 状态刷新失败，请重新打开设置。'),
        kind: 'error',
      }
      if (kind === 'test' && selected?.kind === 'endpoint') setConnectionNotice(feedback)
      else setModelNotice(feedback)
    },
  })

  const saveMutation = useMutation({
    gcTime: 0,
    mutationFn: async (body: SaveProviderRequest) => {
      const editingId = !adding && selected?.kind === 'endpoint' ? selected.id : undefined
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
        selectInstance(entry.id, editingId ? 'connection' : 'models')
      }
      const setSaveNotice = editingId ? setConnectionNotice : setModelNotice
      setSaveNotice({ text: '已保存', kind: 'success' })
      await refreshChatModels(queryClient).catch(() =>
        setSaveNotice({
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
    formOperation === 'save' || formOperation === 'login' || (operation === 'default' && modelDirty)
      ? 'busy'
      : modelDirty || formDirty
        ? 'dirty'
        : 'clean'

  useLayoutEffect(() => registerLeaveStatus(leaveStatus), [leaveStatus, registerLeaveStatus])

  useEffect(() => {
    if (!revealTarget || revealed.current === revealTarget) return
    const needsForm =
      revealTarget.view === 'connection' ||
      revealTarget.view === 'form' ||
      revealTarget.view === 'advanced'
    if (needsForm && (providers.isPending || adapterResult.isPending)) return

    const frame = requestAnimationFrame(() => {
      revealed.current = revealTarget
      if (revealTarget.view === 'directory') {
        setBrowsing((view) => ({ ...view, modelDetails: false }))
        revealElement(revealTarget.id)
        return
      }
      if (!needsForm) {
        setAdding(null)
        setBrowsing((view) => ({ ...view, modelDetails: true, modelTab: 'models' }))
        requestAnimationFrame(() => revealElement(revealTarget.id, 'setting-provider-directory'))
        return
      }
      if (selected?.kind === 'endpoint') {
        setAdding(null)
        setBrowsing((view) => ({
          ...changeAdvanced(
            view,
            `edit:${selected.id}`,
            revealTarget.view === 'advanced' || view.advancedOpen.has(`edit:${selected.id}`),
          ),
          modelDetails: true,
          modelTab: 'connection',
        }))
        setFormFocus(revealTarget.id)
      } else if (adapters.length) {
        requestLeave(leaveStatus, () => {
          setModelDraft(null)
          setAdding('custom')
          setBrowsing((view) => ({
            ...changeAdvanced(
              view,
              'new:custom',
              revealTarget.view === 'advanced' || view.advancedOpen.has('new:custom'),
            ),
            modelDetails: true,
            modelTab: 'connection',
          }))
          setFormFocus(revealTarget.id)
        })
      } else {
        revealElement('setting-provider-directory')
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [
    revealTarget,
    providers.isPending,
    adapterResult.isPending,
    adapters.length,
    selected,
    setBrowsing,
    requestLeave,
    leaveStatus,
  ])

  function execute(actionName: ProviderAction, run: () => Promise<InlineNotice | void>): void {
    action.mutate({ action: actionName, run })
  }

  function startAdding(): void {
    requestLeave(leaveStatus, () => {
      setModelDraft(null)
      setFormDirty(false)
      setConnectionNotice(null)
      chatgpt.setNotice(null)
      setAdding('custom')
      setBrowsing((view) => ({ ...view, modelDetails: true, modelTab: 'connection' }))
    })
  }

  async function save(body: SaveProviderRequest): Promise<void> {
    try {
      await saveMutation.mutateAsync(body)
    } finally {
      saveMutation.reset()
    }
  }

  const detailHost =
    !adding && selected?.kind === 'endpoint'
      ? providerHost(selected.baseUrl)
      : !adding && selected?.kind === 'chatgpt'
        ? 'ChatGPT'
        : ''
  const canDeleteSelected =
    Boolean(selected) &&
    !adding &&
    !busy &&
    !selectedBusy &&
    (selected?.kind === 'endpoint' ||
      selected?.status === 'signed_out' ||
      selected?.status === 'reauth_required')

  const emptyDirectory = Boolean(state && allInstances.length === 0 && !adding && !repairTarget)
  const showTabs = !adding && selected?.kind === 'endpoint'

  return (
    <div
      className="model-settings"
      data-level={detailsOpen && (adding || selected || repairTarget) ? 'detail' : 'directory'}
      data-empty={emptyDirectory || undefined}
    >
      <ProviderDirectory
        instances={allInstances}
        hasState={Boolean(state)}
        loadError={Boolean(providers.error)}
        standaloneEmpty={emptyDirectory}
        search={search}
        selectedId={selectedId}
        adding={Boolean(adding)}
        busy={busy}
        canAdd={Boolean(state && adapters.length)}
        scrollPositions={scrollPositions}
        onSearchChange={(value) =>
          setBrowsing((view) => ({
            ...view,
            directory: { ...view.directory, search: value },
          }))
        }
        onAdd={startAdding}
        onSelect={(instanceId) => {
          if (!adding && instanceId === selectedId) selectInstance(instanceId)
          else requestLeave(leaveStatus, () => selectInstance(instanceId))
        }}
      />

      {!emptyDirectory ? (
        <section className="model-detail" data-instance-id={selected?.id} aria-label="供应商详情">
          {adding || selected ? (
            <>
              <div className="model-panel-header">
                <header className="settings-section-header">
                  <Button
                    variant="ghost"
                    className="icon-button model-directory-back hidden max-[960px]:inline-grid"
                    aria-label="返回提供商列表"
                    title="返回提供商列表"
                    onClick={() => setBrowsing((view) => ({ ...view, modelDetails: false }))}
                  >
                    <ChevronLeft aria-hidden="true" />
                  </Button>
                  <div className="settings-section-heading">
                    <h2>{adding ? '添加提供商' : selected!.name}</h2>
                    {detailHost ? (
                      <span className="settings-section-meta" title={detailHost}>
                        {detailHost}
                      </span>
                    ) : null}
                  </div>
                  {!adding && selected?.kind === 'chatgpt' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || selectedBusy || !ready || !modelId}
                      aria-busy={operation === 'test'}
                      onClick={() =>
                        execute('test', async () => {
                          await testProvider(selected.id, { modelId })
                          return { text: '连接正常', kind: 'success' }
                        })
                      }
                    >
                      <Zap aria-hidden="true" />
                      <span className="settings-action-label">
                        <span aria-hidden={operation === 'test'}>测试连接</span>
                        <span aria-hidden={operation !== 'test'}>测试中…</span>
                      </span>
                    </Button>
                  ) : null}
                  {!adding && selected ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="provider-delete-action"
                      disabled={!canDeleteSelected}
                      aria-label="删除连接"
                      title={
                        selected.kind === 'chatgpt' && selected.status === 'connected'
                          ? '请先退出登录再删除连接'
                          : '删除连接'
                      }
                      onClick={() => setDeleting(true)}
                    >
                      <Trash2 aria-hidden="true" />
                      <span>删除</span>
                    </Button>
                  ) : null}
                </header>

                {showTabs ? (
                  <div className="provider-tabs" role="tablist" aria-label="提供商设置">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={showModels}
                      onClick={() =>
                        requestLeave(formDirty ? 'dirty' : 'clean', () => {
                          setFormDirty(false)
                          setBrowsing((view) => ({ ...view, modelTab: 'models' }))
                        })
                      }
                    >
                      可用模型
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={showConnectionForm}
                      onClick={() =>
                        requestLeave(modelDirty ? 'dirty' : 'clean', () => {
                          setModelDraft(null)
                          setBrowsing((view) => ({ ...view, modelTab: 'connection' }))
                        })
                      }
                    >
                      连接配置
                    </button>
                  </div>
                ) : null}
              </div>

              {selectedBusy && !adding ? (
                <p className="provider-busy-note" role="status">
                  此连接正在生成，暂时不能编辑、删除、获取模型或测试。
                </p>
              ) : null}

              {!adding && account && state?.chatgpt.enabled ? (
                <ChatGPTConnection
                  selected={account}
                  blocked={busy || selectedBusy}
                  connection={chatgpt}
                />
              ) : null}

              <div className="connection-detail">
                {showConnectionForm ? (
                  <ProviderForm
                    key={`${formKey}:${formRevision}`}
                    mode={adding ?? (selected as Extract<typeof selected, { kind: 'endpoint' }>)}
                    adapters={adapters}
                    busy={busy || chatgpt.busy || selectedBusy}
                    operation={formOperation}
                    statusNotice={connectionNotice}
                    scrollPositions={scrollPositions}
                    scrollKey={connectionScrollKey}
                    chatgpt={{
                      enabled: state?.chatgpt.enabled ?? false,
                      pending: chatgpt.loginPending,
                      notice: chatgpt.notice,
                      onLogin: () => chatgpt.startLogin(),
                    }}
                    onSave={save}
                    onTest={
                      !adding && selected
                        ? () =>
                            execute('test', async () => {
                              await testProvider(selected.id, { modelId })
                              return { text: '连接正常', kind: 'success' }
                            })
                        : undefined
                    }
                    canTest={Boolean(!adding && selected && ready && modelId && !selectedBusy)}
                    onCancel={
                      adding
                        ? () =>
                            requestLeave(formDirty ? 'dirty' : 'clean', () => {
                              setFormDirty(false)
                              setAdding(null)
                              setBrowsing((view) => ({ ...view, modelDetails: false }))
                            })
                        : undefined
                    }
                    focusTarget={formFocus}
                    onDirtyChange={setFormDirty}
                    advancedOpen={browsing.advancedOpen.has(formKey)}
                    onAdvancedOpenChange={(open) =>
                      setBrowsing((view) => changeAdvanced(view, formKey, open))
                    }
                  />
                ) : null}

                {showModels && selected ? (
                  <ModelCatalog
                    models={models}
                    modelId={modelId}
                    defaultId={defaultModelId}
                    bindingModelId={repairModelId}
                    hint={modelHint}
                    disabled={busy || !ready}
                    instanceId={selected.id}
                    search={browsing.modelSearches.get(selected.id) ?? ''}
                    onSearch={(value) =>
                      setBrowsing((view) => ({
                        ...view,
                        modelSearches: new Map(view.modelSearches).set(selected.id, value),
                      }))
                    }
                    scrollPositions={scrollPositions}
                    onSelect={(nextModelId) => {
                      setModelDraft({ instanceId: selected.id, modelId: nextModelId })
                      setModelNotice(null)
                    }}
                    refreshDisabled={busy || selectedBusy || !ready}
                    refreshPending={operation === 'models'}
                    onRefresh={() =>
                      execute('models', async () => {
                        const nextModels = await refreshProviderModels(selected.id)
                        if (selected.kind === 'chatgpt') {
                          const queryKey = getListProviderModelsQueryKey(selected.id)
                          await queryClient.cancelQueries({ queryKey })
                          queryClient.setQueryData(queryKey, nextModels)
                        }
                        return { text: `已获取 ${nextModels.length} 个模型`, kind: 'success' }
                      })
                    }
                    saveDisabled={busy || !ready}
                    savePending={operation === 'default'}
                    canSave={Boolean(modelId && !using)}
                    preferredLabel={preferredLabel}
                    error={queryError}
                    notice={deleting ? null : modelNotice}
                    onSave={() =>
                      execute('default', async () => {
                        const saved = await selectDefaultModel({
                          instanceId: selected.id,
                          modelId,
                        })
                        setModelDraft(null)
                        await publishProviders(queryClient, saved)
                        return { text: '已设为新对话的默认模型', kind: 'success' }
                      })
                    }
                  />
                ) : null}
              </div>
            </>
          ) : state && repairModelId ? (
            <div className="models-empty">
              <p role="status">会话绑定的连接实例已移除。返回对话后可另开对话。</p>
            </div>
          ) : (
            <div className="models-empty">
              <p>选择一个提供商查看模型或连接配置</p>
              {state && adapters.length > 0 ? (
                <Button variant="outline" onClick={startAdding}>
                  <Plus aria-hidden="true" />
                  添加提供商
                </Button>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {deleting && selected ? (
        <ModalDialog
          labelledBy="delete-provider-title"
          busy={busy}
          onClose={() => setDeleting(false)}
        >
          <h2 id="delete-provider-title" className="dialog-title">
            删除「{selected.name}」？
          </h2>
          <p className="dialog-description">
            删除该连接及其本地凭据，关联的历史对话仍可查看。
            {selection?.instanceId === selected.id ? ' 删除后需要重新设置默认模型。' : ''}
          </p>
          {modelNotice?.kind === 'error' ? (
            <p className="inline-status account-status" data-kind="error" role="alert">
              {modelNotice.text}
            </p>
          ) : null}
          <div className="dialog-actions">
            <Button variant="outline" disabled={busy} onClick={() => setDeleting(false)}>
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() =>
                execute('delete', async () => {
                  await deleteProvider(selected.id)
                  setModelDraft(null)
                  setDeleting(false)
                })
              }
            >
              {operation === 'delete' ? '正在删除…' : '确认删除连接'}
            </Button>
          </div>
        </ModalDialog>
      ) : null}
    </div>
  )
}
