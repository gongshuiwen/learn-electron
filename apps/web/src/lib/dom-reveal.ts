const highlightTimers = new WeakMap<HTMLElement, number>()

export function revealElement(id: string, fallback?: string): void {
  const target = document.getElementById(id)
  const element = target?.getClientRects().length ? target : document.getElementById(fallback ?? '')
  if (!element?.getClientRects().length) return
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  element.focus({ preventScroll: true })
  const previous = highlightTimers.get(element)
  if (previous !== undefined) window.clearTimeout(previous)
  element.dataset.settingsHighlight = ''
  const timer = window.setTimeout(() => {
    delete element.dataset.settingsHighlight
    highlightTimers.delete(element)
  }, 1800)
  highlightTimers.set(element, timer)
}
