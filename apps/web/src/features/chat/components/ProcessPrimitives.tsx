import type { ReactNode, SVGProps } from 'react'
import { ChevronRight } from 'lucide-react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DiffStatsBadges,
  FileActionIcon,
  ProcessCommandIcon,
  ProcessMcpIcon,
  SmartPath,
} from '@/components'
import { cn } from '@/lib'
import {
  processCollapsibleContentClass,
  processDurationClass,
  processHeaderChevronClass,
  processHeaderClass,
} from './process-styles'

export { DiffStatsBadges, FileActionIcon, ProcessCommandIcon, ProcessMcpIcon, SmartPath }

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

export function ProcessSteerIcon(props: ProcessIconProps) {
  return (
    <ProcessSvg strokeWidth={2} {...props}>
      <path d="M6 19V11a3 3 0 0 1 3-3h9" />
      <path d="m14.5 4.5 3.5 3.5-3.5 3.5" />
    </ProcessSvg>
  )
}

export function ProcessCollapsibleShell({
  open,
  onOpenChange,
  active,
  icon,
  iconClassName,
  main,
  duration,
  children,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  active?: boolean | undefined
  icon: ReactNode
  iconClassName: string
  main: ReactNode
  duration?: string | undefined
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
      <CollapsibleContent className={processCollapsibleContentClass}>{children}</CollapsibleContent>
    </Collapsible>
  )
}
