import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, Plus, UserRoundPlus } from 'lucide-react'
import type { ModelRef, SaveProviderRequest } from '@/api/generated/schemas'
import { Button } from '@/components/ui/button'
import { SearchField } from '@/components/ui/search-field'
import {
  useSettingsScroll,
  type SettingsBrowsing,
  type SettingsBrowsingControls,
} from '@/features/settings/browsing'
import { revealSetting, type SettingsLeaveControls } from '@/features/settings/settings-navigation'
import { settingsLabels, type SettingSearchTarget } from '@/features/settings/routes'
import {
  createProvider,
  updateProvider,
  selectDefaultModel,
  refreshProviderModels,
  testProvider,
  deleteProvider,
  useGetProviders,
  useListModelAdapters,
  getListProviderModelsQueryKey,
} from '@/api/generated/client'
import { publishProviders, refreshProviders, refreshChatModels } from './cache'
import { ChatGPTConnection } from '@/features/chatgpt/ChatGPTConnection'
import { useChatGPTConnection } from '@/features/chatgpt/use-chatgpt-connection'
import { ProviderForm, type ProviderFormMode } from './ProviderForm'
import { ModelCatalog } from './ModelCatalog'
import { matchesProvider, resolveModelId, useProviderCatalog } from './catalog'

type ProviderAction = 'default' | 'models' | 'test' | 'delete'

function providerFormKey(mode: ProviderFormMode): string {
  return typeof mode === 'string' ? `new:${mode}` : `edit:${mode.id}`
}

function changeAdvanced(view: SettingsBrowsing, key: string, open: boolean) {
  if (view.advancedOpen.has(key) === open) return view
  const advancedOpen = new Set(view.advancedOpen)
  if (open) advancedOpen.add(key)
  else advancedOpen.delete(key)
  return { ...view, advancedOpen }
}

