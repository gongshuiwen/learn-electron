import type { ReactNode } from 'react'
import { cn } from '@/lib'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../ui/empty'

export function EmptyState({
  variant = 'box',
  compact,
  icon,
  title,
  hint,
  action,
  role,
  className,
}: {
  variant?: 'box' | 'pane' | 'inline' | undefined
  compact?: boolean | undefined
  icon?: ReactNode | undefined
  title?: ReactNode | undefined
  hint?: ReactNode | undefined
  action?: ReactNode | undefined
  role?: 'status' | 'alert' | undefined
  className?: string | undefined
}) {
  if (variant === 'inline') {
    return (
      <p
        data-slot="empty-state"
        className={cn(
          'text-center text-sm text-muted-foreground',
          compact ? 'px-0 py-6' : 'px-3 py-8',
          className,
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
    <Empty
      data-slot="empty-state"
      data-compact={isBox && compact ? 'true' : undefined}
      className={cn(
        isBox
          ? 'gap-2.5 border border-solid border-border bg-card'
          : 'min-h-0 flex-1 gap-2.5 px-5 py-10 text-muted-foreground',
        isBox && (compact ? 'gap-2 px-4 py-6' : 'px-5 py-7'),
        className,
      )}
    >
      <EmptyHeader className={cn(isBox && compact && 'max-w-[320px]')}>
        {icon ? (
          <EmptyMedia variant="icon" className="mb-0 text-muted-foreground">
            {icon}
          </EmptyMedia>
        ) : null}
        {title ? (
          <EmptyTitle
            role={role}
            className={cn(isBox ? (compact ? 'text-sm' : 'text-body') : 'font-normal')}
          >
            {title}
          </EmptyTitle>
        ) : null}
        {hint ? (
          <EmptyDescription role={!title ? role : undefined} className="text-xs leading-5">
            {hint}
          </EmptyDescription>
        ) : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  )
}
