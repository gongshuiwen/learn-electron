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
    <div className="project-agent-start">
      {scopePicker ?? (
        <div className="project-agent-start-badge">
          {badge ? (
            <span
              className="project-badge project-badge-xs"
              data-hue={badge.hue}
              aria-hidden="true"
            >
              {badge.abbr}
            </span>
          ) : (
            <FolderOpen className="project-agent-start-folder" aria-hidden="true" />
          )}
          <span className="project-agent-start-name">{projectName}</span>
        </div>
      )}
      <h2>你想在项目里做什么？</h2>
    </div>
  )
}
