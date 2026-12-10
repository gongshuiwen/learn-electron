import { InlineStatus, SettingRow, SettingRows, Switch } from '@/components'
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
    <section id="setting-shortcuts" tabIndex={-1} className="grid gap-5" aria-label="快捷键">
      <div className="grid gap-2">
        {showGlobalGroup ? (
          <h3 className="text-xs leading-4 font-medium text-muted-foreground">应用内快捷键</h3>
        ) : null}
        <SettingRows>
          {rows.map(([label, keys]) => (
            <SettingRow
              key={label}
              label={label}
              control={
                <kbd className="rounded-md border border-border bg-accent px-2 py-0.5 font-mono text-xs text-muted-foreground">
                  {keys}
                </kbd>
              }
            />
          ))}
        </SettingRows>
      </div>

      {showGlobalGroup && wakeShortcut ? (
        <div className="grid gap-2">
          <h3 className="text-xs leading-4 font-medium text-muted-foreground">系统全局快捷键</h3>
          <SettingRows>
            <SettingRow
              id="setting-wake-shortcut"
              tabIndex={-1}
              label="全局唤起窗口"
              hint="在其他应用前台时快速显示并聚焦 Ashore"
              control={
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <kbd className="rounded-md border border-border bg-accent px-2 py-0.5 font-mono text-xs text-muted-foreground">
                    {wakeShortcut.accelerator}
                  </kbd>
                  <Switch
                    checked={wakeShortcut.enabled}
                    aria-label="全局唤起窗口"
                    disabled={desktop.busyAction === 'toggle-wake-shortcut'}
                    onCheckedChange={() => void desktop.runAction('toggle-wake-shortcut')}
                  />
                </div>
              }
            />
          </SettingRows>
          {desktop.error ? <InlineStatus kind="error">{desktop.error}</InlineStatus> : null}
        </div>
      ) : null}
    </section>
  )
}
