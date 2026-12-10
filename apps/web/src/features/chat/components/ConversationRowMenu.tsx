import { useState } from 'react'
import type { Conversation } from '@/api'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  iconButtonVariants,
  SidebarMoreIcon,
} from '@/components'
import { cn } from '@/lib'
import { ConversationMenuItems } from './ConversationMenuItems'

export function ConversationRowMenu({
  conversation,
  disabled,
  deleteDisabled,
  deleteDisabledReason,
  onOpenChange,
  onRename,
  onTogglePin,
  onDelete,
}: {
  conversation: Conversation
  disabled: boolean
  deleteDisabled: boolean
  deleteDisabledReason?: string | undefined
  onOpenChange: (open: boolean) => void
  onRename: () => void
  onTogglePin: () => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        onOpenChange(next)
      }}
    >
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <button
            type="button"
            className={cn(
              iconButtonVariants({ variant: 'sidebar', size: 'sidebar' }),
              'conversation-row-menu-trigger transition-[opacity,background-color,color] enabled:hover:bg-foreground/8 enabled:active:bg-foreground/[12.5%]',
            )}
            aria-label={`更多操作：${conversation.title}`}
            title="更多操作"
            disabled={disabled}
          />
        }
      >
        <SidebarMoreIcon />
      </DropdownMenuTrigger>
      <ConversationMenuItems
        title={conversation.title}
        pinned={Boolean(conversation.pinned)}
        disabled={disabled}
        deleteDisabled={deleteDisabled}
        deleteDisabledReason={deleteDisabledReason}
        onRename={onRename}
        onTogglePin={onTogglePin}
        onDelete={onDelete}
      />
    </DropdownMenu>
  )
}
