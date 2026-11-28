const applePlatform =
  typeof navigator !== 'undefined' &&
  /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)

export function shortcutLabel(key: string): string {
  return applePlatform ? `⌘${key}` : `Ctrl+${key}`
}

export function isPrimaryShortcut(event: KeyboardEvent, key: string): boolean {
  if (event.isComposing || event.defaultPrevented || event.altKey || event.shiftKey) return false
  const modifier = applePlatform ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  return modifier && event.key.toLocaleLowerCase() === key.toLocaleLowerCase()
}
