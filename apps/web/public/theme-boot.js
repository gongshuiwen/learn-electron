;(() => {
  const doc = globalThis.document
  if (!doc) return
  let mode = 'system'
  let palette = 'default'
  try {
    if (!globalThis.electronAPI) {
      const saved = globalThis.localStorage?.getItem('ashore.theme')
      if (saved === 'light' || saved === 'dark') mode = saved
    }
    if (globalThis.localStorage?.getItem('ashore.palette') === 'brand') palette = 'brand'
  } catch {
    // Ignore storage access errors in restricted browsing contexts.
  }
  const dark =
    mode === 'dark' ||
    (mode === 'system' && Boolean(globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches))
  doc.documentElement.classList.toggle('dark', dark)
  if (palette === 'brand') doc.documentElement.dataset.palette = 'brand'
  else delete doc.documentElement.dataset.palette
})()
