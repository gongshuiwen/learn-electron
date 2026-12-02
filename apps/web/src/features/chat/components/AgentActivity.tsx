import { Fragment } from 'react'
import { FolderOpen } from 'lucide-react'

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

export function ProjectAgentStart({ projectName }: { projectName: string }) {
  return (
    <div className="project-agent-start">
      <div className="project-agent-start-icon">
        <FolderOpen aria-hidden="true" />
      </div>
      <h2>你想在项目里做什么？</h2>
      <p className="project-agent-start-name">{projectName}</p>
    </div>
  )
}
