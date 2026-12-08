import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { X } from 'lucide-react'
import { useGetMcpServers, useGetProviders, type ModelRef, type ServiceMeta } from '@/api'
import { Button } from '@/components'
import { McpSettings, type McpBrowsingControls } from '@/features/mcp'
import { isProviderReady, ModelsSettings, type ProviderBrowsingControls } from '@/features/models'
import { revealElement, useScrollMemory } from '@/lib'
import { AboutSettings } from './AboutSettings'
import { GeneralSettings } from './GeneralSettings'
import { SettingsNav } from './SettingsNav'
import type { SettingSearchTarget } from './SettingsSearch'
import { ShortcutsSettings } from './ShortcutsSettings'
import type { SettingsLeaveControls } from './navigation'
import { settingsLabels, type SettingsSection } from './routes'
import type { AppearanceControls } from './use-appearance'
import type { DesktopSettingsControls } from './use-desktop-settings'

export default function SettingsDialog({
  section,
  appearance,
  desktop,
  engine,
  mcpEnabled,
  error,
  onRetry,
  activeRun,
  activeInstanceId,
  activeMcpServerIds,
  repairTarget,
  searchTarget,
  searchOpen,
  onOpenSearch,
  onRequestClose,
  ...controls
}: {
  section: SettingsSection
  appearance: AppearanceControls
  desktop: DesktopSettingsControls
  engine: ServiceMeta['engine'] | undefined
  mcpEnabled: boolean
  error: string | null
  onRetry: () => void
  activeRun: boolean
  activeInstanceId: string | undefined
  activeMcpServerIds: readonly string[] | undefined
  repairTarget: ModelRef | undefined
  searchTarget: SettingSearchTarget | null
  searchOpen: boolean
  onOpenSearch: () => void
  onRequestClose: () => void
} & ProviderBrowsingControls &
  McpBrowsingControls &
  SettingsLeaveControls) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const escapeHandlerRef = useRef<(() => boolean) | null>(null)
  const { scrollPositions, setBrowsing, setMcpBrowsing, requestLeave } = controls
  const { refresh: refreshDesktop } = desktop
  const providers = useGetProviders({ query: { enabled: engine === 'pi' } })
  const mcpServers = useGetMcpServers({ query: { enabled: mcpEnabled } })
  const modelsAttention = Boolean(
    engine === 'pi' && providers.data?.instances.some((entry) => !isProviderReady(entry)),
  )
  const mcpAttention = Boolean(
    mcpEnabled &&
    mcpServers.data?.servers.some((entry) => entry.enabled && entry.status === 'failed'),
  )
  const scroll = useScrollMemory<HTMLDivElement>(scrollPositions, `settings-${section}`)

  useEffect(() => {
    refreshDesktop()
  }, [refreshDesktop])

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  useEffect(() => {
    if (searchTarget?.section === section) {
      if (section !== 'models' && section !== 'mcp') revealElement(searchTarget.id)
    } else if (section !== 'models' && section !== 'mcp') {
      headingRef.current?.focus({ preventScroll: true })
    }
  }, [section, searchTarget])

  const modelsRootHandlerRef = useRef<(() => void) | null>(null)
  const mcpRootHandlerRef = useRef<(() => void) | null>(null)
  const modelsRevealTarget = useMemo(
    () =>
      searchTarget?.section === 'models'
        ? {
            id: searchTarget.id,
            view: searchTarget.view === 'detail' ? undefined : searchTarget.view,
            instanceId: searchTarget.instanceId,
            modelId: searchTarget.modelId,
          }
        : null,
    [searchTarget],
  )
  const mcpRevealTarget = useMemo(
    () =>
      searchTarget?.section === 'mcp'
        ? {
            id: searchTarget.id,
            view:
              searchTarget.view === 'detail' ||
              searchTarget.view === 'add' ||
              searchTarget.view === 'list'
                ? searchTarget.view
                : undefined,
            serverId: searchTarget.mcpServerId,
            toolName: searchTarget.mcpToolName,
          }
        : null,
    [searchTarget],
  )

  function handleSelectModelsRoot() {
    if (modelsRootHandlerRef.current) {
      modelsRootHandlerRef.current()
      return
    }
    if (controls.browsing.route.view === 'list') return
    requestLeave('clean', () => {
      setBrowsing((view) => ({ ...view, route: { view: 'list' } }))
    })
  }

  function handleSelectMcpRoot() {
    if (mcpRootHandlerRef.current) {
      mcpRootHandlerRef.current()
      return
    }
    if (controls.mcpBrowsing.route.view === 'list') return
    requestLeave('clean', () => {
      setMcpBrowsing((view) => ({ ...view, route: { view: 'list' } }))
    })
  }

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog ui-dialog-motion"
      aria-labelledby="settings-dialog-title"
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        if ((section === 'models' || section === 'mcp') && escapeHandlerRef.current?.()) return
        onRequestClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onRequestClose()
      }}
    >
      <div className="settings-dialog-shell">
        <SettingsNav
          section={section}
          desktopMode={desktop.available}
          modelsAttention={modelsAttention}
          mcpAttention={mcpAttention}
          searchOpen={searchOpen}
          onOpenSearch={onOpenSearch}
          onSelectModelsRoot={handleSelectModelsRoot}
          onSelectMcpRoot={handleSelectMcpRoot}
          onClose={onRequestClose}
        />

        <div className="settings-main" data-section={section}>
          {section === 'models' && engine === 'pi' ? (
            <ModelsSettings
              activeRun={activeRun}
              activeInstanceId={activeInstanceId}
              repairTarget={repairTarget}
              revealTarget={modelsRevealTarget}
              escapeHandlerRef={escapeHandlerRef}
              resetRootHandlerRef={modelsRootHandlerRef}
              onCloseDialog={onRequestClose}
              {...controls}
            />
          ) : section === 'mcp' && mcpEnabled ? (
            <McpSettings
              activeRun={activeRun}
              activeMcpServerIds={activeMcpServerIds}
              revealTarget={mcpRevealTarget}
              escapeHandlerRef={escapeHandlerRef}
              resetRootHandlerRef={mcpRootHandlerRef}
              onCloseDialog={onRequestClose}
              {...controls}
            />
          ) : (
            <>
              <header className="settings-pane-header">
                <h1 ref={headingRef} tabIndex={-1} className="settings-pane-title">
                  {settingsLabels[section]}
                </h1>
                <button
                  type="button"
                  className="icon-button settings-pane-close"
                  aria-label="关闭设置"
                  title="关闭设置 (Esc)"
                  onClick={onRequestClose}
                >
                  <X aria-hidden="true" />
                </button>
              </header>
              <div className="settings-pane-body" {...scroll}>
                {section === 'general' ? (
                  <GeneralSettings controls={appearance} desktop={desktop} />
                ) : section === 'shortcuts' ? (
                  <ShortcutsSettings desktop={desktop} />
                ) : section === 'about' ? (
                  <AboutSettings desktop={desktop} />
                ) : (
                  <section
                    className="settings-section space-y-4"
                    aria-label={section === 'mcp' ? 'MCP 设置' : '模型设置'}
                  >
                    {error && !engine ? (
                      <>
                        <p role="alert" className="inline-status" data-kind="error">
                          {error}
                        </p>
                        <Button variant="outline" onClick={onRetry}>
                          重试
                        </Button>
                      </>
                    ) : (
                      <p role="status" className="text-sm text-muted">
                        {section === 'mcp'
                          ? engine === 'mock'
                            ? '当前为演示模式，不支持配置 MCP 服务器。'
                            : engine
                              ? '当前引擎暂不支持 MCP 服务器。'
                              : '正在读取服务信息…'
                          : engine === 'mock'
                            ? '当前为演示模式，使用模拟回复，无需配置模型连接。'
                            : '正在读取服务信息…'}
                      </p>
                    )}
                  </section>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}
