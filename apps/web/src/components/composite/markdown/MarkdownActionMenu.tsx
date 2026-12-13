import type { ReactNode } from 'react'
import { cn } from '@/lib'
import { Button } from '../../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu'

export type MarkdownActionMenuItem = {
  id: string
  label: string
  disabled?: boolean
  onSelect: () => void | Promise<void>
}

export function MarkdownActionMenu({
  label,
  title,
  icon,
  size = 'xs',
  buttonClassName,
  items,
  disabled = false,
}: {
  label: string
  title?: string | undefined
  icon: ReactNode
  size?: 'sm' | 'xs' | undefined
  buttonClassName?: string | undefined
  items: readonly MarkdownActionMenuItem[]
  disabled?: boolean | undefined
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <Button
            variant="ghost"
            size={size === 'sm' ? 'icon-sm' : 'icon-xs'}
            className={cn('text-muted-foreground', buttonClassName)}
            aria-label={label}
            title={title ?? label}
            disabled={disabled}
          />
        }
      >
        {icon}
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={label} align="end" sideOffset={4} className="min-w-[148px]">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.id}
            disabled={item.disabled}
            onClick={() => void item.onSelect()}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
