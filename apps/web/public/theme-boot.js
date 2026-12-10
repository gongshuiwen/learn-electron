;(() => {
  const doc = globalThis.document
  if (!doc) return
  const root = doc.documentElement
  let saved = null
  try {
    const raw = globalThis.localStorage?.getItem('ashore.appearance')
    if (raw) saved = JSON.parse(raw)
  } catch {
    // Ignore storage access or parse errors in restricted browsing contexts.
  }
  const mode =
    saved && (saved.mode === 'light' || saved.mode === 'dark' || saved.mode === 'system')
      ? saved.mode
      : 'system'
  const mediaDark = Boolean(globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches)
  const dark = mode === 'dark' || (mode === 'system' && mediaDark)
  root.classList.toggle('dark', dark)
  if (saved && saved.contrast === 'strong') root.dataset.contrast = 'strong'
  else delete root.dataset.contrast

  const vars = saved && saved.boot && saved.boot[dark ? 'dark' : 'light']
  if (!vars || typeof vars !== 'object') return
  const validValue = /^(?:#[0-9a-f]{6}|\d+(?:\.\d+)?%)$/i
  for (const key of [
    '--seed-bg',
    '--seed-fg',
    '--seed-accent',
    '--seed-action-hover',
    '--seed-action-active',
    '--seed-action-ink',
    '--seed-action-text',
    '--seed-action-tint',
    '--seed-mix-muted',
    '--seed-mix-quiet',
  ]) {
    const value = vars[key]
    if (typeof value === 'string' && validValue.test(value)) root.style.setProperty(key, value)
  }
})()
