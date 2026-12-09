import type { ComponentProps } from 'react'
import { cn } from '@/lib'

export type StatusDotKind = 'ok' | 'warn' | 'running' | 'pending' | 'muted'
type InlineStatusKind = 'neutral' | 'pending' | 'success' | 'error'
type InlineBannerKind = 'neutral' | 'info' | 'warn'

export function StatusDot({
  kind = 'ok',
  className,
  ...props
}: ComponentProps<'span'> & { kind?: StatusDotKind | undefined }) {
  return (
    <span
      className={cn('ui-status-dot', className)}
      data-kind={kind}
      aria-hidden="true"
      {...props}
    />
  )
}

export function InlineStatus({
  kind = 'neutral',
  role,
  className,
  ...props
}: ComponentProps<'p'> & { kind?: InlineStatusKind | undefined }) {
  return (
    <p
      role={role ?? (kind === 'error' ? 'alert' : 'status')}
      data-kind={kind}
      className={cn('ui-inline-status', className)}
      {...props}
    />
  )
}

export function InlineBanner({
  kind = 'neutral',
  flush,
  role = 'status',
  className,
  ...props
}: ComponentProps<'p'> & {
  kind?: InlineBannerKind | undefined
  flush?: boolean | undefined
}) {
  return (
    <p
      role={role}
      data-kind={kind}
      data-flush={flush ? 'true' : undefined}
      className={cn('ui-inline-banner', className)}
      {...props}
    />
  )
}
