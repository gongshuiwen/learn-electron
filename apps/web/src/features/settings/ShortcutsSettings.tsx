import { shortcutLabel } from '@/lib'

export function ShortcutsSettings() {
  const rows = [
    ['新建对话', shortcutLabel('N')],
    ['搜索对话或设置', shortcutLabel('K')],
    ['展开或收起侧栏', shortcutLabel('B')],
    ['打开设置', shortcutLabel(',')],
    ['返回上一级 / 关闭浮层', 'Esc'],
  ] as const

  return (
    <section
      id="setting-shortcuts"
      tabIndex={-1}
      className="shortcuts-settings"
      aria-label="快捷键"
    >
      <div className="settings-rows">
        {rows.map(([label, keys]) => (
          <div key={label} className="settings-row">
            <span className="settings-row-label">{label}</span>
            <kbd className="settings-kbd">{keys}</kbd>
          </div>
        ))}
      </div>
    </section>
  )
}
