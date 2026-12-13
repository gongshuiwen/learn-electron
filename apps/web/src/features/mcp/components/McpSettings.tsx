import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  createMcpServer,
  deleteMcpServer,
  reconnectMcpServer,
  testMcpServer,
  updateMcpServer,
  useGetMcpServers,
  type McpServerView,
  type SaveMcpServerRequest,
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
import { revealElement, useScrollMemory } from '@/lib'
import type {
  McpBrowsingControls,
  McpDetailTab,
  McpLeaveControls,
  McpRevealTarget,
} from '../browsing'
import {
  patchMcpServer,
  publishMcpServers,
  refreshMcpReferences,
  refreshMcpServers,
} from '../cache'
import { countEnabledTools, patchMcpServerMeta, type McpNotice } from '../form'
import { McpServerDetail } from './McpServerDetail'
import { McpServerForm } from './McpServerForm'
import { McpServerList } from './McpServerList'

type McpAction = 'test' | 'reconnect' | 'toggle' | 'tool-toggle' | 'delete'

const emptyServers: readonly McpServerView[] = []

export function McpSettings({
  activeMcpServerIds,
  revealTarget,
  escapeHandlerRef,
  resetRootHandlerRef,
  onCloseDialog,
  mcpBrowsing,
  setMcpBrowsing,
  scrollPositions,
  registerLeaveStatus,
  requestLeave,
}: {
  activeMcpServerIds: readonly string[] | undefined
  revealTarget: McpRevealTarget | null
  escapeHandlerRef: MutableRefObject<(() => boolean) | null>
  resetRootHandlerRef: MutableRefObject<(() => void) | null>
  onCloseDialog: () => void
} & McpBrowsingControls &
  McpLeaveControls) {
  const queryClient = useQueryClient()
  const mcpQuery = useGetMcpServers()
  const state = mcpQuery.data
  const servers = state?.servers ?? emptyServers
  const stdioEnabled = state?.stdioEnabled ?? true
  const route = mcpBrowsing.route

  const [formRevision, setFormRevision] = useState(0)
  const [formDirty, setFormDirty] = useState(false)
  const [listNotice, setListNotice] = useState<McpNotice | null>(null)
  const [detailNotice, setDetailNotice] = useState<McpNotice | null>(null)
  const [formNotice, setFormNotice] = useState<McpNotice | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const revealed = useRef<McpRevealTarget | null>(null)
  const listScroll = useScrollMemory<HTMLDivElement>(scrollPositions, 'settings-mcp-list')

  const busyServerIds = useMemo(() => new Set(activeMcpServerIds ?? []), [activeMcpServerIds])
  const selectedId = route.view === 'detail' ? route.serverId : undefined
  const selected = selectedId ? servers.find(({ id }) => id === selectedId) : undefined
  const activeTab: McpDetailTab = route.view === 'detail' ? (route.tab ?? 'tools') : 'tools'
  const deletingTarget = deletingId ? servers.find(({ id }) => id === deletingId) : undefined
  const selectedBusy = Boolean(selected && busyServerIds.has(selected.id))

  const openList = useCallback(() => {
    setFormDirty(false)
    setDetailNotice(null)
    setFormNotice(null)
    setMcpBrowsing((view) => ({ ...view, route: { view: 'list' } }))
  }, [setMcpBrowsing])

  const openDetail = useCallback(
    (serverId: string, tab: McpDetailTab = 'tools') => {
      setFormDirty(false)
      setDetailNotice(null)
      setFormNotice(null)
      setMcpBrowsing((view) => ({ ...view, route: { view: 'detail', serverId, tab } }))
    },
    [setMcpBrowsing],
  )

  const openAdd = useCallback(() => {
    setFormDirty(false)
    setFormNotice(null)
    setMcpBrowsing((view) => ({ ...view, route: { view: 'add' } }))
  }, [setMcpBrowsing])

  const action = useMutation({
    mutationFn: async ({
      kind,
      target,
      run,
    }: {
      kind: McpAction
      target: 'list' | 'detail' | 'form'
      run: () => Promise<McpNotice | void>
    }) => {
      const setTarget =
        target === 'list' ? setListNotice : target === 'form' ? setFormNotice : setDetailNotice
      if (kind === 'test') setTarget({ text: '正在测试连接并拉取工具目录…', kind: 'pending' })
      else if (kind === 'reconnect') setTarget({ text: '正在重连服务器…', kind: 'pending' })
      else if (kind === 'toggle' || kind === 'tool-toggle') {
        setTarget({ text: '正在保存…', kind: 'pending' })
      }
      const feedback = await run()
      if (feedback) setTarget(feedback)
    },
    onError: async (error, { target }) => {
      const setTarget =
        target === 'list' ? setListNotice : target === 'form' ? setFormNotice : setDetailNotice
      const refreshed = await refreshMcpServers(queryClient).then(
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
    mutationFn: async (body: SaveMcpServerRequest) => {
      const editingId = route.view === 'detail' && selected ? selected.id : undefined
      const saved = editingId ? await updateMcpServer(editingId, body) : await createMcpServer(body)
      const entry = editingId
        ? saved.servers.find(({ id }) => id === editingId)
        : saved.servers.find((item) => !servers.some(({ id }) => id === item.id))
      await publishMcpServers(queryClient, saved)
      setFormDirty(false)
      setFormRevision((value) => value + 1)
      if (entry) {
        const nextTab: McpDetailTab = editingId ? 'config' : 'tools'
        setMcpBrowsing((view) => ({
          ...view,
          route: { view: 'detail', serverId: entry.id, tab: nextTab },
        }))
        ;(editingId ? setFormNotice : setDetailNotice)({ text: '已保存', kind: 'success' })
      } else {
        setMcpBrowsing((view) => ({ ...view, route: { view: 'list' } }))
        setListNotice({ text: '已保存', kind: 'success' })
      }
    },
  })

  const operation = action.isPending ? action.variables.kind : null
  const busy = saveMutation.isPending || action.isPending
  const leaveStatus = saveMutation.isPending ? 'busy' : formDirty ? 'dirty' : 'clean'

  useLayoutEffect(() => registerLeaveStatus(leaveStatus), [leaveStatus, registerLeaveStatus])

  useLayoutEffect(() => {
    escapeHandlerRef.current = () => {
      if (route.view === 'add' || route.view === 'detail') {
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

  useEffect(() => {
    if (!revealTarget || revealed.current === revealTarget) return
    if (revealTarget.view === 'detail' && mcpQuery.isPending) return

    const frame = requestAnimationFrame(() => {
      revealed.current = revealTarget
      if (revealTarget.view === 'list') {
        requestLeave(leaveStatus, () => {
          openList()
          requestAnimationFrame(() => revealElement(revealTarget.id, 'setting-mcp-directory'))
        })
        return
      }
      if (revealTarget.view === 'add') {
        requestLeave(leaveStatus, () => openAdd())
        return
      }
      if (revealTarget.view === 'detail' && revealTarget.serverId) {
        const targetId = revealTarget.serverId
        const targetTool = revealTarget.toolName
        requestLeave(leaveStatus, () => {
          openDetail(targetId, 'tools')
          if (targetTool) {
            setMcpBrowsing((view) => ({
              ...view,
              route: { view: 'detail', serverId: targetId, tab: 'tools' },
              toolSearches: new Map(view.toolSearches).set(targetId, targetTool),
            }))
          }
          requestAnimationFrame(() => revealElement('setting-mcp-tools'))
        })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [
    revealTarget,
    mcpQuery.isPending,
    leaveStatus,
    requestLeave,
    openList,
    openAdd,
    openDetail,
    setMcpBrowsing,
  ])

  function execute(
    kind: McpAction,
    target: 'list' | 'detail' | 'form',
    run: () => Promise<McpNotice | void>,
  ) {
    action.mutate({ kind, target, run })
  }

  async function save(body: SaveMcpServerRequest): Promise<void> {
    try {
      await saveMutation.mutateAsync(body)
    } finally {
      saveMutation.reset()
    }
  }

  function toggleServerEnabled(
    server: McpServerView,
    nextEnabled: boolean,
    target: 'list' | 'detail' | 'form',
  ) {
    execute('toggle', target, async () => {
      const saved = await updateMcpServer(
        server.id,
        patchMcpServerMeta(server, { enabled: nextEnabled }),
      )
      await publishMcpServers(queryClient, saved)
      return {
        text: nextEnabled ? `已启用「${server.name}」` : `已停用「${server.name}」`,
        kind: 'success',
      }
    })
  }

  const formKey = route.view === 'add' ? 'new' : selected ? `edit:${selected.id}` : ''
  const enabledServers = servers.filter((server) => server.enabled)
  const enabledTools = enabledServers.reduce((sum, server) => sum + countEnabledTools(server), 0)
  const footerSummary =
    state && servers.length > 0
      ? `${enabledServers.length} 个已启用 · ${enabledTools} 个工具`
      : null

  return (
    <>
      {route.view === 'list' ? (
        <>
          <PaneHeader title="MCP" onClose={onCloseDialog} />

          <PaneBody stack className="pt-1.5" {...listScroll}>
            {state && !stdioEnabled ? (
              <InlineBanner kind="warn" flush>
                当前服务已禁用本地 Stdio MCP，仅支持配置与连接 Streamable HTTP 服务器。
              </InlineBanner>
            ) : null}

            <McpServerList
              servers={servers}
              hasState={Boolean(state)}
              loadError={Boolean(mcpQuery.error)}
              stdioEnabled={stdioEnabled}
              busyServerIds={busyServerIds}
              busy={busy}
              onAdd={openAdd}
              onSelect={openDetail}
              onToggleEnabled={(server, nextEnabled) =>
                toggleServerEnabled(server, nextEnabled, 'list')
              }
            />
          </PaneBody>

          <PaneFooter className="justify-between">
            {listNotice ? (
              <InlineStatus kind={listNotice.kind}>{listNotice.text}</InlineStatus>
            ) : footerSummary ? (
              <span className="text-xs text-muted-foreground tabular-nums">{footerSummary}</span>
            ) : null}
          </PaneFooter>
        </>
      ) : route.view === 'detail' ? (
        selected ? (
          <McpServerDetail
            server={selected}
            stdioEnabled={stdioEnabled}
            selectedBusy={selectedBusy}
            busy={busy}
            operation={operation}
            search={mcpBrowsing.toolSearches.get(selected.id) ?? ''}
            notice={deletingId ? null : detailNotice}
            scrollPositions={scrollPositions}
            activeTab={activeTab}
            configDirty={formDirty}
            onTabChange={(nextTab) => {
              if (nextTab === activeTab) return
              if (nextTab === 'config') {
                setFormNotice(null)
                setMcpBrowsing((view) => ({
                  ...view,
                  route: { view: 'detail', serverId: selected.id, tab: 'config' },
                }))
                return
              }
              requestLeave(leaveStatus, () => {
                setFormDirty(false)
                setFormNotice(null)
                setMcpBrowsing((view) => ({
                  ...view,
                  route: { view: 'detail', serverId: selected.id, tab: 'tools' },
                }))
              })
            }}
            onBack={() => requestLeave(leaveStatus, () => openList())}
            onCloseDialog={onCloseDialog}
            onSearchChange={(value) =>
              setMcpBrowsing((view) => ({
                ...view,
                toolSearches: new Map(view.toolSearches).set(selected.id, value),
              }))
            }
            onTest={() =>
              execute('test', activeTab === 'config' ? 'form' : 'detail', async () => {
                const updated = await testMcpServer(selected.id)
                await patchMcpServer(queryClient, updated)
                return {
                  text: `连接正常，已获取 ${updated.tools.length} 个工具`,
                  kind: 'success',
                }
              })
            }
            onReconnect={() =>
              execute('reconnect', 'detail', async () => {
                const updated = await reconnectMcpServer(selected.id)
                await patchMcpServer(queryClient, updated)
                return {
                  text: `重连成功，已刷新 ${updated.tools.length} 个工具`,
                  kind: 'success',
                }
              })
            }
            onToggleEnabled={(nextEnabled) =>
              toggleServerEnabled(selected, nextEnabled, activeTab === 'config' ? 'form' : 'detail')
            }
            onToggleTool={(toolName, nextEnabled) =>
              execute('tool-toggle', 'detail', async () => {
                const disabled = new Set(selected.disabledTools)
                if (nextEnabled) disabled.delete(toolName)
                else disabled.add(toolName)
                const saved = await updateMcpServer(
                  selected.id,
                  patchMcpServerMeta(selected, { disabledTools: [...disabled] }),
                )
                await publishMcpServers(queryClient, saved)
                return {
                  text: nextEnabled ? `已启用工具 ${toolName}` : `已禁用工具 ${toolName}`,
                  kind: 'success',
                }
              })
            }
            configPanel={
              <McpServerForm
                key={`${formKey}:${formRevision}`}
                existing={selected}
                stdioEnabled={stdioEnabled}
                busy={busy || selectedBusy}
                saving={saveMutation.isPending}
                statusNotice={deletingId ? null : formNotice}
                scrollPositions={scrollPositions}
                scrollKey={`mcp-form:${formKey}`}
                onSave={save}
                onDelete={
                  !selectedBusy
                    ? () => {
                        setDetailNotice(null)
                        setFormNotice(null)
                        setDeletingId(selected.id)
                      }
                    : undefined
                }
                onDirtyChange={setFormDirty}
              />
            }
          />
        ) : (
          <>
            <PaneHeader
              backAriaLabel="返回 MCP 服务器列表"
              onBack={openList}
              onClose={onCloseDialog}
            />
            <EmptyState
              variant="pane"
              role="status"
              title={state ? '该 MCP 服务器已被移除。' : '正在读取 MCP 服务器…'}
            />
          </>
        )
      ) : (
        /* route.view === 'add' */
        <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="MCP 服务器配置">
          <PaneHeader
            backAriaLabel="返回 MCP 服务器列表"
            onBack={() => requestLeave(leaveStatus, () => openList())}
            title="添加服务器"
            onClose={onCloseDialog}
          />

          <McpServerForm
            key={formKey}
            existing={null}
            stdioEnabled={stdioEnabled}
            busy={busy}
            saving={saveMutation.isPending}
            scrollPositions={scrollPositions}
            scrollKey={`mcp-form:${formKey}`}
            onSave={save}
            onCancel={() => requestLeave(leaveStatus, () => openList())}
            onDirtyChange={setFormDirty}
          />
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
              删除该 MCP 服务器配置及本地凭据，断开连接，并自动移除项目默认配置与会话中的勾选引用。
            </AlertDialogDescription>
            {detailNotice?.kind === 'error' ? (
              <div className="mt-3">
                <InlineStatus kind="error">{detailNotice.text}</InlineStatus>
              </div>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={busy}
                onClick={() =>
                  execute('delete', 'detail', async () => {
                    const saved = await deleteMcpServer(deletingTarget.id)
                    await publishMcpServers(queryClient, saved)
                    await refreshMcpReferences(queryClient)
                    setDeletingId(null)
                    setFormDirty(false)
                    setMcpBrowsing((view) => ({ ...view, route: { view: 'list' } }))
                    setListNotice({ text: `已删除「${deletingTarget.name}」`, kind: 'success' })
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
