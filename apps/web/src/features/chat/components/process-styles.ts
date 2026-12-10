export const processDurationClass = 'shrink-0 font-mono text-xs text-muted-foreground tabular-nums'

export function processChipStatusClass(
  tone?: 'neutral' | 'active' | 'warning' | 'success' | 'danger',
): string {
  const toneClass =
    tone === 'active'
      ? 'bg-primary-soft text-primary-text'
      : tone === 'warning'
        ? 'bg-warning-soft text-warning-text'
        : tone === 'success'
          ? 'bg-success-soft text-success'
          : tone === 'danger'
            ? 'bg-destructive-soft text-destructive-text'
            : 'bg-accent text-muted-foreground'
  return `inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs leading-4 font-medium ${toneClass}`
}
