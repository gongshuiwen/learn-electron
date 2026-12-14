import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  createAcpAgent,
  deleteAcpAgent,
  getGetAcpAgentsQueryKey,
  getListConversationsQueryKey,
  testAcpAgent,
  updateAcpAgent,
  useGetAcpAgents,
  type AcpAgentsState,
  type AcpAgentView,
  type AcpPresetKind,
  type SaveAcpAgentRequest,
} from '@/api'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  BusyLabel,
  EmptyState,
  InlineBanner,
  InlineStatus,
  PaneBody,
  PaneFooter,
  PaneHeader,
} from '@/components'
import { revealElement, useScrollMemory, type ScrollPositions } from '@/lib'
import { patchAcpAgentEnabled, type AcpNotice } from '../form'
import { AcpAgentForm } from './AcpAgentForm'
import { AcpAgentList } from './AcpAgentList'

type LeaveStatus = 'clean' | 'dirty' | 'busy'
type AcpRoute =
  | { view: 'list' }
  | { view: 'add'; preset?: AcpPresetKind | undefined }
  | { view: 'edit'; profileId: string }

export type AcpRevealTarget = {
  id: string
  view?: 'list' | 'add' | 'edit' | undefined
  profileId?: string | undefined
}

const emptyProfiles: readonly AcpAgentView[] = []

