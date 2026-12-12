import { AlertTriangle, Check, CheckCircle2, Copy, RotateCcw } from 'lucide-react'
import {
  Button,
  InlineStatus,
  PaneFooter,
  SegmentedControl,
  SettingRow,
  SettingRows,
  StatusBadge,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useCopyFeedback,
  type SegmentedControlOption,
} from '@/components'
import type { ThemeContrast, ThemeMode } from '@/lib'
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
  editingMode,
  onEditingModeChange,
  onFollowActiveMode,
}: {
  controls: AppearanceControls
  desktop: DesktopSettingsControls
  editingMode: ThemeMode
  onEditingModeChange: (mode: ThemeMode) => void
  onFollowActiveMode: () => void
}) {
  const showLaunchAtLogin = Boolean(desktop.available && desktop.state?.launchAtLogin.available)

  return (
    <section className="grid gap-5" aria-labelledby="general-title">
      <h2 id="general-title" className="sr-only">
        通用
      </h2>

      <div className="grid gap-2">
        <h3 className="text-xs leading-4 font-semibold text-muted-foreground">外观</h3>
        <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          <AppearanceModeCards
            mode={controls.mode}
            lightDerived={controls.lightDerived}
            darkDerived={controls.darkDerived}
            onChange={(next) => {
              onFollowActiveMode()
              controls.changeMode(next)
            }}
          />
          <div
            id="setting-contrast"
            tabIndex={-1}
            role="group"
            aria-label="对比度"
            className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2.5 max-[680px]:flex-col max-[680px]:items-stretch"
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

      <div id="setting-palette" tabIndex={-1}>
        <AppearanceThemeCard
          mode={editingMode}
          seeds={controls.appearance[editingMode]}
          isActive={editingMode === controls.activeMode}
          onModeChange={onEditingModeChange}
          onSelectPreset={(presetId) => controls.applyPreset(editingMode, presetId)}
          onUpdateSeed={(field, hex, options) =>
            controls.updateSeedColor(editingMode, field, hex, options)
          }
          onPreviewMode={() => {
            onFollowActiveMode()
            controls.changeMode(editingMode)
          }}
        />
      </div>

      {showLaunchAtLogin && desktop.state ? (
        <div className="grid gap-2">
          <h3 className="text-xs leading-4 font-semibold text-muted-foreground">系统启动</h3>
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

export function GeneralSettingsFooter({
  controls,
  onReset,
}: {
  controls: AppearanceControls
  onReset: () => void
}) {
  const { copied, copy } = useCopyFeedback(1800)

  const { aa } = controls.activeDerived
  const minRatio = aa.minPair.ratio.toFixed(2)

  function handleCopyJson() {
    void copy(controls.exportAppearanceJson())
  }

  return (
    <PaneFooter id="setting-reset" tabIndex={-1} className="justify-between">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Tooltip>
          <TooltipTrigger
            render={
              <StatusBadge
                data-slot="aa-live-badge"
                data-status={aa.passes ? 'pass' : 'warn'}
                role="status"
                tone={aa.passes ? 'success' : 'danger'}
                className="h-6 cursor-default gap-1.5 px-2.5 tabular-nums [&>svg]:size-3.5!"
              />
            }
          >
            {aa.passes ? <CheckCircle2 aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}
            <span>
              {aa.passes
                ? `WCAG AA 通过 · 最低 ${minRatio}:1`
                : `${aa.failCount} 项低于 4.5:1 · ${aa.minPair.label} ${minRatio}:1`}
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" align="start">
            {`最低色对：${aa.minPair.label}（${minRatio}:1，标准 ≥ 4.5:1）`}
          </TooltipContent>
        </Tooltip>
        {controls.themeError ? (
          <InlineStatus kind="error">{controls.themeError}</InlineStatus>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={handleCopyJson}
        >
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
          variant="outline"
          size="sm"
          disabled={controls.isDefault}
          onClick={() => {
            onReset()
            controls.resetAppearance()
          }}
        >
          <RotateCcw aria-hidden="true" />
          恢复默认外观
        </Button>
      </div>
    </PaneFooter>
  )
}
