import { InlineStatus, SettingRow, SettingRows, ShortcutCaps, Switch } from '@/components'
import { shortcutKeys, type ShortcutKeys } from '@/lib'
import { platform } from '@/platform'
import type { DesktopSettingsControls } from './use-desktop-settings'

export function ShortcutsSettings({ desktop }: { desktop: DesktopSettingsControls }) {
  const isDesktop = desktop.available
  const rows: readonly (readonly [string, ShortcutKeys])[] = [
    ['新建对话', shortcutKeys.newConversation(isDesktop)],
    ['搜索对话或设置', shortcutKeys.primary('K')],
    ['展开或收起侧栏', shortcutKeys.primary('B')],
    ['打开设置', shortcutKeys.primary(',')],
    ['保存表单配置', shortcutKeys.primary('S')],
    ['返回上一级 / 关闭浮层', shortcutKeys.escape],
    ...(isDesktop
      ? ([
          ['切换全屏', shortcutKeys.fullScreen(platform.desktopPlatform)],
          ['缩放界面', shortcutKeys.zoom],
        ] as const)
      : []),
  ]

  const wakeShortcut = desktop.state?.wakeShortcut
  const showGlobalGroup = Boolean(wakeShortcut?.available)

  return (
    <section id="setting-shortcuts" tabIndex={-1} className="grid gap-5" aria-label="快捷键">
      <div className="grid gap-2">
        {showGlobalGroup ? (
          <h3 className="text-xs leading-4 font-semibold text-muted-foreground">应用内快捷键</h3>
        ) : null}
        <SettingRows>
          {rows.map(([label, keys]) => (
            <SettingRow key={label} label={label} control={<ShortcutCaps shortcut={keys} />} />
          ))}
        </SettingRows>
      </div>

      {showGlobalGroup && wakeShortcut ? (
        <div className="grid gap-2">
          <h3 className="text-xs leading-4 font-semibold text-muted-foreground">系统全局快捷键</h3>
          <SettingRows>
            <SettingRow
              id="setting-wake-shortcut"
              tabIndex={-1}
              label="全局唤起窗口"
              hint="在其他应用前台时快速显示并聚焦 Ashore"
              control={
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <ShortcutCaps shortcut={shortcutKeys.accelerator(wakeShortcut.accelerator)} />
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
