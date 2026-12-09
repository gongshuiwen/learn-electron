export const processDurationClass = 'shrink-0 font-mono text-xs text-quiet tabular-nums'

export function processChipStatusClass(
  tone?: 'neutral' | 'active' | 'warning' | 'success' | 'danger',
): string {
  const toneClass =
    tone === 'active'
      ? 'bg-action-soft text-action-text'
      : tone === 'warning'
        ? 'bg-warning-soft text-warning-text'
        : tone === 'success'
          ? 'bg-success-soft text-success'
          : tone === 'danger'
            ? 'bg-danger-soft text-danger-text'
            : 'bg-soft text-muted'
  return `inline-flex shrink-0 items-center gap-1 rounded-2xs px-1.5 py-0.5 text-xs leading-4 font-medium ${toneClass}`
}
