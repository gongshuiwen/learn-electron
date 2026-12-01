import { RotateCcw } from 'lucide-react'
import { Button } from '@/components'
import type { AppearanceControls } from './use-appearance'

const modes = [
  ['system', '跟随系统'],
  ['light', '浅色'],
  ['dark', '深色'],
] as const

export function GeneralSettings({ controls }: { controls: AppearanceControls }) {
  return (
    <section className="general-settings" aria-labelledby="general-title">
      <h2 id="general-title" className="sr-only">
        通用
      </h2>
      <div className="settings-rows">
        <div
          id="setting-mode"
          tabIndex={-1}
          className="settings-row"
          role="group"
          aria-label="显示模式"
        >
          <div className="settings-row-info">
            <span className="settings-row-label">显示模式</span>
            <small className="settings-row-hint">切换后实时作用于背景对话窗口</small>
          </div>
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
      <div id="setting-reset" tabIndex={-1} className="settings-footer general-footer">
        {controls.themeError ? (
          <p className="inline-status" data-kind="error" role="alert">
            {controls.themeError}
          </p>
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
    </section>
  )
}
