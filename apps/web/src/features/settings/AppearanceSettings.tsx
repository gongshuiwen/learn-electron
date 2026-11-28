import { RotateCcw } from 'lucide-react'
import { Button } from '@/components'
import type { AppearanceControls } from './use-appearance'

const modes = [
  ['system', '跟随系统'],
  ['light', '浅色'],
  ['dark', '深色'],
] as const

export function AppearanceSettings({ controls }: { controls: AppearanceControls }) {
  return (
    <section className="appearance-settings" aria-labelledby="appearance-title">
      <h2 id="appearance-title" className="sr-only">
        外观
      </h2>
      <div className="settings-rows">
        <div
          id="setting-mode"
          tabIndex={-1}
          className="settings-row"
          role="group"
          aria-label="显示模式"
        >
          <span className="settings-row-label">显示模式</span>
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
              </button>
            ))}
          </div>
        </div>
      </div>
      <div id="setting-reset" tabIndex={-1} className="settings-footer appearance-footer">
        {controls.themeError ? (
          <p className="inline-status" data-kind="error" role="alert">
            {controls.themeError}
          </p>
        ) : null}
        <Button
          variant="ghost"
          disabled={controls.pending || controls.mode === 'system'}
          onClick={() => void controls.changeMode('system')}
        >
          <RotateCcw aria-hidden="true" />
          恢复默认
        </Button>
      </div>
    </section>
  )
}
