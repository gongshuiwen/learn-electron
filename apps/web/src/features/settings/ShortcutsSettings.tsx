import { InlineStatus, SettingRow, Switch } from '@/components'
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
        <div className="ui-setting-rows">
          {rows.map(([label, keys]) => (
            <SettingRow
              key={label}
              label={label}
              control={<kbd className="settings-kbd">{keys}</kbd>}
            />
          ))}
        </div>
      </div>

      {showGlobalGroup && wakeShortcut ? (
        <div className="settings-group">
          <h3 className="settings-group-heading">系统全局快捷键</h3>
          <div className="ui-setting-rows">
            <SettingRow
              id="setting-wake-shortcut"
              tabIndex={-1}
              label="全局唤起窗口"
              hint="在其他应用前台时快速显示并聚焦 Ashore"
              control={
                <div className="settings-row-actions">
                  <kbd className="settings-kbd">{wakeShortcut.accelerator}</kbd>
                  <Switch
                    checked={wakeShortcut.enabled}
                    aria-label="全局唤起窗口"
                    disabled={desktop.busyAction === 'toggle-wake-shortcut'}
                    onCheckedChange={() => void desktop.runAction('toggle-wake-shortcut')}
                  />
                </div>
              }
            />
          </div>
          {desktop.error ? <InlineStatus kind="error">{desktop.error}</InlineStatus> : null}
        </div>
      ) : null}
    </section>
  )
}
