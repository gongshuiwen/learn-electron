import { useState } from 'react'
import { normalizeHexColor } from '@ashore/native-bridge'
import {
  Button,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusBadge,
  ToggleGroup,
  ToggleGroupItem,
  type SegmentedControlOption,
} from '@/components'
import {
  cn,
  matchThemePreset,
  THEME_ACCENT_SWATCHES,
  THEME_PRESETS,
  type ThemeMode,
  type ThemePresetId,
  type ThemeSeedColors,
} from '@/lib'

const PRESET_ENTRIES = Object.entries(THEME_PRESETS) as [
  ThemePresetId,
  (typeof THEME_PRESETS)[ThemePresetId],
][]

const themeModeOptions: readonly SegmentedControlOption<ThemeMode>[] = [
  { value: 'light', label: '浅色主题' },
  { value: 'dark', label: '深色主题' },
]

const SEED_FIELDS: readonly {
  readonly key: keyof ThemeSeedColors
  readonly label: string
  readonly hexSuffix: string
  readonly hint: string
}[] = [
  {
    key: 'background',
    label: '背景',
    hexSuffix: '背景色',
    hint: '画布与侧栏底色',
  },
  {
    key: 'foreground',
    label: '前景',
    hexSuffix: '前景色',
    hint: '文字与边框墨色',
  },
  {
    key: 'accent',
    label: '强调色',
    hexSuffix: '强调色',
    hint: '主按钮与选中高亮',
  },
]

function PresetSwatches({ seeds }: { seeds: ThemeSeedColors }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-0.5 [forced-color-adjust:none]"
      aria-hidden="true"
    >
      {[seeds.background, seeds.foreground, seeds.accent].map((color, index) => (
        <span
          key={index}
          className="size-2.5 rounded-full border border-input"
          style={{ backgroundColor: color }}
        />
      ))}
    </span>
  )
}

function ColorSeedPill({
  value,
  pickerLabel,
  hexLabel,
  onPick,
  onTypeHex,
}: {
  value: string
  pickerLabel: string
  hexLabel: string
  onPick: (hex: string) => void
  onTypeHex: (hex: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value.toUpperCase())
  const displayHex = editing ? draft : value.toUpperCase()
  const invalid = editing && normalizeHexColor(draft) === null

  return (
    <div
      className={cn(
        'inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-full border ps-1.5 pe-2.5 transition-[border-color,background-color,box-shadow] duration-100 focus-within:ring-2',
        invalid
          ? 'border-destructive-text bg-destructive-soft focus-within:border-destructive-text focus-within:ring-destructive/20'
          : 'border-border bg-accent focus-within:border-primary-text focus-within:ring-ring/50',
      )}
    >
      <span
        className="relative size-[18px] shrink-0 overflow-hidden rounded-full border border-input [forced-color-adjust:none]"
        style={{ backgroundColor: value }}
      >
        <input
          type="color"
          value={value}
          aria-label={pickerLabel}
          className="absolute -inset-1.5 size-[30px] cursor-pointer border-0 bg-transparent p-0 opacity-0"
          onChange={(event) => {
            setEditing(false)
            onPick(event.target.value)
          }}
        />
      </span>
      <input
        type="text"
        value={displayHex}
        maxLength={7}
        spellCheck={false}
        autoComplete="off"
        aria-label={hexLabel}
        aria-invalid={invalid || undefined}
        className="w-[66px] border-0 bg-transparent font-mono text-xs leading-4 text-foreground uppercase outline-none focus-visible:outline-none"
        onFocus={() => {
          setDraft(value.toUpperCase())
          setEditing(true)
        }}
        onBlur={() => setEditing(false)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            event.nativeEvent.stopPropagation()
            setDraft(value.toUpperCase())
            setEditing(false)
            event.currentTarget.blur()
          }
        }}
        onChange={(event) => {
          const next = event.target.value
          setDraft(next)
          const normalized = normalizeHexColor(next)
          if (normalized) onTypeHex(normalized)
        }}
      />
    </div>
  )
}

