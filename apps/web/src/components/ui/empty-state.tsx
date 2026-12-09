import type { ReactNode } from 'react'

export function EmptyState({
  variant = 'box',
  compact,
  icon,
  title,
  hint,
  action,
  role,
}: {
  variant?: 'box' | 'pane' | 'inline' | undefined
  compact?: boolean | undefined
  icon?: ReactNode | undefined
  title?: ReactNode | undefined
  hint?: ReactNode | undefined
  action?: ReactNode | undefined
  role?: 'status' | 'alert' | undefined
}) {
  if (variant === 'inline') {
    return (
      <p
        className="ui-empty-inline"
        data-compact={compact ? 'true' : undefined}
        role={role ?? 'status'}
      >
        {title ?? hint}
      </p>
    )
  }

  const isBox = variant === 'box'
  return (
    <div
      className={isBox ? 'ui-empty-box' : 'ui-empty-pane'}
      data-compact={isBox && compact ? 'true' : undefined}
    >
      {icon}
      {title ? (
        <p className={isBox ? 'ui-empty-title' : undefined} role={role}>
          {title}
        </p>
      ) : null}
      {hint ? <p className="ui-empty-hint">{hint}</p> : null}
      {action}
    </div>
  )
}
