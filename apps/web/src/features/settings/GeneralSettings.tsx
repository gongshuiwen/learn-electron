import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, CheckCircle2, Copy, RotateCcw } from 'lucide-react'
import {
  Button,
  InlineStatus,
  PaneFooter,
  SegmentedControl,
  SettingRow,
  Switch,
  type SegmentedControlOption,
} from '@/components'
import type { ThemeContrast } from '@/lib'
import { platform } from '@/platform'
import { AppearanceModeCards } from './AppearanceModeCards'
import { AppearanceThemeCard } from './AppearanceThemeCard'
import type { AppearanceControls } from './use-appearance'
import type { DesktopSettingsControls } from './use-desktop-settings'

const contrastOptions: readonly SegmentedControlOption<ThemeContrast>[] = [
  { value: 'default', label: '标准' },
  { value: 'strong', label: '增强' },
]

export function GeneralSettings({
  controls,
  desktop,
}: {
  controls: AppearanceControls
  desktop: DesktopSettingsControls
}) {
  const showLaunchAtLogin = Boolean(desktop.available && desktop.state?.launchAtLogin.available)
  const orderedModes =
    controls.activeMode === 'dark' ? (['dark', 'light'] as const) : (['light', 'dark'] as const)

  return (
    <section className="grid gap-5" aria-labelledby="general-title">
      <h2 id="general-title" className="sr-only">
        通用
      </h2>

      <div className="grid gap-2">
        <h3 className="text-xs leading-4 font-semibold text-foreground">外观</h3>
        <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          <AppearanceModeCards
            mode={controls.mode}
            lightDerived={controls.lightDerived}
            darkDerived={controls.darkDerived}
            onChange={controls.changeMode}
          />
          <div
            id="setting-contrast"
            tabIndex={-1}
            role="group"
            aria-label="对比度"
            className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2.5 max-[520px]:flex-col max-[520px]:items-stretch"
          >
            <div className="grid min-w-0 gap-0.5">
              <span className="text-sm leading-5 font-medium text-foreground">对比度</span>
              <small className="text-xs leading-[1.45] text-muted-foreground">
                增强模式自动提高边线、辅面与弱字混色比例
              </small>
            </div>
            <SegmentedControl
              className="shrink-0"
              value={controls.contrast}
              options={contrastOptions}
              onChange={controls.changeContrast}
            />
          </div>
        </div>
      </div>

      <div id="setting-palette" tabIndex={-1} className="grid gap-4">
        {orderedModes.map((targetMode) => (
          <AppearanceThemeCard
            key={targetMode}
            mode={targetMode}
            seeds={controls.appearance[targetMode]}
            isActive={controls.activeMode === targetMode}
            onSelectPreset={(presetId) => controls.applyPreset(targetMode, presetId)}
            onUpdateSeed={(field, hex, options) =>
              controls.updateSeedColor(targetMode, field, hex, options)
            }
            onPreviewMode={() => controls.changeMode(targetMode)}
          />
        ))}
      </div>

      {showLaunchAtLogin && desktop.state ? (
        <div className="grid gap-2">
          <h3 className="text-xs leading-4 font-semibold text-foreground">系统启动</h3>
          <div className="overflow-hidden rounded-lg border border-border bg-card px-3.5">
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

export function GeneralSettingsFooter({ controls }: { controls: AppearanceControls }) {
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(copyTimerRef.current), [])

  const { aa } = controls.activeDerived
  const minRatio = aa.minPair.ratio.toFixed(2)

  function handleCopyJson() {
    void platform.copyText(controls.exportAppearanceJson()).then(
      () => {
        setCopied(true)
        clearTimeout(copyTimerRef.current)
        copyTimerRef.current = setTimeout(() => setCopied(false), 1800)
      },
      () => {},
    )
  }

  return (
    <PaneFooter form id="setting-reset" tabIndex={-1} className="justify-between bg-card">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span
          data-slot="aa-live-badge"
          data-status={aa.passes ? 'pass' : 'warn'}
          role="status"
          className={
            aa.passes
              ? 'inline-flex shrink-0 items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-xs leading-4 font-medium text-success tabular-nums'
              : 'inline-flex shrink-0 items-center gap-1.5 rounded-full bg-destructive-soft px-2.5 py-1 text-xs leading-4 font-medium text-destructive-text tabular-nums'
          }
        >
          {aa.passes ? (
            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            {aa.passes
              ? `WCAG AA 通过 · 最低 ${minRatio}:1`
              : `${aa.failCount} 项低于 4.5:1（最低 ${minRatio}:1）`}
          </span>
        </span>
        {controls.themeError ? (
          <InlineStatus kind="error">{controls.themeError}</InlineStatus>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <Button variant="outline" size="sm" onClick={handleCopyJson}>
          <span className="grid place-items-center">
            <span
              className={
                copied
                  ? 'col-start-1 row-start-1 inline-flex items-center gap-1.5 opacity-0'
                  : 'col-start-1 row-start-1 inline-flex items-center gap-1.5'
              }
              aria-hidden={copied || undefined}
            >
              <Copy className="size-3.5" aria-hidden="true" />
              复制 JSON
            </span>
            <span
              className={
                copied
                  ? 'col-start-1 row-start-1 inline-flex items-center gap-1.5'
                  : 'col-start-1 row-start-1 inline-flex items-center gap-1.5 opacity-0'
              }
              aria-hidden={!copied || undefined}
            >
              <Check className="size-3.5" aria-hidden="true" />
              已复制
            </span>
          </span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={controls.isDefault}
          onClick={controls.resetAppearance}
        >
          <RotateCcw aria-hidden="true" />
          恢复默认
        </Button>
      </div>
    </PaneFooter>
  )
}
