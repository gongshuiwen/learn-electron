const applePlatform =
  typeof navigator !== 'undefined' &&
  /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)

export interface ShortcutKeys {
  modifiers: readonly string[]
  keys: readonly string[]
  label: string
}

function chord(modifiers: string[], key: string, separator = '+'): ShortcutKeys {
  return { modifiers, keys: [key], label: [...modifiers, key].join(separator) }
}

function primary(key: string, shifted = false): ShortcutKeys {
  return applePlatform
    ? chord(shifted ? ['⇧', '⌘'] : ['⌘'], key, '')
    : chord(shifted ? ['Ctrl', 'Shift'] : ['Ctrl'], key)
}

export const shortcutKeys = {
  primary,
  newConversation: (desktop: boolean) => (desktop ? primary('N') : primary('O', true)),
  fullScreen: (platform?: string) =>
    platform === 'darwin' ? chord(['⌃', '⌘'], 'F', '') : chord([], 'F11'),
  escape: chord([], 'Esc'),
  zoom: {
    modifiers: [applePlatform ? '⌘' : 'Ctrl'],
    keys: ['+', '-', '0'],
    label: applePlatform ? '⌘ +/-/0' : 'Ctrl +/-/0',
  },
  // 仅消费原生桥返回的修饰键前缀，保留加号主键和未知组合的原文。
  accelerator(value: string): ShortcutKeys {
    let key = value
    const modifiers: string[] = []
    const prefix = /^(Ctrl|Alt|Shift|Cmd|Command|Option|Super)\+/
    for (let match = prefix.exec(key); match; match = prefix.exec(key)) {
      modifiers.push(match[1]!)
      key = key.slice(match[0].length)
    }
    return key ? chord(modifiers, key) : chord([], value)
  },
}

export function shortcutLabel(key: string): string {
  return primary(key).label
}

export function shiftedShortcutLabel(key: string): string {
  return primary(key, true).label
}

export function newConversationShortcutLabel(desktop: boolean): string {
  return shortcutKeys.newConversation(desktop).label
}

export function fullScreenShortcutLabel(desktopPlatform?: string): string {
  return shortcutKeys.fullScreen(desktopPlatform).label
}

export function zoomShortcutLabel(): string {
  return shortcutKeys.zoom.label
}

export function isPrimaryShortcut(event: KeyboardEvent, key: string): boolean {
  if (event.isComposing || event.defaultPrevented || event.altKey || event.shiftKey) return false
  const modifier = applePlatform ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  return modifier && event.key.toLocaleLowerCase() === key.toLocaleLowerCase()
}

export function isShiftedPrimaryShortcut(event: KeyboardEvent, key: string): boolean {
  if (event.isComposing || event.defaultPrevented || event.altKey || !event.shiftKey) return false
  const modifier = applePlatform ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  return modifier && event.key.toLocaleLowerCase() === key.toLocaleLowerCase()
}

export function isNewConversationShortcut(event: KeyboardEvent, desktop: boolean): boolean {
  return desktop ? isPrimaryShortcut(event, 'n') : isShiftedPrimaryShortcut(event, 'o')
}
