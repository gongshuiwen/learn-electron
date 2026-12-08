import { useEffect, useState, type ReactNode, type SVGProps } from 'react'
import type { FileMutationTool } from '../state/artifacts'
import type { FileChangeKind } from '../state/deliverables'
import { splitDisplayPath } from '../state/process'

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

export function FileActionIcon({
  action,
  className,
}: {
  action: FileMutationTool | FileChangeKind
  className: string
}) {
  if (action === 'create_file' || action === 'added') {
    return (
      <ProcessSvg className={className} strokeWidth={2} data-change="added">
        <path d="M12 6v12" />
        <path d="M6 12h12" />
      </ProcessSvg>
    )
  }
  if (action === 'delete_file' || action === 'deleted') {
    return (
      <ProcessSvg className={className} strokeWidth={2} data-change="deleted">
        <path d="M6 12h12" />
      </ProcessSvg>
    )
  }
  return (
    <ProcessSvg className={className} strokeWidth={2} data-change="modified">
      <path d="M5.25 12.6C7 8.8 10 8.8 12 12s5 3.2 6.75-.6" />
    </ProcessSvg>
  )
}

export function SmartPath({ path, className }: { path: string; className?: string }) {
  const { dir, sep, file } = splitDisplayPath(path)
  return (
    <span
      className={className ? `process-smart-path ${className}` : 'process-smart-path'}
      title={path}
    >
      {dir ? (
        <>
          <span className="sr-only">{path}</span>
          <span className="process-smart-path-dir" aria-hidden="true">
            {dir}
          </span>
          <span className="process-smart-path-sep" aria-hidden="true">
            {sep}
          </span>
        </>
      ) : null}
      <span className="process-smart-path-file" aria-hidden={dir ? true : undefined}>
        {file}
      </span>
    </span>
  )
}

export function DiffStatsBadges({
  stats,
  truncated = false,
}: {
  stats: { added: number; removed: number } | undefined
  truncated?: boolean
}) {
  if (!stats || (stats.added === 0 && stats.removed === 0)) return null
  return (
    <span
      className="process-chip-stats"
      aria-hidden="true"
      title={truncated ? '补丁预览已截断' : undefined}
    >
      {stats.added > 0 ? (
        <span className="process-stat-add">
          +{stats.added}
          {truncated ? '…' : ''}
        </span>
      ) : null}
      {stats.removed > 0 ? (
        <span className="process-stat-del">
          -{stats.removed}
          {truncated ? '…' : ''}
        </span>
      ) : null}
    </span>
  )
}

function useDisclosureMounted(open: boolean): boolean {
  const [state, setState] = useState({ open, closing: false })

  if (state.open !== open) {
    setState({ open, closing: !open })
  }

  useEffect(() => {
    if (!state.closing) return
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(
      () => {
        setState((current) => (current.closing ? { ...current, closing: false } : current))
      },
      reducedMotion ? 0 : 210,
    )
    return () => window.clearTimeout(timer)
  }, [state.closing])

  return open || state.closing
}

export function CollapsibleDisclosure({ open, children }: { open: boolean; children: ReactNode }) {
  if (!useDisclosureMounted(open)) return null
  return (
    <div
      className="process-disclosure"
      data-open={open}
      aria-hidden={!open || undefined}
      inert={!open}
    >
      <div className="process-disclosure-inner">{children}</div>
    </div>
  )
}
