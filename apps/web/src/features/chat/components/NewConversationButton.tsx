import type { ComponentProps } from 'react'
import { Button, SidebarComposeIcon } from '@/components'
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

  const content = (
    <>
      <SidebarComposeIcon />
      {hasDraft && !active ? (
        <span
          className={cn(
            'pointer-events-none absolute size-[5px] rounded-full bg-primary-text',
            variant === 'rail' ? 'top-[3px] end-[3px] ring-[1.5px] ring-sidebar' : 'top-1 end-1',
          )}
          aria-hidden="true"
        />
      ) : null}
    </>
  )

  if (variant === 'header') {
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        className={cn(
          'header-new-chat relative text-muted-foreground data-[active=true]:bg-selected data-[active=true]:text-foreground data-[active=true]:enabled:hover:bg-selected data-[active=true]:enabled:hover:text-foreground',
          className,
        )}
        aria-label={baseLabel}
        aria-current={active ? 'page' : undefined}
        data-active={active || undefined}
        title={resolvedTitle}
        disabled={disabled}
        onClick={onClick}
        {...props}
      >
        {content}
      </Button>
    )
  }

  return (
    <button
      type="button"
      className={cn(
        railButtonBaseClass,
        'border-input text-primary-text not-disabled:hover:text-primary-text forced-colors:border-[ButtonText]',
        active
          ? 'bg-primary-soft not-disabled:hover:bg-primary-soft'
          : 'not-disabled:hover:bg-accent',
        className,
      )}
      aria-label={baseLabel}
      aria-current={active ? 'page' : undefined}
      data-active={active || undefined}
      title={resolvedTitle}
      disabled={disabled}
      onClick={onClick}
      {...props}
    >
      {content}
    </button>
  )
}
