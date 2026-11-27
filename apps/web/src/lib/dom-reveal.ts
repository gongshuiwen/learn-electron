export function revealElement(id: string, fallback?: string): void {
  const target = document.getElementById(id)
  const element = target?.getClientRects().length ? target : document.getElementById(fallback ?? '')
  if (!element?.getClientRects().length) return
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  element.focus({ preventScroll: true })
  if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    element.animate(
      [{ boxShadow: '0 0 0 2px var(--action)' }, { boxShadow: '0 0 0 2px transparent' }],
      { duration: 750 },
    )
  }
}
