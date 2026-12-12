import { useEffect, useMemo, useRef, useState } from 'react'
import { useGetMcpServers, useGetProviders, type ModelRef, type ServiceMeta } from '@/api'
import {
  Button,
  InlineStatus,
  PaneBody,
  PaneFooter,
  PaneHeader,
  SplitDialog,
  SplitDialogBody,
  SplitDialogContent,
  SplitDialogMain,
} from '@/components'
import { McpSettings, type McpBrowsingControls } from '@/features/mcp'
import { isProviderReady, ModelsSettings, type ProviderBrowsingControls } from '@/features/models'
import { revealElement, shortcutLabel, useScrollMemory, type ThemeMode } from '@/lib'
import { AboutSettings } from './AboutSettings'
import { GeneralSettings, GeneralSettingsFooter } from './GeneralSettings'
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
  const dialogRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const escapeHandlerRef = useRef<(() => boolean) | null>(null)
  const [themeTab, setThemeTab] = useState<{
    mode: ThemeMode | null
    forActive: ThemeMode
    forSearch: SettingSearchTarget | null
  } | null>(null)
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
  const searchThemeMode: ThemeMode | null =
    searchTarget?.section === 'general' && searchTarget.id === 'setting-light-theme'
      ? 'light'
      : searchTarget?.section === 'general' && searchTarget.id === 'setting-dark-theme'
        ? 'dark'
        : null
  const editingThemeMode: ThemeMode =
    themeTab && themeTab.forSearch === searchTarget
      ? themeTab.mode !== null && themeTab.forActive === appearance.activeMode
        ? themeTab.mode
        : appearance.activeMode
      : (searchThemeMode ?? appearance.activeMode)
  const followActiveThemeMode = () =>
    setThemeTab({ mode: null, forActive: appearance.activeMode, forSearch: searchTarget })

  useEffect(() => {
    refreshDesktop()
  }, [refreshDesktop])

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
    <SplitDialog
      open
      onOpenChange={(nextOpen, details) => {
        if (nextOpen) return
        if (
          details.reason === 'escape-key' &&
          (section === 'models' || section === 'mcp') &&
          escapeHandlerRef.current?.()
        ) {
          details.cancel()
          return
        }
        details.cancel()
        onRequestClose()
      }}
    >
      <SplitDialogContent
        ref={dialogRef}
        initialFocus={dialogRef}
        data-settings-dialog=""
        className="[&_[data-settings-highlight]]:scroll-my-2 [&_[data-settings-highlight]]:rounded-md [&_[data-settings-highlight]]:bg-primary-soft [&_[data-settings-highlight]]:inset-ring [&_[data-settings-highlight]]:inset-ring-primary-text [&_[data-slot=pane-close]]:max-[680px]:hidden"
        aria-labelledby="settings-dialog-title"
      >
        <SplitDialogBody>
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

          <SplitDialogMain data-section={section}>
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
                <PaneHeader
                  title={settingsLabels[section]}
                  headingRef={headingRef}
                  headingTabIndex={-1}
                  onClose={onRequestClose}
                />
                <PaneBody scrollFade={section === 'general'} {...scroll}>
                  {section === 'general' ? (
                    <GeneralSettings
                      controls={appearance}
                      desktop={desktop}
                      editingMode={editingThemeMode}
                      onEditingModeChange={(mode) =>
                        setThemeTab({
                          mode,
                          forActive: appearance.activeMode,
                          forSearch: searchTarget,
                        })
                      }
                      onFollowActiveMode={followActiveThemeMode}
                    />
                  ) : section === 'shortcuts' ? (
                    <ShortcutsSettings desktop={desktop} />
                  ) : section === 'about' ? (
                    <AboutSettings desktop={desktop} />
                  ) : (
                    <section
                      className="min-w-0 space-y-4 wrap-anywhere"
                      aria-label={section === 'mcp' ? 'MCP 设置' : '模型设置'}
                    >
                      {error && !engine ? (
                        <>
                          <InlineStatus kind="error">{error}</InlineStatus>
                          <Button variant="outline" onClick={onRetry}>
                            重试
                          </Button>
                        </>
                      ) : (
                        <p role="status" className="text-sm text-muted-foreground">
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
                </PaneBody>
                {section === 'general' ? (
                  <GeneralSettingsFooter controls={appearance} onReset={followActiveThemeMode} />
                ) : section === 'shortcuts' ? (
                  <PaneFooter className="justify-between text-xs text-muted-foreground">
                    <span>{`按 ${shortcutLabel('K')} 可随时搜索任意设置`}</span>
                  </PaneFooter>
                ) : section === 'about' ? (
                  <PaneFooter className="justify-between text-xs text-muted-foreground">
                    <span>Ashore · MIT License</span>
                  </PaneFooter>
                ) : (
                  <PaneFooter />
                )}
              </>
            )}
          </SplitDialogMain>
        </SplitDialogBody>
      </SplitDialogContent>
    </SplitDialog>
  )
}
