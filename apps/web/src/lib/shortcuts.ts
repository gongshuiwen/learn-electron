const applePlatform =
  typeof navigator !== 'undefined' &&
  /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)

export function shortcutLabel(key: string): string {
  return applePlatform ? `⌘${key}` : `Ctrl+${key}`
}

export function shiftedShortcutLabel(key: string): string {
  return applePlatform ? `⇧⌘${key}` : `Ctrl+Shift+${key}`
}

export function newConversationShortcutLabel(desktop: boolean): string {
  return desktop ? shortcutLabel('N') : shiftedShortcutLabel('O')
}

export function fullScreenShortcutLabel(desktopPlatform?: string): string {
  return desktopPlatform === 'darwin' ? '⌃⌘F' : 'F11'
}

export function zoomShortcutLabel(): string {
  return applePlatform ? '⌘ +/-/0' : 'Ctrl +/-/0'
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
