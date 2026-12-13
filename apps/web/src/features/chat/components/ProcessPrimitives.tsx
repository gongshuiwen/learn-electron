import type { ReactNode, SVGProps } from 'react'
import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components'
import { cn } from '@/lib'
import type { FileMutationTool } from '../state/artifacts'
import type { FileChangeKind } from '../state/deliverables'
import { splitDisplayPath } from '../state/process'
import {
  processCollapsibleContentClass,
  processDurationClass,
  processHeaderChevronClass,
  processHeaderClass,
} from './process-styles'

type ProcessIconProps = Omit<SVGProps<SVGSVGElement>, 'viewBox' | 'fill' | 'children'>

function ProcessSvg({
  strokeWidth = 1.85,
  children,
  ...props
}: ProcessIconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  )
}

export function ProcessWorkflowIcon(props: ProcessIconProps) {
  return (
    <ProcessSvg {...props}>
      <path d="M4.5 6.5h9" />
      <path d="M8.5 12h11" />
      <path d="M6.5 17.5h8.5" />
    </ProcessSvg>
  )
}

export function ProcessThinkingIcon(props: ProcessIconProps) {
  return (
    <ProcessSvg {...props}>
      <path d="M9.6 15.8C9.3 14.65 8.7 13.85 8 13a5.2 5.2 0 1 1 8 0c-.7.85-1.3 1.65-1.6 2.8" />
      <path d="M9.75 19.25h4.5" />
    </ProcessSvg>
  )
}

export function ProcessReadIcon(props: ProcessIconProps) {
  return (
    <ProcessSvg {...props}>
      <circle cx="10.75" cy="10.75" r="5.5" />
      <path d="m19 19-4.1-4.1" />
    </ProcessSvg>
  )
}

export function ProcessCommandIcon(props: ProcessIconProps) {
  return (
    <ProcessSvg {...props}>
      <path d="m4.75 7 5 5-5 5" />
      <path d="M11.75 17h7.5" />
    </ProcessSvg>
  )
}

export function ProcessMcpIcon(props: ProcessIconProps) {
  return (
    <ProcessSvg {...props}>
      <path d="M9.5 4.75v3.75" />
      <path d="M14.5 4.75v3.75" />
      <path d="M7.5 8.5h9V11a4.5 4.5 0 0 1-9 0Z" />
      <path d="M12 15.5v3.75" />
    </ProcessSvg>
  )
}

export function ProcessNoteIcon(props: ProcessIconProps) {
  return (
    <ProcessSvg strokeWidth={1.9} {...props}>
      <circle cx="12" cy="12" r="3.75" />
    </ProcessSvg>
  )
}

export function ProcessSteerIcon(props: ProcessIconProps) {
  return (
    <ProcessSvg strokeWidth={2} {...props}>
      <path d="M6 19V11a3 3 0 0 1 3-3h9" />
      <path d="m14.5 4.5 3.5 3.5-3.5 3.5" />
    </ProcessSvg>
  )
}

export function FileActionIcon({
  action,
  className,
  'data-slot': dataSlot,
}: {
  action: FileMutationTool | FileChangeKind
  className: string
  'data-slot'?: string | undefined
}) {
  const inheritNodeTone =
    'shrink-0 group-data-[tone=active]/node:text-current group-data-[tone=warning]/node:text-current group-data-[tone=danger]/node:text-current'
  if (action === 'create_file' || action === 'added') {
    return (
      <ProcessSvg
        className={cn(inheritNodeTone, 'text-success', className)}
        strokeWidth={2}
        data-change="added"
        data-slot={dataSlot}
      >
        <path d="M12 6v12" />
        <path d="M6 12h12" />
      </ProcessSvg>
    )
  }
  if (action === 'delete_file' || action === 'deleted') {
    return (
      <ProcessSvg
        className={cn(inheritNodeTone, 'text-destructive-text', className)}
        strokeWidth={2}
        data-change="deleted"
        data-slot={dataSlot}
      >
        <path d="M6 12h12" />
      </ProcessSvg>
    )
  }
  return (
    <ProcessSvg
      className={cn(inheritNodeTone, 'text-info', className)}
      strokeWidth={2}
      data-change="modified"
      data-slot={dataSlot}
    >
      <path d="M5.25 12.6C7 8.8 10 8.8 12 12s5 3.2 6.75-.6" />
    </ProcessSvg>
  )
}

