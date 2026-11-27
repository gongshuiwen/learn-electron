import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import type { ModelRef, ServiceMeta } from '@/api'
import { Button } from '@/components'
import { ModelProviders, type ProviderBrowsingControls } from '@/features/models'
import { revealElement, useScrollMemory } from '@/lib'
import { AppearanceSettings } from './AppearanceSettings'
import type { SettingSearchTarget } from './SettingsSearch'
import type { SettingsLeaveControls } from './navigation'
import { settingsLabels, type SettingsSection } from './routes'
import type { AppearanceControls } from './use-appearance'

export default function SettingsPage({
  section,
  sidebarToggle,
  appearance,
  engine,
  error,
  onRetry,
  activeRun,
  activeInstanceId,
  repairTarget,
  searchTarget,
  ...controls
}: {
  section: SettingsSection
  sidebarToggle: ReactNode
  appearance: AppearanceControls
  engine: ServiceMeta['engine'] | undefined
  error: string | null
  onRetry: () => void
  activeRun: boolean
  activeInstanceId: string | undefined
  repairTarget: ModelRef | undefined
  searchTarget: SettingSearchTarget | null
} & ProviderBrowsingControls &
  SettingsLeaveControls) {
  const heading = useRef<HTMLHeadingElement>(null)
  const { browsing, scrollPositions } = controls
  const scrollKey =
    section === 'models' && browsing.modelDetails
      ? `settings-models:${browsing.directories.models.instanceId ?? ''}:${browsing.modelTab}`
      : `settings-${section}`
  const scroll = useScrollMemory<HTMLDivElement>(scrollPositions, scrollKey)
  useEffect(() => {
    if (searchTarget?.section === section) {
      if (section === 'appearance') revealElement(searchTarget.id)
    } else heading.current?.focus({ preventScroll: true })
  }, [section, searchTarget])

  return (
    <main className="settings-page main-panel" aria-labelledby="settings-title">
      <header className="settings-header main-header">
        {sidebarToggle}
        <h1 id="settings-title" ref={heading} tabIndex={-1}>
          设置
        </h1>
        {section === 'appearance' ? (
          <span className="flex items-center gap-2 text-sm">
            <ChevronRight className="size-3 text-quiet" aria-hidden="true" />
            外观
          </span>
        ) : null}
        {sidebarToggle ? (
          <a href="#/" className="icon-button back-to-chat" aria-label="返回聊天" title="返回聊天">
            <ArrowLeft aria-hidden="true" />
          </a>
        ) : null}
      </header>
      <div className="settings-scroll" {...scroll}>
        <div className="settings-content" data-section={section}>
          {activeRun && engine === 'pi' && section !== 'appearance' ? (
            <p role="status" className="provider-notice">
              回复仍在后台生成。可更改新会话的默认模型；修改正在使用的实例需先停止生成。
            </p>
          ) : null}
          {section === 'appearance' ? (
            <AppearanceSettings controls={appearance} />
          ) : engine === 'pi' ? (
            <ModelProviders
              section={section}
              title={settingsLabels[section]}
              activeInstanceId={activeInstanceId}
              repairTarget={repairTarget}
              revealTarget={searchTarget?.section === section ? searchTarget : null}
              {...controls}
            />
          ) : (
            <section className="settings-section space-y-4" aria-label="模型设置">
              <h2 className="section-title">{settingsLabels[section]}</h2>
              {error && !engine ? (
                <>
                  <p role="alert">{error}</p>
                  <Button variant="outline" onClick={onRetry}>
                    重试
                  </Button>
                </>
              ) : (
                <p role="status">
                  {engine === 'mock'
                    ? '当前为演示模式，使用模拟回复，无需配置模型连接。'
                    : '正在读取服务信息…'}
                </p>
              )}
            </section>
          )}
        </div>
      </div>
    </main>
  )
}
