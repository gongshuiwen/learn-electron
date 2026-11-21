import { RotateCcw } from 'lucide-react'
import { palettes, type AppearanceControls } from './use-appearance'

const modes = [
  ['system', '跟随系统'],
  ['light', '浅色'],
  ['dark', '深色'],
] as const
const sizes = [
  ['small', '小'],
  ['standard', '标准'],
  ['large', '大'],
] as const
const densities = [
  ['comfortable', '舒适'],
  ['compact', '紧凑'],
] as const

function AppearanceRow<T extends string>({
  id,
  label,
  options,
  value,
  change,
  disabled = false,
}: {
  id: string
  label: string
  options: ReadonlyArray<readonly [T, string]>
  value: T
  change: (value: T) => void
  disabled?: boolean
}) {
  return (
    <div id={id} tabIndex={-1} className="appearance-row" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="segmented-control">
        {options.map(([id, caption]) => (
          <button
            type="button"
            key={id}
            aria-pressed={value === id}
            disabled={disabled}
            onClick={() => change(id)}
          >
            {caption}
          </button>
        ))}
      </div>
    </div>
  )
}

export function AppearanceSettings({ controls }: { controls: AppearanceControls }) {
  const { preferences, update } = controls
  return (
    <section className="appearance-settings" aria-labelledby="appearance-title">
      <h2 id="appearance-title" className="sr-only">
        外观
      </h2>
      <fieldset id="setting-theme" tabIndex={-1} className="appearance-presets">
        <legend>主题预设</legend>
        <div className="palette-grid">
          {palettes.map(([id, caption]) => (
            <label key={id} className="preset-option" data-palette={id}>
              <span className="preset-preview" aria-hidden="true">
                <span className="preset-preview-sidebar" />
                <span className="preset-preview-content">
                  <span className="preset-preview-composer" />
                </span>
              </span>
              <span className="preset-caption">
                {caption}
                <input
                  type="radio"
                  name="palette"
                  value={id}
                  checked={preferences.palette === id}
                  onChange={() => update({ ...preferences, palette: id })}
                />
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <AppearanceRow
        id="setting-mode"
        label="显示模式"
        options={modes}
        value={controls.mode}
        change={(mode) => void controls.changeMode(mode)}
        disabled={controls.pending}
      />
      <AppearanceRow
        id="setting-text-size"
        label="对话字号"
        options={sizes}
        value={preferences.textSize}
        change={(textSize) => update({ ...preferences, textSize })}
      />
      <AppearanceRow
        id="setting-density"
        label="消息密度"
        options={densities}
        value={preferences.density}
        change={(density) => update({ ...preferences, density })}
      />
      <div id="setting-reset" tabIndex={-1} className="appearance-footer">
        {controls.storageError ? <p role="alert">外观已应用，保存失败。</p> : null}
        {controls.themeError ? <p role="alert">{controls.themeError}</p> : null}
        <button
          type="button"
          className="provider-action"
          disabled={controls.pending || controls.isDefault}
          onClick={controls.reset}
        >
          <RotateCcw aria-hidden="true" />
          恢复默认
        </button>
      </div>
    </section>
  )
}
