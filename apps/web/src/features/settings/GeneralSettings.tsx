import { RotateCcw } from 'lucide-react'
import {
  Button,
  InlineStatus,
  PaneFooter,
  SegmentedControl,
  SettingRow,
  SettingRows,
  Switch,
  type SegmentedControlOption,
} from '@/components'
import type { AppearanceControls, ThemePalette } from './use-appearance'
import type { DesktopSettingsControls } from './use-desktop-settings'

const modeOptions: readonly SegmentedControlOption<AppearanceControls['mode']>[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
]

const paletteOptions: readonly SegmentedControlOption<ThemePalette>[] = [
  { value: 'default', label: '默认' },
  { value: 'brand', label: '矿石海松青' },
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
    <section className="grid gap-5" aria-labelledby="general-title">
      <h2 id="general-title" className="sr-only">
        通用
      </h2>

      <div className="grid gap-2">
        {showLaunchAtLogin ? (
          <h3 className="text-xs leading-4 font-medium text-quiet">外观</h3>
        ) : null}
        <SettingRows>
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
          <SettingRow
            id="setting-palette"
            tabIndex={-1}
            role="group"
            aria-label="主题风格"
            label="主题风格"
            hint="默认采用极简中性色板，可切换为矿石海松青"
            control={
              <SegmentedControl
                value={controls.palette}
                options={paletteOptions}
                disabled={controls.pending}
                onChange={(next) => void controls.changePalette(next)}
              />
            }
          />
        </SettingRows>
        <PaneFooter id="setting-reset" tabIndex={-1} className="mt-0.5">
          {controls.themeError ? (
            <InlineStatus kind="error">{controls.themeError}</InlineStatus>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            disabled={
              controls.pending || (controls.mode === 'system' && controls.palette === 'default')
            }
            onClick={() => void controls.resetAppearance()}
          >
            <RotateCcw aria-hidden="true" />
            恢复默认
          </Button>
        </PaneFooter>
      </div>

      {showLaunchAtLogin && desktop.state ? (
        <div className="grid gap-2">
          <h3 className="text-xs leading-4 font-medium text-quiet">系统启动</h3>
          <SettingRows>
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
          </SettingRows>
          {desktop.error ? <InlineStatus kind="error">{desktop.error}</InlineStatus> : null}
        </div>
      ) : null}
    </section>
  )
}
