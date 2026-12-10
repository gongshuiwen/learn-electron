import { useState } from 'react'
import { normalizeHexColor } from '@ashore/native-bridge'
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components'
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
    hint: '画布唯一基底，自动派生侧栏、浮层与边框',
  },
  {
    key: 'foreground',
    label: '前景',
    hexSuffix: '前景色',
    hint: '主文字色与弱字、边框、悬停透明墨水源',
  },
  {
    key: 'accent',
    label: '强调色',
    hexSuffix: '强调色',
    hint: '主按钮、选中控件、焦点环与运行状态色',
  },
]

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

  return (
    <label className="inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-full border border-border bg-accent ps-1.5 pe-2.5 transition-[border-color,box-shadow] duration-100 focus-within:border-primary-text focus-within:ring-2 focus-within:ring-ring/50">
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
        className="w-[66px] border-0 bg-transparent font-mono text-xs leading-4 text-foreground uppercase outline-none focus-visible:outline-none"
        onFocus={() => {
          setDraft(value.toUpperCase())
          setEditing(true)
        }}
        onBlur={() => setEditing(false)}
        onChange={(event) => {
          const next = event.target.value
          setDraft(next)
          const normalized = normalizeHexColor(next)
          if (normalized) onTypeHex(normalized)
        }}
      />
    </label>
  )
}

export function AppearanceThemeCard({
  mode,
  seeds,
  isActive,
  onSelectPreset,
  onUpdateSeed,
  onPreviewMode,
}: {
  mode: ThemeMode
  seeds: ThemeSeedColors
  isActive: boolean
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
      <div className="flex min-h-7 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="text-xs leading-4 font-semibold text-foreground">{title}</h3>
          {isActive ? (
            <span className="inline-flex shrink-0 items-center rounded-full border border-primary-text/25 bg-primary-soft px-2 py-0.5 text-xs leading-none font-medium text-primary-text">
              当前生效
            </span>
          ) : null}
        </div>
        {!isActive ? (
          <Button variant="outline" size="xs" onClick={onPreviewMode}>
            切到此模式预览
          </Button>
        ) : null}
      </div>

      <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2.5 max-[520px]:flex-col max-[520px]:items-stretch">
          <div className="grid min-w-0 gap-0.5">
            <span className="text-sm leading-5 font-medium text-foreground">预设</span>
            <small className="text-xs leading-[1.45] text-muted-foreground">
              先选一套预设，再按需微调下方 3 个种子色
            </small>
          </div>
          <Select
            value={presetKey}
            onValueChange={(next) => {
              if (next && next !== 'custom') onSelectPreset(next)
            }}
          >
            <SelectTrigger
              size="sm"
              className="w-[164px] shrink-0 max-[520px]:w-full"
              aria-label={`${title}预设`}
            >
              <SelectValue>
                {presetKey === 'custom' ? '自定义' : THEME_PRESETS[presetKey].label}
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="end">
              {PRESET_ENTRIES.map(([id, preset]) => (
                <SelectItem key={id} value={id}>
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
              <div
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-label={`${title}快捷强调色`}
              >
                {swatches.map(([hex, label]) => {
                  const selected = seeds.accent.toLowerCase() === hex.toLowerCase()
                  return (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`${title}${label}`}
                      aria-pressed={selected}
                      title={`${label} (${hex.toUpperCase()})`}
                      style={{ backgroundColor: hex }}
                      className={cn(
                        'size-5 shrink-0 rounded-full border border-input transition-transform duration-100 [forced-color-adjust:none] hover:scale-110',
                        selected && 'ring-2 ring-ring ring-offset-2 ring-offset-card',
                      )}
                      onClick={() => onUpdateSeed('accent', hex, { immediate: true })}
                    />
                  )
                })}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}
