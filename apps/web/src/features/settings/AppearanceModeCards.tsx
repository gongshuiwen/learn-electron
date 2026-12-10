import type { DerivedThemeTokens, ThemeSource } from '@/lib'
import { cn } from '@/lib'

const modeItems: readonly { value: ThemeSource; label: string }[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
]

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
        <span
          className="flex flex-col justify-center gap-1 px-1.5 py-1.5"
          style={{ backgroundColor: light.background }}
        >
          <span className="h-1 w-full rounded-full" style={{ backgroundColor: light.border }} />
          <span className="h-1 w-3/5 rounded-full" style={{ backgroundColor: light.primaryText }} />
        </span>
        <span
          className="flex flex-col justify-center gap-1 px-1.5 py-1.5"
          style={{ backgroundColor: dark.background }}
        >
          <span className="h-1 w-full rounded-full" style={{ backgroundColor: dark.border }} />
          <span className="h-1 w-3/5 rounded-full" style={{ backgroundColor: dark.primaryText }} />
        </span>
      </span>
    )
  }

  const palette = kind === 'dark' ? dark : light
  return (
    <span
      className="grid h-[42px] w-full grid-cols-[26%_1fr] overflow-hidden rounded-md border border-border [forced-color-adjust:none]"
      style={{ backgroundColor: palette.background }}
      aria-hidden="true"
    >
      <span
        className="border-e"
        style={{ backgroundColor: palette.sidebar, borderColor: palette.border }}
      />
      <span className="flex flex-col justify-center gap-1 px-2 py-1.5">
        <span className="h-1 w-full rounded-full" style={{ backgroundColor: palette.border }} />
        <span className="h-1 w-3/5 rounded-full" style={{ backgroundColor: palette.primaryText }} />
      </span>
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
    <div
      id="setting-mode"
      tabIndex={-1}
      role="group"
      aria-label="显示模式"
      className="grid gap-2.5 px-3.5 py-3"
    >
      <div className="grid min-w-0 gap-0.5">
        <span className="text-sm leading-5 font-medium text-foreground">显示模式</span>
        <small className="text-xs leading-[1.45] text-muted-foreground">
          使用浅色或深色模式，或跟随系统设置
        </small>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {modeItems.map((item) => {
          const active = mode === item.value
          return (
            <button
              key={item.value}
              type="button"
              aria-pressed={active}
              className={cn(
                'flex min-w-0 flex-col items-center gap-1.5 rounded-lg border-[1.5px] bg-card p-1.5 text-xs leading-4 font-medium transition-[border-color,background-color,color,box-shadow] duration-100',
                active
                  ? 'border-primary-text text-foreground ring-2 ring-ring/50 forced-colors:outline-1 forced-colors:outline-[Highlight]'
                  : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
              onClick={() => onChange(item.value)}
            >
              <ModeThumb
                kind={item.value}
                light={lightDerived.resolved}
                dark={darkDerived.resolved}
              />
              <span className="truncate">{item.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
