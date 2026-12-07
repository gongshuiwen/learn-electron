import { SidebarComposeIcon } from '@/components'
import { newConversationShortcutLabel } from '@/lib'
import { platform } from '@/platform'

export function NewConversationButton({
  projectName,
  projectFocusId,
  active = false,
  hasDraft = false,
  disabled = false,
  className,
  onClick,
}: {
  projectName?: string | undefined
  projectFocusId?: string | undefined
  active?: boolean
  hasDraft?: boolean
  disabled?: boolean
  className?: string
  onClick: () => void
}) {
  const baseLabel = projectName ? `在「${projectName}」中新建对话` : '新建对话'
  const shortcut = newConversationShortcutLabel(platform.kind === 'desktop')
  const title =
    hasDraft && !active ? `继续草稿 · ${baseLabel} (${shortcut})` : `${baseLabel} (${shortcut})`
  const buttonClass = className
    ? `icon-button compose-button ${className}`
    : 'icon-button compose-button'

  return (
    <button
      type="button"
      className={buttonClass}
      aria-label={baseLabel}
      aria-current={active ? 'page' : undefined}
      data-active={active || undefined}
      data-project-focus={projectFocusId}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      <SidebarComposeIcon />
      {hasDraft && !active ? <span className="compose-draft-dot" aria-hidden="true" /> : null}
    </button>
  )
}
