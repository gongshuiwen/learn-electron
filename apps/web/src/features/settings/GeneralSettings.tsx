import { RotateCcw } from 'lucide-react'
import { Button } from '@/components'
import type { AppearanceControls } from './use-appearance'
import type { DesktopSettingsControls } from './use-desktop-settings'

const modes = [
  ['system', '跟随系统'],
  ['light', '浅色'],
  ['dark', '深色'],
] as const

export function GeneralSettings({
  controls,
  desktop,
}: {
  controls: AppearanceControls
  desktop: DesktopSettingsControls
}) {
  const showLaunchAtLogin = Boolean(desktop.available && desktop.state?.launchAtLogin.available)

  return (
    <section className="general-settings" aria-labelledby="general-title">
      <h2 id="general-title" className="sr-only">
        通用
      </h2>

      <div className="settings-group">
        {showLaunchAtLogin ? <h3 className="settings-group-heading">外观</h3> : null}
        <div className="settings-rows">
          <div
            id="setting-mode"
            tabIndex={-1}
            className="settings-row"
            role="group"
            aria-label="显示模式"
          >
            <div className="settings-row-info">
              <span className="settings-row-label">显示模式</span>
              <small className="settings-row-hint">切换后实时作用于背景对话窗口</small>
            </div>
            <div className="segmented-control">
              {modes.map(([id, caption]) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={controls.mode === id}
                  disabled={controls.pending}
                  onClick={() => void controls.changeMode(id)}
                >
                  {caption}
                  <span className="weight-reserve" aria-hidden="true" data-label={caption} />
                </button>
              ))}
            </div>
          </div>
        </div>
        <div id="setting-reset" tabIndex={-1} className="settings-footer general-footer">
          {controls.themeError ? (
            <p className="inline-status" data-kind="error" role="alert">
              {controls.themeError}
            </p>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            disabled={controls.pending || controls.mode === 'system'}
            onClick={() => void controls.changeMode('system')}
          >
            <RotateCcw aria-hidden="true" />
            恢复默认
          </Button>
        </div>
      </div>

      {showLaunchAtLogin && desktop.state ? (
        <div className="settings-group">
          <h3 className="settings-group-heading">系统启动</h3>
          <div className="settings-rows">
            <div id="setting-launch-at-login" tabIndex={-1} className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-label">开机启动</span>
                <small className="settings-row-hint">登录系统后自动启动 Ashore</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={desktop.state.launchAtLogin.enabled}
                aria-label="开机启动"
                className="settings-switch"
                disabled={desktop.busyAction === 'toggle-launch-at-login'}
                onClick={() => void desktop.runAction('toggle-launch-at-login')}
              >
                <span className="settings-switch-thumb" aria-hidden="true" />
              </button>
            </div>
          </div>
          {desktop.error ? (
            <p className="inline-status" data-kind="error" role="alert">
              {desktop.error}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
