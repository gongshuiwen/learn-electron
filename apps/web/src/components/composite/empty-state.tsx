import type { ReactNode } from 'react'
import { cn } from '@/lib'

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
        data-slot="empty-state"
        className={cn(
          'text-center text-sm text-muted-foreground',
          compact ? 'px-0 py-6' : 'px-3 py-8',
        )}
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
      data-slot="empty-state"
      className={cn(
        isBox
          ? 'grid place-items-center rounded-xl border border-border bg-card text-center [&>svg]:size-[22px] [&>svg]:text-muted-foreground'
          : 'grid min-h-0 flex-1 place-content-center justify-items-center gap-2.5 px-5 py-10 text-center text-muted-foreground [&>svg]:size-[22px] [&>svg]:text-muted-foreground',
        isBox && (compact ? 'gap-2 px-4 py-6' : 'gap-2.5 px-5 py-7'),
      )}
      data-compact={isBox && compact ? 'true' : undefined}
    >
      {icon}
      {title ? (
        <p
          className={
            isBox ? cn('font-medium text-foreground', compact ? 'text-sm' : 'text-body') : undefined
          }
          role={role}
        >
          {title}
        </p>
      ) : null}
      {hint ? (
        <p
          className={cn(
            'text-xs leading-5 text-muted-foreground',
            isBox && compact ? 'max-w-[320px]' : 'max-w-[360px]',
          )}
        >
          {hint}
        </p>
      ) : null}
      {action}
    </div>
  )
}
