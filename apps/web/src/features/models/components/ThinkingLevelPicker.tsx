import { useRef, useState } from 'react'
import { Brain } from 'lucide-react'
import type { ThinkingLevel } from '@/api'
import {
  ComposerTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  useComposerPopoverAnchor,
} from '@/components'
import { thinkingLevelMeta } from '../thinking'

type ThinkingLevelPickerProps = {
  levels: readonly ThinkingLevel[]
  value: ThinkingLevel
  disabled: boolean
  disabledReason?: string | undefined
  placement?: 'up' | 'down'
  hideChevron?: boolean
  onChange: (level: ThinkingLevel) => void
}

export function ThinkingLevelPicker({
  levels,
  value,
  disabled,
  disabledReason,
  placement = 'up',
  hideChevron = false,
  onChange,
}: ThinkingLevelPickerProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const anchor = useComposerPopoverAnchor(triggerRef)

  if (levels.length <= 1) return null

  const meta = thinkingLevelMeta[value]
  const label = `思考等级：${meta.label}`
  const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label

  return (
    <div className="shrink-0">
      <DropdownMenu
        open={open}
        onOpenChange={(next) => {
          if (disabled && next) return
          setOpen(next)
        }}
      >
        <DropdownMenuTrigger
          render={
            <ComposerTrigger
              ref={triggerRef}
              className="gap-1 @max-[521px]/chat-primary:gap-1 @max-[521px]/chat-primary:px-[7px] @max-[521px]/chat-primary:text-xs"
              chevronClassName="@max-[521px]/chat-primary:hidden"
              tone={value === 'off' ? 'muted' : 'default'}
              open={open}
              showChevron={!hideChevron}
              data-off={value === 'off' || undefined}
              aria-label="选择思考等级"
              aria-description={title}
              aria-disabled={disabled}
              tabIndex={disabled ? -1 : 0}
              title={title}
            />
          }
        >
          <Brain
            className="size-4 shrink-0 text-muted-foreground group-data-[off=true]/composer-trigger:text-muted-foreground group-aria-[disabled=true]/composer-trigger:text-muted-foreground"
            aria-hidden="true"
          />
          <span>{meta.shortLabel}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          anchor={anchor}
          side={placement === 'down' ? 'bottom' : 'top'}
          align="start"
          sideOffset={8}
          collisionPadding={8}
          aria-label="思考等级"
          className="thin-scroll max-h-[min(280px,var(--available-height))] w-[min(204px,calc(100vw-16px))] p-1.5"
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel className="px-2 pt-1 pb-1.5">思考等级</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={value}
              onValueChange={(next) => {
                if (!disabled) onChange(next as ThinkingLevel)
              }}
            >
              {levels.map((level) => {
                const item = thinkingLevelMeta[level]
                return (
                  <DropdownMenuRadioItem
                    key={level}
                    value={level}
                    closeOnClick
                    disabled={disabled}
                    className="group min-h-[34px] px-2.5 aria-checked:bg-primary-soft aria-checked:focus:bg-primary-soft aria-checked:data-[highlighted]:bg-primary-soft"
                  >
                    <span className="min-w-0 flex-1 truncate group-aria-checked:font-semibold">
                      {item.label}
                    </span>
                    <span
                      data-slot="thinking-picker-hint"
                      className="shrink-0 text-xs text-muted-foreground"
                    >
                      {item.hint}
                    </span>
                  </DropdownMenuRadioItem>
                )
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
