import type { ComponentProps } from 'react'
import { iconButtonVariants, SidebarComposeIcon } from '@/components'
import { cn, newConversationShortcutLabel } from '@/lib'
import { platform } from '@/platform'
import { railButtonBaseClass } from './rail-styles'

export function NewConversationButton({
  variant = 'header',
  projectName,
  active = false,
  hasDraft = false,
  disabled = false,
  title,
  className,
  onClick,
  ...props
}: Omit<ComponentProps<'button'>, 'title' | 'type' | 'onClick'> & {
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
      ? cn(
          railButtonBaseClass,
          'border-action-text/22 bg-action-text/8 text-action-text not-disabled:hover:border-action-text/34 not-disabled:hover:bg-action-soft-hover not-disabled:hover:text-action-text not-disabled:active:border-action-text/42 not-disabled:active:bg-action-soft-active data-[active=true]:border-action-border data-[active=true]:bg-action-soft data-[active=true]:shadow-xs',
        )
      : cn(
          iconButtonVariants({ size: 'md' }),
          'header-new-chat relative max-[560px]:size-9 data-[active=true]:bg-action-soft data-[active=true]:text-action-text data-[active=true]:enabled:hover:bg-action-soft-hover data-[active=true]:enabled:hover:text-action-text',
        )

  return (
    <button
      type="button"
      className={cn(baseClass, className)}
      aria-label={baseLabel}
      aria-current={active ? 'page' : undefined}
      data-active={active || undefined}
      title={resolvedTitle}
      disabled={disabled}
      onClick={onClick}
      {...props}
    >
      <SidebarComposeIcon />
      {hasDraft && !active ? (
        <span
          className={cn(
            'pointer-events-none absolute size-[5px] rounded-full bg-action-text',
            variant === 'rail' ? 'top-[3px] end-[3px] ring-[1.5px] ring-rail' : 'top-1 end-1',
          )}
          aria-hidden="true"
        />
      ) : null}
    </button>
  )
}
