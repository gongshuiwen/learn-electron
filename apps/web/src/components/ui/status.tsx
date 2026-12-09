import type { ComponentProps } from 'react'
import { cva } from 'class-variance-authority'
import { cn } from '@/lib'

export type StatusDotKind = 'ok' | 'warn' | 'running' | 'pending' | 'muted'
type InlineStatusKind = 'neutral' | 'pending' | 'success' | 'error'
type InlineBannerKind = 'neutral' | 'info' | 'warn'

const statusDotVariants = cva('size-1.5 shrink-0 rounded-full', {
  variants: {
    kind: {
      ok: 'bg-success',
      warn: 'bg-warning',
      running: 'bg-action-text motion-safe:animate-status-pulse',
      pending: 'bg-action-text motion-safe:animate-status-pulse',
      muted: 'bg-strong-line',
    },
  },
  defaultVariants: { kind: 'ok' },
})

const inlineStatusVariants = cva('flex items-start gap-1.5 text-xs leading-5 wrap-anywhere', {
  variants: {
    kind: {
      neutral: 'text-muted',
      pending: 'text-muted',
      success: 'text-success',
      error: 'text-danger-text',
    },
  },
  defaultVariants: { kind: 'neutral' },
})

const inlineBannerVariants = cva(
  'rounded-lg border px-3 py-2 text-sm leading-5 text-ink wrap-anywhere [&_code]:rounded-2xs [&_code]:bg-surface [&_code]:px-1 [&_code]:py-px [&_code]:font-mono [&_code]:text-xs [&_code]:text-ink',
  {
    variants: {
      kind: {
        neutral: 'border-line bg-soft',
        info: 'border-info-subtle-border bg-info-subtle',
        warn: 'border-warning-subtle-border bg-warning-subtle',
      },
      flush: {
        true: 'mx-0 mt-0',
        false: 'mx-5 mt-3 max-[680px]:mx-3.5',
      },
    },
    defaultVariants: { kind: 'neutral', flush: false },
  },
)

export function StatusDot({
  kind = 'ok',
  className,
  ...props
}: ComponentProps<'span'> & { kind?: StatusDotKind | undefined }) {
  return (
    <span
      data-slot="status-dot"
      className={cn(statusDotVariants({ kind }), className)}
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
      data-slot="inline-status"
      role={role ?? (kind === 'error' ? 'alert' : 'status')}
      data-kind={kind}
      className={cn(inlineStatusVariants({ kind }), className)}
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
      data-slot="inline-banner"
      role={role}
      data-kind={kind}
      data-flush={flush ? 'true' : undefined}
      className={cn(inlineBannerVariants({ kind, flush: Boolean(flush) }), className)}
      {...props}
    />
  )
}