export function AcpSettings({
  activeAcpProfileId,
  initialAdd = false,
  revealTarget,
  escapeHandlerRef,
  resetRootHandlerRef,
  scrollPositions,
  registerLeaveStatus,
  requestLeave,
  onCloseDialog,
}: {
  activeAcpProfileId?: string | undefined
  initialAdd?: boolean | undefined
  revealTarget: AcpRevealTarget | null
  escapeHandlerRef: MutableRefObject<(() => boolean) | null>
  resetRootHandlerRef: MutableRefObject<(() => void) | null>
  scrollPositions: ScrollPositions
  registerLeaveStatus: (status: LeaveStatus) => (() => void) | undefined
  requestLeave: (status: LeaveStatus, proceed: () => void, stay?: () => void) => void
  onCloseDialog: () => void
}) {
  const queryClient = useQueryClient()
  const acpQuery = useGetAcpAgents()
  const state = acpQuery.data
  const profiles = state?.profiles ?? emptyProfiles

  const [route, setRoute] = useState<AcpRoute>(() =>
    initialAdd ? { view: 'add' } : { view: 'list' },
  )
  const [formDirty, setFormDirty] = useState(false)
  const [notice, setNotice] = useState<AcpNotice | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const revealed = useRef<AcpRevealTarget | null>(null)
  const listScroll = useScrollMemory<HTMLDivElement>(scrollPositions, 'settings-acp-list')

  const selected =
    route.view === 'edit' ? profiles.find(({ id }) => id === route.profileId) : undefined
  const deletingTarget = deletingId ? profiles.find(({ id }) => id === deletingId) : undefined
  const selectedBusy = Boolean(selected && activeAcpProfileId === selected.id)

  const openList = useCallback(() => {
    setFormDirty(false)
    setRoute({ view: 'list' })
  }, [])

  const openAdd = useCallback((preset?: AcpPresetKind) => {
    setFormDirty(false)
    setNotice(null)
    setRoute(preset ? { view: 'add', preset } : { view: 'add' })
  }, [])

  const openEdit = useCallback((profileId: string) => {
    setFormDirty(false)
    setNotice(null)
    setRoute({ view: 'edit', profileId })
  }, [])

  async function publishState(saved: AcpAgentsState): Promise<void> {
    const queryKey = getGetAcpAgentsQueryKey()
    await queryClient.cancelQueries({ queryKey })
    queryClient.setQueryData(queryKey, saved)
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() }),
      queryClient.invalidateQueries({
        predicate: (query) => query.meta?.domain === 'conversation',
      }),
    ])
  }

  async function patchProfile(profile: AcpAgentView): Promise<void> {
    const queryKey = getGetAcpAgentsQueryKey()
    await queryClient.cancelQueries({ queryKey })
    queryClient.setQueryData<AcpAgentsState | undefined>(queryKey, (current) =>
      current
        ? {
            ...current,
            profiles: current.profiles.map((item) => (item.id === profile.id ? profile : item)),
          }
        : current,
    )
  }

  const action = useMutation({
    mutationFn: async ({
      kind,
      run,
    }: {
      kind: 'test' | 'toggle' | 'delete'
      profileId: string
      run: () => Promise<AcpNotice>
    }) => {
      if (kind === 'test') setNotice({ text: '正在测试连接…', kind: 'pending' })
      else if (kind === 'toggle') setNotice({ text: '正在保存…', kind: 'pending' })
      setNotice(await run())
    },
    onError: async (error) => {
      const refreshed = await queryClient
        .invalidateQueries({ queryKey: getGetAcpAgentsQueryKey() }, { throwOnError: true })
        .then(
          () => true,
          () => false,
        )
      setNotice({
        text: error.message + (refreshed ? '' : ' 状态刷新失败，请重新打开设置。'),
        kind: 'error',
      })
    },
  })

  const saveMutation = useMutation({
    gcTime: 0,
    mutationFn: async (body: SaveAcpAgentRequest) => {
      const editingId = route.view === 'edit' && selected ? selected.id : undefined
      const saved = editingId ? await updateAcpAgent(editingId, body) : await createAcpAgent(body)
      await publishState(saved)
      setFormDirty(false)
      setRoute({ view: 'list' })
      setNotice({ text: `已保存「${body.name}」`, kind: 'success' })
    },
  })

  const operation = action.isPending ? action.variables.kind : null
  const testingProfileId = operation === 'test' ? action.variables?.profileId : undefined
  const busy = saveMutation.isPending || action.isPending
  const leaveStatus: LeaveStatus = saveMutation.isPending ? 'busy' : formDirty ? 'dirty' : 'clean'

  useLayoutEffect(() => registerLeaveStatus(leaveStatus), [leaveStatus, registerLeaveStatus])

  useLayoutEffect(() => {
    escapeHandlerRef.current = () => {
      if (route.view === 'list') return false
      requestLeave(leaveStatus, openList)
      return true
    }
    resetRootHandlerRef.current = () => {
      if (route.view !== 'list') requestLeave(leaveStatus, openList)
    }
    return () => {
      escapeHandlerRef.current = null
      resetRootHandlerRef.current = null
    }
  })

  useEffect(() => {
    if (!revealTarget || revealed.current === revealTarget) return
    if (revealTarget.view === 'edit' && acpQuery.isPending) return

    const frame = requestAnimationFrame(() => {
      revealed.current = revealTarget
      if (revealTarget.view === 'list') {
        requestLeave(leaveStatus, () => {
          openList()
          requestAnimationFrame(() => revealElement(revealTarget.id, 'setting-acp-directory'))
        })
      } else if (revealTarget.view === 'add') {
        requestLeave(leaveStatus, () => openAdd())
      } else if (revealTarget.view === 'edit' && revealTarget.profileId) {
        const targetId = revealTarget.profileId
        requestLeave(leaveStatus, () => openEdit(targetId))
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [revealTarget, acpQuery.isPending, leaveStatus, requestLeave, openList, openAdd, openEdit])

  const formKey =
    route.view === 'add' ? `new:${route.preset ?? 'agy'}` : selected ? `edit:${selected.id}` : ''

  return (
    <>
      {route.view === 'list' ? (
        <>
          <PaneHeader title="ACP" onClose={onCloseDialog} />
          <PaneBody stack className="pt-1.5" {...listScroll}>
            <AcpAgentList
              profiles={profiles}
              hasState={Boolean(state)}
              loadError={Boolean(acpQuery.error)}
              activeProfileId={activeAcpProfileId}
              testingProfileId={testingProfileId}
              busy={busy}
              onAdd={openAdd}
              onEdit={openEdit}
              onTest={(profile) =>
                action.mutate({
                  kind: 'test',
                  profileId: profile.id,
                  run: async () => {
                    const updated = await testAcpAgent(profile.id)
                    await patchProfile(updated)
                    if (updated.status === 'error') {
                      return {
                        text: `「${updated.name}」连接失败：${updated.lastError ?? '请检查命令与本地环境'}`,
                        kind: 'error',
                      }
                    }
                    return { text: `「${updated.name}」测试通过`, kind: 'success' }
                  },
                })
              }
              onToggleEnabled={(profile, nextEnabled) =>
                action.mutate({
                  kind: 'toggle',
                  profileId: profile.id,
                  run: async () => {
                    const saved = await updateAcpAgent(
                      profile.id,
                      patchAcpAgentEnabled(profile, nextEnabled),
                    )
                    await publishState(saved)
                    return {
                      text: nextEnabled ? `已启用「${profile.name}」` : `已停用「${profile.name}」`,
                      kind: 'success',
                    }
                  },
                })
              }
            />
            {activeAcpProfileId ? (
              <InlineBanner kind="info" flush>
                回复仍在后台生成。请先停止生成，再修改、测试、停用或删除正在使用的代理。
              </InlineBanner>
            ) : null}
          </PaneBody>
          <PaneFooter className="justify-between">
            {notice ? (
              <InlineStatus
                kind={notice.kind}
                className="thin-scroll max-h-20 min-w-0 overflow-y-auto"
              >
                {notice.text}
              </InlineStatus>
            ) : state && profiles.length > 0 ? (
              <span className="text-xs text-muted-foreground tabular-nums">
                {profiles.filter((profile) => profile.enabled).length} 个已启用
              </span>
            ) : null}
          </PaneFooter>
        </>
      ) : (
        <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="ACP 代理配置">
          <PaneHeader
            backAriaLabel="返回 ACP 代理列表"
            onBack={() => requestLeave(leaveStatus, openList)}
            title={route.view === 'add' ? '添加 ACP 代理' : (selected?.name ?? '编辑 ACP 代理')}
            onClose={onCloseDialog}
          />

          {route.view === 'add' || selected ? (
            <AcpAgentForm
              key={formKey}
              existing={route.view === 'add' ? null : (selected ?? null)}
              initialPreset={route.view === 'add' ? route.preset : undefined}
              busy={busy || selectedBusy}
              saving={saveMutation.isPending}
              selectedBusy={selectedBusy}
              scrollPositions={scrollPositions}
              scrollKey={`acp-form:${formKey}`}
              onSave={async (body) => {
                try {
                  await saveMutation.mutateAsync(body)
                } finally {
                  saveMutation.reset()
                }
              }}
              onDelete={
                route.view === 'edit' && selected && !selectedBusy
                  ? () => {
                      setNotice(null)
                      setDeletingId(selected.id)
                    }
                  : undefined
              }
              onCancel={() => requestLeave(leaveStatus, openList)}
              onDirtyChange={setFormDirty}
            />
          ) : (
            <EmptyState
              variant="pane"
              role="status"
              title={state ? '该 ACP 代理已被移除。' : '正在读取 ACP 代理配置…'}
            />
          )}
        </section>
      )}

      {deletingTarget ? (
        <AlertDialog
          open
          onOpenChange={(next, details) => {
            if (next) return
            if (busy) {
              details.cancel()
              return
            }
            setDeletingId(null)
          }}
        >
          <AlertDialogContent>
            <AlertDialogTitle>删除「{deletingTarget.name}」？</AlertDialogTitle>
            <AlertDialogDescription>
              删除该 ACP
              代理配置及已保存的环境变量，并回收其关联子进程。使用该代理的历史对话仍可查看，但无法继续发送新消息。
            </AlertDialogDescription>
            {notice?.kind === 'error' ? (
              <div className="mt-3">
                <InlineStatus kind="error">{notice.text}</InlineStatus>
              </div>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={busy}
                onClick={() =>
                  action.mutate({
                    kind: 'delete',
                    profileId: deletingTarget.id,
                    run: async () => {
                      const saved = await deleteAcpAgent(deletingTarget.id)
                      await publishState(saved)
                      setDeletingId(null)
                      setFormDirty(false)
                      setRoute({ view: 'list' })
                      return { text: `已删除「${deletingTarget.name}」`, kind: 'success' }
                    },
                  })
                }
              >
                <BusyLabel busy={operation === 'delete'} idle="确认删除" pending="正在删除…" />
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </>
  )
}
