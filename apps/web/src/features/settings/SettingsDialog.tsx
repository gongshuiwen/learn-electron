import { useEffect, useLayoutEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useGetProviders, type ModelRef, type ServiceMeta } from '@/api'
import { Button } from '@/components'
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
  error,
  onRetry,
  activeRun,
  activeInstanceId,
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
  error: string | null
  onRetry: () => void
  activeRun: boolean
  activeInstanceId: string | undefined
  repairTarget: ModelRef | undefined
  searchTarget: SettingSearchTarget | null
  searchOpen: boolean
  onOpenSearch: () => void
  onRequestClose: () => void
} & ProviderBrowsingControls &
  SettingsLeaveControls) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const escapeHandlerRef = useRef<(() => boolean) | null>(null)
  const { scrollPositions, setBrowsing, requestLeave } = controls
  const { refresh: refreshDesktop } = desktop
  const providers = useGetProviders({ query: { enabled: engine === 'pi' } })
  const modelsAttention = Boolean(
    engine === 'pi' && providers.data?.instances.some((entry) => !isProviderReady(entry)),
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
      if (section !== 'models') revealElement(searchTarget.id)
    } else if (section !== 'models') {
      headingRef.current?.focus({ preventScroll: true })
    }
  }, [section, searchTarget])

  const modelsRootHandlerRef = useRef<(() => void) | null>(null)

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

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog"
      aria-labelledby="settings-dialog-title"
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        if (section === 'models' && escapeHandlerRef.current?.()) return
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
          searchOpen={searchOpen}
          onOpenSearch={onOpenSearch}
          onSelectModelsRoot={handleSelectModelsRoot}
          onClose={onRequestClose}
        />

        <div className="settings-main" data-section={section}>
          {section === 'models' && engine === 'pi' ? (
            <ModelsSettings
              activeRun={activeRun}
              activeInstanceId={activeInstanceId}
              repairTarget={repairTarget}
              revealTarget={searchTarget?.section === 'models' ? searchTarget : null}
              escapeHandlerRef={escapeHandlerRef}
              resetRootHandlerRef={modelsRootHandlerRef}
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
                  <section className="settings-section space-y-4" aria-label="模型设置">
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
                      <p role="status" className="text-sm text-muted-foreground">
                        {engine === 'mock'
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
