import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import type { ModelRef, ServiceMeta } from '@/api/generated/schemas'
import { Button } from '@/components/ui/button'
import { ModelProviders } from '@/features/models/ModelProviders'
import { AppearanceSettings } from './AppearanceSettings'
import type { SettingsSection } from './routes'
import type { AppearanceControls } from './use-appearance'

export function SettingsPage({
  section,
  sidebarToggle,
  appearance,
  engine,
  error,
  onRetry,
  activeRun,
  activeInstanceId,
  repairTarget,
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
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [section])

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
      <div className="settings-scroll">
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
              key={JSON.stringify(repairTarget ?? null)}
              section={section}
              activeInstanceId={activeInstanceId}
              repairTarget={repairTarget}
            />
          ) : (
            <section className="settings-section space-y-4" aria-label="模型设置">
              <h2 className="section-title">{section === 'models' ? '模型' : '账户'}</h2>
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
