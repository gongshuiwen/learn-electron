import type { ComponentProps } from 'react'
import { cva } from 'class-variance-authority'
import { cn } from '@/lib'
import { Alert } from '../ui/alert'
import { Badge } from '../ui/badge'

export type StatusDotKind = 'ok' | 'warn' | 'active' | 'danger' | 'running' | 'pending' | 'muted'
export type StatusBadgeTone = 'neutral' | 'active' | 'warning' | 'success' | 'danger'
type InlineStatusKind = 'neutral' | 'pending' | 'success' | 'error'
type InlineBannerKind = 'neutral' | 'info' | 'warn' | 'error'

const statusDotVariants = cva('size-1.5 shrink-0 rounded-full', {
  variants: {
    kind: {
      ok: 'bg-success',
      warn: 'bg-warning',
      active: 'bg-primary-text',
      danger: 'bg-destructive-text',
      running: 'bg-primary-text motion-safe:animate-status-pulse',
      pending: 'bg-primary-text motion-safe:animate-status-pulse',
      muted: 'bg-input',
    },
    pulse: {
      true: 'motion-safe:animate-status-pulse',
      false: '',
    },
  },
  defaultVariants: { kind: 'ok', pulse: false },
})

const inlineStatusVariants = cva('flex items-start gap-1.5 text-xs leading-5 wrap-anywhere', {
  variants: {
    kind: {
      neutral: 'text-muted-foreground',
      pending: 'text-muted-foreground',
      success: 'text-success',
      error: 'text-destructive-text',
    },
  },
  defaultVariants: { kind: 'neutral' },
})

const inlineBannerVariants = cva(
  'px-3 py-2 text-sm leading-5 text-foreground wrap-anywhere *:[svg]:row-span-1 [&_code]:rounded-sm [&_code]:bg-card [&_code]:px-1 [&_code]:py-px [&_code]:font-mono [&_code]:text-xs [&_code]:text-foreground',
  {
    variants: {
      kind: {
        neutral: 'border-border bg-secondary',
        info: 'border-info-border bg-info-soft',
        warn: 'border-warning-border bg-warning-soft *:[svg]:text-warning-text',
        error: 'border-destructive-border bg-destructive-soft text-destructive-text',
      },
      layout: {
        inset: 'mx-5 mt-3 w-auto max-[680px]:mx-3.5',
        flush: 'mx-0 mt-0',
        strip: 'mx-0 mt-0 rounded-none border-0 border-b',
      },
    },
    defaultVariants: { kind: 'neutral', layout: 'inset' },
  },
)

const statusBadgeVariants = cva('border-0', {
  variants: {
    tone: {
      neutral: 'bg-accent text-muted-foreground',
      active: 'bg-primary-soft text-primary-text',
      warning: 'bg-warning-soft text-warning-text',
      success: 'bg-success-soft text-success',
      danger: 'bg-destructive-soft text-destructive-text',
    },
    compact: {
      true: 'h-auto rounded-sm px-1.5 py-0.5 leading-4',
      false: '',
    },
  },
  defaultVariants: { tone: 'neutral', compact: false },
})

export function StatusBadge({
  tone = 'neutral',
  compact = false,
  className,
  ...props
}: Omit<ComponentProps<typeof Badge>, 'variant'> & {
  tone?: StatusBadgeTone | undefined
  compact?: boolean | undefined
}) {
  return (
    <Badge
      variant="secondary"
      data-tone={tone}
      className={cn(statusBadgeVariants({ tone, compact }), className)}
      {...props}
    />
  )
}

export function StatusDot({
  kind = 'ok',
  pulse = false,
  className,
  ...props
}: ComponentProps<'span'> & {
  kind?: StatusDotKind | undefined
  pulse?: boolean | undefined
}) {
  return (
    <span
      data-slot="status-dot"
      className={cn(statusDotVariants({ kind, pulse }), className)}
      data-kind={kind}
      data-pulse={pulse || undefined}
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
  strip,
  role,
  className,
  ...props
}: ComponentProps<'div'> & {
  kind?: InlineBannerKind | undefined
  flush?: boolean | undefined
  strip?: boolean | undefined
}) {
  const layout = strip ? 'strip' : flush ? 'flush' : 'inset'
  return (
    <Alert
      data-slot="inline-banner"
      role={role ?? (kind === 'error' ? 'alert' : 'status')}
      data-kind={kind}
      data-layout={layout}
      className={cn(inlineBannerVariants({ kind, layout }), className)}
      {...props}
    />
  )
}