export function ModelProviders({
  section,
  activeInstanceId,
  repairTarget,
  searchTarget,
  browsing,
  setBrowsing,
  scrollPositions,
  registerLeaveStatus,
  requestLeave,
}: {
  section: 'models' | 'accounts'
  activeInstanceId: string | undefined
  repairTarget: ModelRef | undefined
  searchTarget: SettingSearchTarget | null
} & SettingsBrowsingControls &
  SettingsLeaveControls) {
  const queryClient = useQueryClient()
  const providers = useGetProviders()
  const accounts = section === 'accounts'
  const adapterResult = useListModelAdapters({ query: { enabled: !accounts, staleTime: Infinity } })
  const adapters = adapterResult.data ?? []
  const state = providers.data
  const directory = accounts
    ? state?.instances.filter(({ kind }) => kind === 'chatgpt')
    : state?.instances
  const { instanceId: browsingId, search } = browsing.directories[section]
  const detailsOpen = browsing.modelDetails
  const detailTab = browsing.modelTab
  const [modelDraft, setModelDraft] = useState<ModelRef | null>(null)
  const [form, setForm] = useState<{ mode: ProviderFormMode; focusTarget?: string } | null>(null)
  const revealed = useRef<SettingSearchTarget | null>(null)
  const [formDirty, setFormDirty] = useState(false)
  const editingId = typeof form?.mode === 'object' ? form.mode.id : undefined
  const formKey = form ? providerFormKey(form.mode) : ''
  const [notice, setNotice] = useState('')
  const [deleting, setDeleting] = useState(false)
  const selection = state?.defaultSelection
  const currentConnectionId = selection?.instanceId
  const selectedId =
    directory?.find(({ id }) => id === browsingId)?.id ??
    (!accounts && repairTarget?.instanceId === browsingId ? browsingId : undefined) ??
    directory?.find(({ id }) => id === currentConnectionId)?.id ??
    directory?.[0]?.id
  const selected = directory?.find(({ id }) => id === selectedId)
  const listed = directory?.filter((entry) => matchesProvider(search, entry))
  const listScroll = useSettingsScroll<HTMLElement>(scrollPositions, `providers:${section}`)
  const { account, ready, models, query } = useProviderCatalog(selected, !accounts)
  const queryError =
    providers.error || (!accounts && adapterResult.error)
      ? '无法读取模型连接，请稍后重试。'
      : !accounts && query.error
        ? `模型目录暂不可用，请点击${models.length ? '刷新模型' : '获取模型'}重试。`
        : ''
  const selectedBusy = selectedId === activeInstanceId
  const defaultModelId = selection?.instanceId === selectedId ? selection?.modelId : undefined
  const repairModelId = repairTarget?.instanceId === selectedId ? repairTarget?.modelId : undefined
  const draftModelId = modelDraft?.instanceId === selectedId ? modelDraft?.modelId : undefined
  const modelDirty = Boolean(draftModelId && draftModelId !== defaultModelId)
  const modelId = resolveModelId(models, draftModelId ?? repairModelId ?? defaultModelId)
  const using = defaultModelId === modelId
  const showModels = !accounts && (selected?.kind === 'chatgpt' || detailTab === 'models')
  let modelHint = using
    ? '新会话使用此模型，已有对话保持原模型。'
    : '选择后点击“设为默认模型”；已有对话保持原模型。'
  if (!ready) {
    if (!account) modelHint = '请先编辑连接并补充 API Key，才能使用此连接。'
    else if (account.status === 'busy') modelHint = '账号正在更新，请稍后选择模型。'
    else if (account.status === 'connected')
      modelHint = '账号尚未获得 ChatGPT 计划使用权限，请检查账号或重新授权。'
    else modelHint = '请先完成 ChatGPT 授权，再选择模型。'
  } else if (!models.length) {
    modelHint =
      selected?.kind === 'endpoint'
        ? '暂无模型，请获取模型或编辑连接手动添加。'
        : '暂无模型，请点击“获取模型”重试。'
  } else if (!modelId) {
    modelHint = repairModelId
      ? '原模型未出现在列表中，请获取模型。'
      : '当前模型不可用，请重新选择。'
  }

  function selectInstance(instanceId: string): void {
    setBrowsing((view) => ({
      ...view,
      directories: {
        ...view.directories,
        [section]: { ...view.directories[section], instanceId },
      },
      modelDetails: !accounts || view.modelDetails,
    }))
    if (instanceId !== selectedId) setModelDraft(null)
    setDeleting(false)
  }

  function closeForm() {
    setForm(null)
    setFormDirty(false)
  }

  const chatgpt = useChatGPTConnection({
    state: state?.chatgpt ?? null,
    onCreated(instanceId) {
      selectInstance(instanceId)
      closeForm()
    },
    onConnected(instanceId) {
      if (selectedId && selectedId !== instanceId) {
        setNotice('ChatGPT 登录成功，可在供应商列表中查看账号。')
        return
      }
      selectInstance(instanceId)
      setNotice(
        currentConnectionId === instanceId
          ? '登录成功。'
          : '登录成功，可设为默认模型或返回聊天选择。',
      )
    },
  })
  const action = useMutation({
    mutationFn: async ({ run }: { action: ProviderAction; run: () => Promise<unknown> }) => {
      setNotice('')
      await run()
      await refreshProviders(queryClient).catch(() =>
        setNotice('操作已完成，但状态刷新失败，请重新打开设置。'),
      )
    },
    onError: async (error) => {
      const refreshed = await refreshProviders(queryClient).then(
        () => true,
        () => false,
      )
      setNotice(error.message + (refreshed ? '' : ' 状态刷新失败，请重新打开设置。'))
    },
  })
  const saveMutation = useMutation({
    gcTime: 0,
    mutationFn: async (body: SaveProviderRequest) => {
      const saved = editingId ? await updateProvider(editingId, body) : await createProvider(body)
      const entry = editingId
        ? saved.instances.find(({ id }) => id === editingId)
        : saved.instances.find(
            (item) =>
              item.kind === 'endpoint' && !state?.instances.some(({ id }) => id === item.id),
          )
      await publishProviders(queryClient, saved)
      if (entry) selectInstance(entry.id)
      await refreshChatModels(queryClient).catch(() =>
        setNotice('连接已保存，但聊天状态刷新失败，请重新打开设置。'),
      )
    },
  })
  const operation = action.isPending ? action.variables.action : null
  const busy = saveMutation.isPending || action.isPending
  const formOperation = saveMutation.isPending ? 'save' : chatgpt.startingNewLogin ? 'login' : null
  const formStatus = form && formOperation ? 'busy' : formDirty ? 'dirty' : 'clean'
  const leaveStatus =
    formStatus === 'busy' || (operation === 'default' && modelDirty)
      ? 'busy'
      : modelDirty
        ? 'dirty'
        : formStatus
  useLayoutEffect(() => registerLeaveStatus(leaveStatus), [leaveStatus, registerLeaveStatus])

  useEffect(() => {
    if (searchTarget?.section !== section || revealed.current === searchTarget) return
    const opensForm = searchTarget.view === 'form' || searchTarget.view === 'advanced'
    if (opensForm && (providers.isPending || adapterResult.isPending)) return
    revealed.current = searchTarget
    if (!opensForm) {
      revealSetting(searchTarget.id, 'setting-provider-directory')
      return
    }
    if (busy || !adapters.length || (selected?.kind === 'endpoint' && selectedBusy)) {
      revealSetting('setting-connection', 'setting-provider-directory')
      return
    }

    const mode = selected?.kind === 'endpoint' ? selected : 'custom'
    const openForm = () => {
      setForm({ mode, focusTarget: searchTarget.id })
      if (searchTarget.view === 'advanced')
        setBrowsing((view) => changeAdvanced(view, providerFormKey(mode), true))
    }
    if (mode === 'custom') {
      requestLeave(leaveStatus, () => {
        setModelDraft(null)
        openForm()
      })
    } else openForm()
  }, [
    searchTarget,
    section,
    providers.isPending,
    adapterResult.isPending,
    busy,
    adapters.length,
    selected,
    selectedBusy,
    setBrowsing,
    requestLeave,
    leaveStatus,
  ])

  function execute(actionName: ProviderAction, run: () => Promise<unknown>): void {
    action.mutate({ action: actionName, run })
  }

  function addProvider(mode: 'custom' | 'chatgpt' | 'account'): void {
    requestLeave(leaveStatus, () => {
      setModelDraft(null)
      chatgpt.setNotice(null)
      setForm({ mode })
    })
  }

  async function save(body: SaveProviderRequest): Promise<void> {
    try {
      await saveMutation.mutateAsync(body)
    } finally {
      saveMutation.reset()
    }
  }

  return (
    <section className="model-connections" aria-label={accounts ? '账户设置' : '模型设置'}>
      <header className="connection-heading">
        <h2
          id={accounts ? 'setting-chatgpt-account' : undefined}
          tabIndex={accounts ? -1 : undefined}
          className="section-title"
        >
          {settingsLabels[section]}
        </h2>
        <Button
          variant="outline"
          disabled={busy || !state || (accounts ? !state.chatgpt.enabled : !adapters.length)}
          onClick={() => addProvider(accounts ? 'account' : 'custom')}
        >
          {accounts ? <UserRoundPlus aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {accounts ? '添加账号' : '添加提供商'}
        </Button>
      </header>
      {queryError ? (
        <p role="status" className="provider-notice">
          {queryError}
        </p>
      ) : null}
      {state && !accounts ? (
        <p role="status" className="provider-default">
          {selection
            ? '新会话默认：' +
              (state.instances.find(({ id }) => id === selection.instanceId)?.name ??
                '实例不可用') +
              ' · ' +
              selection.modelId
            : '尚未设置默认模型。'}
        </p>
      ) : null}
      <div
        className="provider-layout"
        data-detail={accounts ? undefined : detailsOpen && Boolean(selected || repairTarget)}
      >
        <nav
          id={accounts ? undefined : 'setting-provider-directory'}
          className="provider-list"
          aria-label={accounts ? 'ChatGPT 账号列表' : '供应商实例'}
          tabIndex={accounts ? undefined : -1}
          {...listScroll}
        >
          {!state ? (
            <p role="status">{providers.error ? '无法读取供应商。' : '正在读取供应商…'}</p>
          ) : null}
          {directory?.length === 0 ? (
            <div className="provider-empty">
              <p>{accounts ? '还没有 ChatGPT 账号' : '还没有供应商'}</p>
              <p>
                {accounts
                  ? '添加账号以连接你的 ChatGPT 计划。'
                  : '添加供应商或连接 ChatGPT 订阅，然后选择模型。'}
              </p>
            </div>
          ) : null}
          {directory?.length ? (
            <SearchField
              aria-label={accounts ? '搜索账号' : '搜索供应商'}
              placeholder={accounts ? '搜索账号' : '搜索名称或域名'}
              value={search}
              onChange={(event) => {
                const value = event.currentTarget.value
                setBrowsing((view) => ({
                  ...view,
                  directories: {
                    ...view.directories,
                    [section]: { ...view.directories[section], search: value },
                  },
                }))
              }}
            />
          ) : null}
          {search.trim() && !listed?.length ? <p role="status">没有匹配的连接</p> : null}
          {listed?.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-label={'选择 ' + (entry.kind === 'chatgpt' ? 'ChatGPT · ' : '') + entry.name}
              aria-description={entry.kind === 'endpoint' ? entry.baseUrl : undefined}
              aria-pressed={selectedId === entry.id}
              data-instance-id={entry.id}
              title={entry.name}
              disabled={busy}
              onClick={() => {
                if (entry.id === selectedId) selectInstance(entry.id)
                else
                  requestLeave(leaveStatus, () => {
                    selectInstance(entry.id)
                    setNotice('')
                  })
              }}
            >
              <span className="flex min-w-0 items-center justify-between gap-2">
                <strong className="truncate">{entry.name}</strong>
                {selection?.instanceId === entry.id ? <small>默认</small> : null}
              </span>
              <span className="mt-1 block truncate text-xs text-stone-500 dark:text-stone-400">
                {entry.kind === 'chatgpt'
                  ? entry.status === 'authorizing'
                    ? 'ChatGPT · 授权中'
                    : entry.status === 'busy'
                      ? 'ChatGPT · 更新中'
                      : entry.status === 'connected' && entry.planUsage
                        ? 'ChatGPT · 已授权'
                        : 'ChatGPT · 待授权'
                  : entry.authentication === 'api-key' && !entry.hasCredential
                    ? '需要 API Key'
                    : entry.baseUrl}
              </span>
              <ChevronRight className="provider-chevron" aria-hidden="true" />
            </button>
          ))}
        </nav>
        <div className="provider-detail">
          {!accounts && detailsOpen ? (
            <button
              className="provider-back provider-action"
              type="button"
              onClick={() => setBrowsing((view) => ({ ...view, modelDetails: false }))}
            >
              <ArrowLeft aria-hidden="true" />
              返回供应商
            </button>
          ) : null}
          {selected ? (
            <section
              className="settings-section provider-panel"
              data-instance-id={selected.id}
              aria-label="供应商详情"
            >
              <header className="flex flex-wrap items-start justify-between gap-3">
                <h3 className="text-base font-semibold break-all">{selected.name}</h3>
                <div className="flex flex-wrap gap-1">
                  {selected.kind === 'endpoint' ? (
                    <button
                      type="button"
                      className="provider-action"
                      disabled={busy || selectedBusy}
                      onClick={() => setForm({ mode: selected })}
                    >
                      编辑连接
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="provider-action"
                    disabled={
                      busy ||
                      selectedBusy ||
                      (selected.kind === 'chatgpt' &&
                        selected.status !== 'signed_out' &&
                        selected.status !== 'reauth_required')
                    }
                    onClick={() => setDeleting(true)}
                  >
                    删除连接
                  </button>
                </div>
              </header>
              {account && state?.chatgpt.enabled ? (
                <ChatGPTConnection
                  selected={account}
                  blocked={busy}
                  connection={chatgpt}
                  onAdd={accounts ? undefined : () => addProvider('chatgpt')}
                />
              ) : null}
              {selected.kind === 'endpoint' ? (
                <div className="provider-tabs" role="group" aria-label="连接详情">
                  <button
                    type="button"
                    aria-pressed={detailTab === 'models'}
                    onClick={() => setBrowsing((view) => ({ ...view, modelTab: 'models' }))}
                  >
                    可用模型
                  </button>
                  <button
                    type="button"
                    aria-pressed={detailTab === 'connection'}
                    onClick={() => setBrowsing((view) => ({ ...view, modelTab: 'connection' }))}
                  >
                    连接配置
                  </button>
                </div>
              ) : null}
              {selected.kind === 'endpoint' ? (
                <dl
                  id="setting-connection"
                  tabIndex={-1}
                  className="provider-info"
                  hidden={detailTab !== 'connection'}
                >
                  <div>
                    <dt>接口协议</dt>
                    <dd>
                      {adapters.find(({ id }) => id === selected.protocol)?.name ??
                        selected.protocol}
                    </dd>
                  </div>
                  <div>
                    <dt>API 地址</dt>
                    <dd className="break-all">{selected.baseUrl}</dd>
                  </div>
                  <div>
                    <dt>认证</dt>
                    <dd>
                      {selected.authentication === 'none'
                        ? '无需 API Key'
                        : selected.hasCredential
                          ? 'API Key 已保存'
                          : '缺少 API Key，请编辑连接补充'}
                    </dd>
                  </div>
                </dl>
              ) : null}
              {selectedBusy ? (
                <p className="text-xs leading-6 text-stone-500 dark:text-stone-400">
                  此连接正在生成，暂时不能编辑、删除、获取模型或测试。
                </p>
              ) : null}
              {showModels ? (
                <>
                  <ModelCatalog
                    models={models}
                    modelId={modelId}
                    defaultId={defaultModelId}
                    bindingModelId={repairModelId}
                    hint={modelHint}
                    disabled={busy || !ready}
                    instanceId={selected.id}
                    search={browsing.modelSearches.get(selected.id) ?? ''}
                    onSearch={(search) =>
                      setBrowsing((view) => ({
                        ...view,
                        modelSearches: new Map(view.modelSearches).set(selected.id, search),
                      }))
                    }
                    scrollPositions={scrollPositions}
                    onSelect={(modelId) => setModelDraft({ instanceId: selected.id, modelId })}
                  />
                  <div id="setting-model-default" tabIndex={-1} className="connection-actions">
                    <Button
                      disabled={busy || !ready || !modelId || using}
                      onClick={() =>
                        execute('default', async () => {
                          const saved = await selectDefaultModel({
                            instanceId: selected.id,
                            modelId,
                          })
                          setModelDraft(null)
                          await publishProviders(queryClient, saved)
                        })
                      }
                    >
                      {operation === 'default'
                        ? '正在设置…'
                        : using
                          ? '已设为默认'
                          : '设为默认模型'}
                    </Button>
                    <Button
                      variant="outline"
                      disabled={busy || selectedBusy || !ready}
                      onClick={() =>
                        execute('models', async () => {
                          const models = await refreshProviderModels(selected.id)
                          if (selected.kind === 'chatgpt') {
                            const queryKey = getListProviderModelsQueryKey(selected.id)
                            await queryClient.cancelQueries({ queryKey })
                            queryClient.setQueryData(queryKey, models)
                          }
                          setNotice('模型列表已更新。')
                        })
                      }
                    >
                      {operation === 'models'
                        ? models.length
                          ? '正在刷新…'
                          : '正在获取…'
                        : models.length
                          ? '刷新模型'
                          : '获取模型'}
                    </Button>
                    <Button
                      variant="outline"
                      disabled={busy || selectedBusy || !ready || !modelId}
                      onClick={() =>
                        execute('test', async () => {
                          await testProvider(selected.id, { modelId })
                          setNotice('连接测试成功。')
                        })
                      }
                    >
                      {operation === 'test' ? '正在测试…' : '测试连接'}
                    </Button>
                  </div>
                  <p className="text-xs leading-6 text-muted-foreground">
                    测试连接会发送简短请求，可能产生少量用量。
                  </p>
                </>
              ) : null}
              {notice ? (
                <p role="status" className="provider-notice">
                  {notice}
                </p>
              ) : null}
              {deleting ? (
                <div className="space-y-2 border-l-2 border-red-600 pl-3" role="alert">
                  <p>删除“{selected.name}”及其凭据？关联历史仍可查看。</p>
                  {selection?.instanceId === selected.id ? (
                    <p>删除后需要重新设置默认模型。</p>
                  ) : null}
                  <div className="flex gap-3">
                    <button
                      type="button"
                      disabled={busy}
                      className="text-red-700 underline dark:text-red-300"
                      onClick={() =>
                        execute('delete', async () => {
                          await deleteProvider(selected.id)
                          setModelDraft(null)
                          setDeleting(false)
                        })
                      }
                    >
                      {operation === 'delete' ? '正在删除…' : '确认删除连接'}
                    </button>
                    <button type="button" disabled={busy} onClick={() => setDeleting(false)}>
                      取消
                    </button>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}
          {state && repairModelId && !selected ? (
            <p role="status" className="provider-notice">
              会话绑定的连接实例已移除。返回聊天后可另开对话。
            </p>
          ) : null}
          {notice && !selected ? (
            <p role="status" className="provider-notice">
              {notice}
            </p>
          ) : null}
        </div>
      </div>
      {form ? (
        <ProviderForm
          mode={form.mode}
          adapters={adapters}
          busy={busy || chatgpt.busy || Boolean(editingId && editingId === activeInstanceId)}
          operation={formOperation}
          chatgpt={{
            enabled: state?.chatgpt.enabled ?? false,
            pending: chatgpt.loginPending,
            notice: chatgpt.notice,
            onLogin: () => chatgpt.startLogin(),
          }}
          onSave={save}
          onClose={closeForm}
          focusTarget={form.focusTarget ?? null}
          onDirtyChange={setFormDirty}
          requestLeave={(proceed) => requestLeave(formStatus, proceed)}
          advancedOpen={browsing.advancedOpen.has(formKey)}
          onAdvancedOpenChange={(open) =>
            setBrowsing((view) => changeAdvanced(view, formKey, open))
          }
        />
      ) : null}
    </section>
  )
}