export function SmartPath({ path, className }: { path: string; className?: string }) {
  const { dir, sep, file } = splitDisplayPath(path)
  return (
    <span
      className={cn('inline-flex max-w-full min-w-0 items-baseline font-mono text-xs', className)}
      title={path}
    >
      {dir ? (
        <>
          <span className="sr-only">{path}</span>
          <span
            data-slot="smart-path-dir"
            className="min-w-0 flex-[0_1_auto] truncate text-left text-muted-foreground [direction:rtl] @max-[461px]/dlv-wrap:hidden"
            aria-hidden="true"
          >
            {dir}
          </span>
          <span
            className="shrink-0 text-muted-foreground @max-[461px]/dlv-wrap:hidden"
            aria-hidden="true"
          >
            {sep}
          </span>
        </>
      ) : null}
      <span
        data-slot="smart-path-file"
        className="max-w-full flex-none truncate text-foreground"
        aria-hidden={dir ? true : undefined}
      >
        {file}
      </span>
    </span>
  )
}

export function DiffStatsBadges({
  stats,
  truncated = false,
  className,
  announce = false,
}: {
  stats: { added: number; removed: number } | undefined
  truncated?: boolean | undefined
  className?: string | undefined
  announce?: boolean | undefined
}) {
  if (!stats || (stats.added === 0 && stats.removed === 0)) return null
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 font-mono text-xs tabular-nums',
        className,
      )}
      aria-hidden={announce ? undefined : true}
      aria-label={announce ? `新增 ${stats.added} 行，删除 ${stats.removed} 行` : undefined}
      title={truncated ? '补丁预览已截断' : undefined}
    >
      {stats.added > 0 ? (
        <span className="text-success">
          +{stats.added}
          {truncated ? '…' : ''}
        </span>
      ) : null}
      {stats.removed > 0 ? (
        <span className="text-destructive-text">
          -{stats.removed}
          {truncated ? '…' : ''}
        </span>
      ) : null}
    </span>
  )
}

export function CommandTailPreview({
  lines,
  failed = false,
  className,
}: {
  lines: readonly string[]
  failed?: boolean
  className?: string
}) {
  if (!lines.length) return null
  return (
    <div
      data-slot="process-cmd-tail"
      data-tone={failed ? 'danger' : 'neutral'}
      className={cn(
        'process-cmd-tail mt-1 min-w-0 overflow-hidden rounded-md border px-2.5 py-1.5 font-mono text-[11px] leading-[1.45]',
        failed
          ? 'border-destructive-border bg-destructive-soft text-destructive-text'
          : 'border-border bg-muted text-muted-foreground',
        className,
      )}
    >
      {lines.map((line, index) => (
        <div key={index} className="min-w-0 truncate">
          {line}
        </div>
      ))}
    </div>
  )
}

export function SteerQuoteStrip({
  text,
  delivery = 'immediate',
}: {
  text: string
  delivery?: 'immediate' | 'queued' | 'approval_override' | undefined
}) {
  const badgeLabel =
    delivery === 'approval_override'
      ? '插话改方案'
      : delivery === 'queued'
        ? '排队插话'
        : '途中插话'
  return (
    <div
      data-slot="process-steer-quote"
      className="ms-[9px] flex min-w-0 items-baseline gap-2 border-s-2 border-primary-text/50 bg-primary-soft/65 py-1 ps-3 pe-2.5 text-xs leading-[1.45] text-foreground"
    >
      <span className="inline-flex shrink-0 items-center gap-1 font-medium text-primary-text">
        <ProcessSteerIcon className="size-3 shrink-0" />
        <span>{badgeLabel}</span>
      </span>
      <span className="min-w-0 flex-1 truncate text-foreground" title={text}>
        {text}
      </span>
    </div>
  )
}

export function ProcessCollapsibleShell({
  open,
  onOpenChange,
  active,
  tone,
  icon,
  iconClassName,
  main,
  duration,
  afterHeader,
  children,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  active?: boolean | undefined
  tone?: string | undefined
  icon: ReactNode
  iconClassName: string
  main: ReactNode
  duration?: string | undefined
  afterHeader?: ReactNode
  children: ReactNode
}) {
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      data-slot="process-rail"
      className="mb-2.5 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5 last:mb-0"
      data-active={active || undefined}
    >
      <CollapsibleTrigger
        data-slot="process-header"
        className={processHeaderClass}
        data-active={active || undefined}
        data-tone={tone}
      >
        <span
          className={cn('grid size-5 shrink-0 place-items-center', iconClassName)}
          aria-hidden="true"
        >
          {icon}
        </span>
        <span data-slot="process-header-main" className="flex min-w-0 flex-1 items-baseline gap-2">
          {main}
        </span>
        <span className="ms-auto flex shrink-0 items-center gap-1.5">
          {duration ? (
            <span
              data-slot="process-duration"
              className={cn(processDurationClass, 'min-w-[2.6ch] text-end')}
            >
              {duration}
            </span>
          ) : null}
          <ChevronRight className={processHeaderChevronClass} aria-hidden="true" />
        </span>
      </CollapsibleTrigger>
      {afterHeader}
      <CollapsibleContent className={processCollapsibleContentClass}>{children}</CollapsibleContent>
    </Collapsible>
  )
}
