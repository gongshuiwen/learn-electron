import { Fragment, type ReactNode } from 'react'
import { FolderOpen } from 'lucide-react'
import type { ResolvedProjectBadge } from '../state/project-badges'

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

export function ProjectAgentStart({
  projectName,
  badge,
  scopePicker,
}: {
  projectName: string
  badge?: ResolvedProjectBadge | undefined
  scopePicker?: ReactNode
}) {
  return (
    <div className="project-agent-start grid justify-items-center gap-2 text-center">
      {scopePicker ?? (
        <div className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs leading-4 font-medium text-muted-foreground">
          {badge ? (
            <span
              className="project-badge project-badge-xs"
              data-hue={badge.hue}
              aria-hidden="true"
            >
              {badge.abbr}
            </span>
          ) : (
            <FolderOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          <span className="min-w-0 truncate">{projectName}</span>
        </div>
      )}
      <h2 className="text-[clamp(1.25rem,0.95rem+0.9vw,1.5625rem)] leading-[1.35] font-semibold tracking-[-0.015em]">
        你想在项目里做什么？
      </h2>
    </div>
  )
}
