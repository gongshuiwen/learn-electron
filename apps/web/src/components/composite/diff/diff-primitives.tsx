import { Fragment, type ReactNode, type SVGProps } from 'react'
import { cn, splitDisplayPath } from '@/lib'

type ArtifactIconProps = Omit<SVGProps<SVGSVGElement>, 'viewBox' | 'fill' | 'children'>

function ArtifactSvg({
  strokeWidth = 1.85,
  children,
  ...props
}: ArtifactIconProps & { children: ReactNode }) {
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

export function ProcessCommandIcon(props: ArtifactIconProps) {
  return (
    <ArtifactSvg {...props}>
      <path d="m4.75 7 5 5-5 5" />
      <path d="M11.75 17h7.5" />
    </ArtifactSvg>
  )
}

export function ProcessMcpIcon(props: ArtifactIconProps) {
  return (
    <ArtifactSvg {...props}>
      <path d="M9.5 4.75v3.75" />
      <path d="M14.5 4.75v3.75" />
      <path d="M7.5 8.5h9V11a4.5 4.5 0 0 1-9 0Z" />
      <path d="M12 15.5v3.75" />
    </ArtifactSvg>
  )
}

export function FileActionIcon({
  action,
  className,
  'data-slot': dataSlot,
}: {
  action: 'edit_file' | 'create_file' | 'delete_file' | 'added' | 'modified' | 'deleted'
  className: string
  'data-slot'?: string | undefined
}) {
  const inheritNodeTone =
    'shrink-0 group-data-[tone=active]/node:text-current group-data-[tone=warning]/node:text-current group-data-[tone=danger]/node:text-current'
  if (action === 'create_file' || action === 'added') {
    return (
      <ArtifactSvg
        className={cn(inheritNodeTone, 'text-success', className)}
        strokeWidth={2}
        data-change="added"
        data-slot={dataSlot}
      >
        <path d="M12 6v12" />
        <path d="M6 12h12" />
      </ArtifactSvg>
    )
  }
  if (action === 'delete_file' || action === 'deleted') {
    return (
      <ArtifactSvg
        className={cn(inheritNodeTone, 'text-destructive-text', className)}
        strokeWidth={2}
        data-change="deleted"
        data-slot={dataSlot}
      >
        <path d="M6 12h12" />
      </ArtifactSvg>
    )
  }
  return (
    <ArtifactSvg
      className={cn(inheritNodeTone, 'text-info', className)}
      strokeWidth={2}
      data-change="modified"
      data-slot={dataSlot}
    >
      <path d="M5.25 12.6C7 8.8 10 8.8 12 12s5 3.2 6.75-.6" />
    </ArtifactSvg>
  )
}

export function ProjectPath({ path, className }: { path: string; className?: string }) {
  const parts = path.split(/(?<=[/\\])/u)
  return (
    <code className={className}>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 ? <wbr /> : null}
        </Fragment>
      ))}
    </code>
  )
}

export function SmartPath({ path, className }: { path: string; className?: string | undefined }) {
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
            <bdi dir="ltr">{dir}</bdi>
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
        className={cn(
          'flex-none truncate text-foreground',
          dir ? 'max-w-[calc(100%-1ch)] @max-[461px]/dlv-wrap:max-w-full' : 'max-w-full',
        )}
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
