import { ToggleGroup, ToggleGroupItem } from '@/components'
import type { DerivedThemeTokens, ThemeSource } from '@/lib'

const modeItems: readonly { value: ThemeSource; label: string }[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
]

function MiniWorkspace({
  palette,
  splitHalf = false,
}: {
  palette: DerivedThemeTokens['resolved']
  splitHalf?: boolean
}) {
  return (
    <span
      className={
        splitHalf
          ? 'grid h-full grid-cols-[32%_1fr] overflow-hidden p-1 ps-0'
          : 'grid h-full grid-cols-[26%_1fr] overflow-hidden p-1 ps-0'
      }
      style={{ backgroundColor: palette.sidebar }}
    >
      <span className="flex flex-col gap-1 px-1.5 py-1">
        <span className="h-[3px] w-full rounded-full" style={{ backgroundColor: palette.input }} />
        <span className="h-[3px] w-3/4 rounded-full" style={{ backgroundColor: palette.border }} />
        {splitHalf ? null : (
          <span
            className="h-[3px] w-3/5 rounded-full"
            style={{ backgroundColor: palette.border }}
          />
        )}
      </span>
      <span
        className="flex flex-col justify-between rounded-[4px] border p-1.5"
        style={{ backgroundColor: palette.background, borderColor: palette.border }}
      >
        <span className="grid gap-1">
          <span className="h-[3px] w-3/5 rounded-full" style={{ backgroundColor: palette.input }} />
          <span
            className="h-[3px] w-4/5 rounded-full"
            style={{ backgroundColor: palette.border }}
          />
        </span>
        <span
          className="flex h-2.5 items-center justify-end rounded-[3px] border px-0.5"
          style={{ backgroundColor: palette.card, borderColor: palette.border }}
        >
          <span className="size-1 rounded-full" style={{ backgroundColor: palette.primaryText }} />
        </span>
      </span>
    </span>
  )
}

function ModeThumb({
  kind,
  light,
  dark,
}: {
  kind: ThemeSource
  light: DerivedThemeTokens['resolved']
  dark: DerivedThemeTokens['resolved']
}) {
  if (kind === 'system') {
    return (
      <span
        className="grid h-[42px] w-full grid-cols-2 overflow-hidden rounded-md border border-border [forced-color-adjust:none]"
        aria-hidden="true"
      >
        <MiniWorkspace palette={light} splitHalf />
        <span className="border-s border-border">
          <MiniWorkspace palette={dark} splitHalf />
        </span>
      </span>
    )
  }

  return (
    <span
      className="block h-[42px] w-full overflow-hidden rounded-md border border-border [forced-color-adjust:none]"
      aria-hidden="true"
    >
      <MiniWorkspace palette={kind === 'dark' ? dark : light} />
    </span>
  )
}

export function AppearanceModeCards({
  mode,
  lightDerived,
  darkDerived,
  onChange,
}: {
  mode: ThemeSource
  lightDerived: DerivedThemeTokens
  darkDerived: DerivedThemeTokens
  onChange: (next: ThemeSource) => void
}) {
  return (
    <div className="grid gap-2 px-4 py-3">
      <span className="text-sm leading-5 font-medium text-foreground">显示模式</span>
      <ToggleGroup
        id="setting-mode"
        tabIndex={-1}
        aria-label="显示模式"
        spacing={2}
        value={[mode]}
        onValueChange={(next) => {
          const picked = next[0] as ThemeSource | undefined
          if (picked) onChange(picked)
        }}
        className="grid w-full grid-cols-3"
      >
        {modeItems.map((item) => (
          <ToggleGroupItem
            key={item.value}
            value={item.value}
            className="h-auto min-w-0 flex-col gap-1.5 rounded-lg border-[1.5px] border-border bg-sidebar/45 p-1.5 text-xs leading-4 hover:border-input hover:bg-card aria-pressed:border-primary-text aria-pressed:bg-card aria-pressed:inset-ring-0 aria-pressed:enabled:hover:bg-card dark:bg-background/45 dark:hover:bg-card dark:aria-pressed:bg-card forced-colors:aria-pressed:outline-1 forced-colors:aria-pressed:outline-[Highlight]"
          >
            <ModeThumb
              kind={item.value}
              light={lightDerived.resolved}
              dark={darkDerived.resolved}
            />
            <span className="truncate">{item.label}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}
