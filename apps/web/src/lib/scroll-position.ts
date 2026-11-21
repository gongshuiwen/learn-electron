export function readScrollTop(element: HTMLElement, saved: number): number {
  const { clientHeight, scrollHeight, scrollTop } = element
  const bottom = scrollHeight - clientHeight
  // Hiding or shrinking the list can temporarily clamp its position.
  return !clientHeight || (saved > bottom && scrollTop + 1 >= bottom)
    ? saved
    : Math.max(0, scrollTop)
}
