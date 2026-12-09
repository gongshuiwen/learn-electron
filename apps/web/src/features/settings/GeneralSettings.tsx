import { RotateCcw } from 'lucide-react'
import {
  Button,
  InlineStatus,
  SegmentedControl,
  SettingRow,
  Switch,
  type SegmentedControlOption,
} from '@/components'
import type { AppearanceControls } from './use-appearance'
import type { DesktopSettingsControls } from './use-desktop-settings'

const modeOptions: readonly SegmentedControlOption<AppearanceControls['mode']>[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
]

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
        <div className="ui-setting-rows">
          <SettingRow
            id="setting-mode"
            tabIndex={-1}
            role="group"
            aria-label="显示模式"
            label="显示模式"
            hint="切换后实时作用于背景对话窗口"
            control={
              <SegmentedControl
                value={controls.mode}
                options={modeOptions}
                disabled={controls.pending}
                onChange={(next) => void controls.changeMode(next)}
              />
            }
          />
        </div>
        <div id="setting-reset" tabIndex={-1} className="ui-pane-footer general-footer">
          {controls.themeError ? (
            <InlineStatus kind="error">{controls.themeError}</InlineStatus>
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
          <div className="ui-setting-rows">
            <SettingRow
              id="setting-launch-at-login"
              tabIndex={-1}
              label="开机启动"
              hint="登录系统后自动启动 Ashore"
              control={
                <Switch
                  checked={desktop.state.launchAtLogin.enabled}
                  aria-label="开机启动"
                  disabled={desktop.busyAction === 'toggle-launch-at-login'}
                  onCheckedChange={() => void desktop.runAction('toggle-launch-at-login')}
                />
              }
            />
          </div>
          {desktop.error ? <InlineStatus kind="error">{desktop.error}</InlineStatus> : null}
        </div>
      ) : null}
    </section>
  )
}