export function AppearanceThemeCard({
  mode,
  seeds,
  isActive,
  onModeChange,
  onSelectPreset,
  onUpdateSeed,
  onPreviewMode,
}: {
  mode: ThemeMode
  seeds: ThemeSeedColors
  isActive: boolean
  onModeChange: (mode: ThemeMode) => void
  onSelectPreset: (presetId: ThemePresetId) => void
  onUpdateSeed: (
    field: keyof ThemeSeedColors,
    hex: string,
    options?: { immediate?: boolean },
  ) => void
  onPreviewMode: () => void
}) {
  const title = mode === 'light' ? '浅色主题' : '深色主题'
  const presetKey = matchThemePreset(seeds, mode)
  const swatches = THEME_ACCENT_SWATCHES[mode]

  return (
    <div
      id={mode === 'light' ? 'setting-light-theme' : 'setting-dark-theme'}
      tabIndex={-1}
      className="grid gap-2"
    >
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="text-xs leading-4 font-semibold text-muted-foreground">主题配色</h3>
          {isActive ? (
            <StatusBadge tone="active">当前生效</StatusBadge>
          ) : (
            <Button variant="outline" size="xs" onClick={onPreviewMode}>
              {mode === 'dark' ? '切到深色预览' : '切到浅色预览'}
            </Button>
          )}
        </div>
        <SegmentedControl
          compact
          aria-label="编辑的主题模式"
          value={mode}
          options={themeModeOptions}
          onChange={onModeChange}
        />
      </div>

      <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2.5 max-[680px]:flex-col max-[680px]:items-stretch">
          <span className="text-sm leading-5 font-medium text-foreground">预设</span>
          <Select
            value={presetKey}
            onValueChange={(next) => {
              if (next && next !== 'custom') onSelectPreset(next)
            }}
          >
            <SelectTrigger
              size="sm"
              className="w-[184px] shrink-0 max-[680px]:w-full"
              aria-label={`${title}预设`}
            >
              <SelectValue>
                <PresetSwatches seeds={seeds} />
                {presetKey === 'custom' ? '自定义' : THEME_PRESETS[presetKey].label}
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="end">
              {PRESET_ENTRIES.map(([id, preset]) => (
                <SelectItem key={id} value={id}>
                  <PresetSwatches seeds={preset[mode]} />
                  {preset.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {SEED_FIELDS.map((field) => (
          <div key={field.key} className="grid gap-2.5 px-3.5 py-2.5">
            <div className="flex min-h-7 items-center justify-between gap-3">
              <div className="grid min-w-0 gap-0.5">
                <span className="text-sm leading-5 font-medium text-foreground">{field.label}</span>
                <small className="text-xs leading-[1.45] text-muted-foreground">{field.hint}</small>
              </div>
              <ColorSeedPill
                value={seeds[field.key]}
                pickerLabel={`${title}${field.label}取色器`}
                hexLabel={`${title}${field.hexSuffix}`}
                onPick={(hex) => onUpdateSeed(field.key, hex)}
                onTypeHex={(hex) => onUpdateSeed(field.key, hex, { immediate: true })}
              />
            </div>

            {field.key === 'accent' ? (
              <ToggleGroup
                spacing={2}
                value={[seeds.accent.toLowerCase()]}
                aria-label={`${title}快捷强调色`}
                className="flex-wrap"
                onValueChange={(next) => {
                  const selected = next[0]
                  if (selected) onUpdateSeed('accent', selected, { immediate: true })
                }}
              >
                {swatches.map(([hex, label]) => (
                  <ToggleGroupItem
                    key={hex}
                    value={hex.toLowerCase()}
                    aria-label={`${title}${label}`}
                    title={`${label} (${hex.toUpperCase()})`}
                    style={{ backgroundColor: hex }}
                    className="size-5 min-w-0 rounded-full border border-input p-0 transition-transform duration-100 [forced-color-adjust:none] hover:scale-110 aria-pressed:ring-2 aria-pressed:ring-ring aria-pressed:ring-offset-2 aria-pressed:ring-offset-card aria-pressed:inset-ring-0"
                  />
                ))}
              </ToggleGroup>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}
