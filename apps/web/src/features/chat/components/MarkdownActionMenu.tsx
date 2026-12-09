import type { ReactNode } from 'react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components'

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
  buttonClassName,
  items,
  disabled = false,
}: {
  label: string
  title?: string | undefined
  icon: ReactNode
  buttonClassName?: string | undefined
  items: readonly MarkdownActionMenuItem[]
  disabled?: boolean | undefined
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <button
            type="button"
            className={buttonClassName ? `icon-button ${buttonClassName}` : 'icon-button'}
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
