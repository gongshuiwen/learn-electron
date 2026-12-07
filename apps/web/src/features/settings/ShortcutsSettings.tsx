import {
  fullScreenShortcutLabel,
  newConversationShortcutLabel,
  shortcutLabel,
  zoomShortcutLabel,
} from '@/lib'
import { platform } from '@/platform'
import type { DesktopSettingsControls } from './use-desktop-settings'

export function ShortcutsSettings({ desktop }: { desktop: DesktopSettingsControls }) {
  const isDesktop = desktop.available
  const rows: readonly (readonly [string, string])[] = [
    ['新建对话', newConversationShortcutLabel(isDesktop)],
    ['搜索对话或设置', shortcutLabel('K')],
    ['展开或收起侧栏', shortcutLabel('B')],
    ['打开设置', shortcutLabel(',')],
    ['返回上一级 / 关闭浮层', 'Esc'],
    ...(isDesktop
      ? ([
          ['切换全屏', fullScreenShortcutLabel(platform.desktopPlatform)],
          ['缩放界面', zoomShortcutLabel()],
        ] as const)
      : []),
  ]

  const wakeShortcut = desktop.state?.wakeShortcut
  const showGlobalGroup = Boolean(wakeShortcut?.available)

  return (
    <section
      id="setting-shortcuts"
      tabIndex={-1}
      className="shortcuts-settings"
      aria-label="快捷键"
    >
      <div className="settings-group">
        {showGlobalGroup ? <h3 className="settings-group-heading">应用内快捷键</h3> : null}
        <div className="settings-rows">
          {rows.map(([label, keys]) => (
            <div key={label} className="settings-row">
              <span className="settings-row-label">{label}</span>
              <kbd className="settings-kbd">{keys}</kbd>
            </div>
          ))}
        </div>
      </div>

      {showGlobalGroup && wakeShortcut ? (
        <div className="settings-group">
          <h3 className="settings-group-heading">系统全局快捷键</h3>
          <div className="settings-rows">
            <div id="setting-wake-shortcut" tabIndex={-1} className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-label">全局唤起窗口</span>
                <small className="settings-row-hint">在其他应用前台时快速显示并聚焦 Ashore</small>
              </div>
              <div className="settings-row-actions">
                <kbd className="settings-kbd">{wakeShortcut.accelerator}</kbd>
                <button
                  type="button"
                  role="switch"
                  aria-checked={wakeShortcut.enabled}
                  aria-label="全局唤起窗口"
                  className="settings-switch"
                  disabled={desktop.busyAction === 'toggle-wake-shortcut'}
                  onClick={() => void desktop.runAction('toggle-wake-shortcut')}
                >
                  <span className="settings-switch-thumb" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
          {desktop.error ? (
            <p className="inline-status" data-kind="error" role="alert">
              {desktop.error}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
