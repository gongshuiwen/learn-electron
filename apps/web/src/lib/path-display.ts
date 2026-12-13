export function pathBaseName(value: string): string {
  const parts = value.split(/[/\\]/u).filter(Boolean)
  return parts.at(-1) ?? value
}

export function splitDisplayPath(value: string): { dir: string; sep: string; file: string } {
  const trimmed = value.length > 1 ? value.replace(/[/\\]+$/u, '') : value
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (idx <= 0) return { dir: '', sep: '', file: value }
  return {
    dir: trimmed.slice(0, idx),
    sep: trimmed[idx]!,
    file: trimmed.slice(idx + 1) + value.slice(trimmed.length),
  }
}
