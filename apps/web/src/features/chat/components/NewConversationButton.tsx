import type { ButtonHTMLAttributes } from 'react'
import { SidebarComposeIcon } from '@/components'
import { newConversationShortcutLabel } from '@/lib'
import { platform } from '@/platform'

type TooltipEvents = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'onMouseEnter' | 'onMouseLeave' | 'onFocus' | 'onBlur'
>

export function NewConversationButton({
  variant = 'header',
  projectName,
  active = false,
  hasDraft = false,
  disabled = false,
  title,
  onClick,
  ...tooltipEvents
}: TooltipEvents & {
  variant?: 'header' | 'rail'
  projectName?: string | undefined
  active?: boolean
  hasDraft?: boolean
  disabled?: boolean
  title?: string | null | undefined
  onClick: () => void
}) {
  const baseLabel = projectName ? `在「${projectName}」中新建对话` : '新建对话'
  const shortcut = newConversationShortcutLabel(platform.kind === 'desktop')
  const resolvedTitle =
    title === null
      ? undefined
      : (title ??
        (hasDraft && !active
          ? `继续草稿 · ${baseLabel} (${shortcut})`
          : `${baseLabel} (${shortcut})`))
  const baseClass =
    variant === 'rail'
      ? 'workspace-rail-btn workspace-rail-compose compose-button'
      : 'icon-button compose-button header-new-chat'

  return (
    <button
      type="button"
      className={baseClass}
      aria-label={baseLabel}
      aria-current={active ? 'page' : undefined}
      data-active={active || undefined}
      title={resolvedTitle}
      disabled={disabled}
      onClick={onClick}
      {...tooltipEvents}
    >
      <SidebarComposeIcon />
      {hasDraft && !active ? <span className="compose-draft-dot" aria-hidden="true" /> : null}
    </button>
  )
}
