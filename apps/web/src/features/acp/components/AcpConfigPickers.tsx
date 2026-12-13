import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react'
import { Brain, SlidersHorizontal } from 'lucide-react'
import type { AcpConfigOption, AcpConfigOptionChoice } from '@/api'
import {
  ComposerTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Separator,
  useComposerPopoverAnchor,
} from '@/components'
import { cn } from '@/lib'

type AcpConfigPickersProps = {
  options: readonly AcpConfigOption[]
  disabled: boolean
  disabledReason?: string | undefined
  placement?: 'up' | 'down'
  onChange: (configId: string, value: string) => void
}

const CATEGORY_ORDER: Record<string, number> = {
  model: 0,
  thought_level: 1,
  mode: 2,
  collaboration_mode: 3,
}

const CATEGORY_LABELS: Record<string, string> = {
  model: '模型',
  thought_level: '思考等级',
  mode: '模式',
  collaboration_mode: '协作模式',
}

const THOUGHT_LEVEL_META: Record<string, { label: string; hint: string }> = {
  off: { label: '关闭', hint: '直接回复' },
  none: { label: '关闭', hint: '直接回复' },
  minimal: { label: '极低', hint: '极简推理' },
  low: { label: '低', hint: '快速思考' },
  medium: { label: '中', hint: '均衡推荐' },
  high: { label: '高', hint: '深入分析' },
  xhigh: { label: '极高', hint: '深度推演' },
  extra_high: { label: '极高', hint: '深度推演' },
  max: { label: '最大', hint: '极限思考' },
}

const menuContentClass =
  'thin-scroll max-h-[min(360px,var(--available-height))] w-[min(280px,calc(100vw-16px))] overflow-y-auto p-1.5'

function optionKey(option: AcpConfigOption): string {
  return option.category ?? option.id
}

function optionRank(option: AcpConfigOption): number {
  return CATEGORY_ORDER[optionKey(option)] ?? 10
}

function optionDisplayTitle(option: AcpConfigOption): string {
  const key = optionKey(option)
  return key in CATEGORY_LABELS ? CATEGORY_LABELS[key]! : option.name
}

function resolveThoughtMeta(value: string, name?: string) {
  return (
    THOUGHT_LEVEL_META[value.trim().toLowerCase()] ??
    (name ? THOUGHT_LEVEL_META[name.trim().toLowerCase()] : undefined)
  )
}

function choiceDisplay(option: AcpConfigOption, choice: AcpConfigOptionChoice) {
  if (optionKey(option) !== 'thought_level') {
    return { label: choice.name, hint: undefined, description: choice.description }
  }
  const meta = resolveThoughtMeta(choice.value, choice.name)
  return {
    label: meta?.label ?? choice.name,
    hint: choice.description ? undefined : meta?.hint,
    description: choice.description,
  }
}

function resolveOptionCurrentLabel(option: AcpConfigOption): string {
  const isThought = optionKey(option) === 'thought_level'
  const currentChoice = option.options.find((choice) => choice.value === option.currentValue)
  if (currentChoice) return choiceDisplay(option, currentChoice).label
  return isThought
    ? (resolveThoughtMeta(option.currentValue)?.label ?? option.currentValue)
    : option.currentValue
}

function OptionIcon({ option }: { option: AcpConfigOption }) {
  const key = optionKey(option)
  if (key === 'model') return null
  if (key === 'thought_level') {
    return <Brain className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
  }
  return <SlidersHorizontal className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
}

function ConfigOptionRadioGroup({
  option,
  disabled,
  onChange,
}: {
  option: AcpConfigOption
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel className="px-2 pt-1 pb-1.5">
        {optionDisplayTitle(option)}
      </DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={option.currentValue}
        onValueChange={(next) => {
          if (!disabled && typeof next === 'string' && next && next !== option.currentValue) {
            onChange(next)
          }
        }}
      >
        {option.options.map((choice) => {
          const { label, hint, description } = choiceDisplay(option, choice)
          const itemTitle = description
            ? `${label} — ${description}`
            : hint
              ? `${label} · ${hint}`
              : label
          return (
            <DropdownMenuRadioItem
              key={choice.value}
              value={choice.value}
              closeOnClick
              disabled={disabled}
              className={description ? 'items-start px-2.5 py-1.5' : 'min-h-[34px] px-2.5'}
              title={itemTitle}
            >
              {description ? (
                <span className="grid min-w-0 flex-1 gap-0">
                  <span className="truncate text-sm leading-5 font-medium">{label}</span>
                  <span className="truncate text-xs leading-4 text-muted-foreground">
                    {description}
                  </span>
                </span>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate text-sm leading-5">{label}</span>
                  {hint ? (
                    <span
                      data-slot="thinking-picker-hint"
                      className="shrink-0 text-xs text-muted-foreground"
                    >
                      {hint}
                    </span>
                  ) : null}
                </>
              )}
            </DropdownMenuRadioItem>
          )
        })}
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  )
}

function ConfigPickerMenu({
  ariaLabel,
  ariaDescription,
  title,
  disabled,
  placement,
  tone = 'muted',
  showChevron = true,
  shrinkable = false,
  triggerClassName,
  contentClassName,
  trigger,
  children,
}: {
  ariaLabel: string
  ariaDescription?: string | undefined
  title: string
  disabled: boolean
  placement: 'up' | 'down'
  tone?: 'default' | 'muted'
  showChevron?: boolean
  shrinkable?: boolean
  triggerClassName?: string | undefined
  contentClassName?: string | undefined
  trigger: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const anchor = useComposerPopoverAnchor(triggerRef)

  return (
    <div className={cn('min-w-0', shrinkable ? 'shrink' : 'shrink-0')}>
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
              className={triggerClassName}
              chevronClassName="composer-compact:hidden"
              tone={tone}
              open={open}
              showChevron={showChevron}
              aria-label={ariaLabel}
              aria-description={ariaDescription}
              aria-disabled={disabled}
              tabIndex={disabled ? -1 : 0}
              title={title}
            />
          }
        >
          {trigger}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          anchor={anchor}
          side={placement === 'down' ? 'bottom' : 'top'}
          align="start"
          sideOffset={8}
          collisionPadding={8}
          className={cn(menuContentClass, contentClassName)}
        >
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function AcpConfigPickers({
  options,
  disabled,
  disabledReason,
  placement = 'up',
  onChange,
}: AcpConfigPickersProps) {
  const sorted = useMemo(
    () =>
      [...options]
        .filter((option) => option.options.length > 0)
        .sort((left, right) => optionRank(left) - optionRank(right)),
    [options],
  )
  if (!sorted.length) return null

  const modelOption = sorted.find((option) => optionKey(option) === 'model')
  const thoughtOption = sorted.find((option) => optionKey(option) === 'thought_level')
  const otherOptions = sorted.filter(
    (option) => option.id !== modelOption?.id && option.id !== thoughtOption?.id,
  )
  const primaryOther = modelOption || thoughtOption ? undefined : otherOptions[0]
  const overflowOthers = primaryOther ? otherOptions.slice(1) : otherOptions
  const overflowSummary = overflowOthers
    .map((option) => `${optionDisplayTitle(option)}：${resolveOptionCurrentLabel(option)}`)
    .join(' · ')
  const overflowTitle =
    disabled && disabledReason ? `${overflowSummary} · ${disabledReason}` : overflowSummary

  function renderOptionMenu(option: AcpConfigOption, pairedInDuo = false) {
    const key = optionKey(option)
    const isThought = key === 'thought_level'
    const isModel = key === 'model'
    const displayTitle = optionDisplayTitle(option)
    const currentLabel = resolveOptionCurrentLabel(option)
    const label = `${displayTitle}：${currentLabel}`
    const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label
    const isOffThought =
      isThought && ['off', 'none'].includes(option.currentValue.trim().toLowerCase())
    const tone = isModel ? 'default' : isThought ? (isOffThought ? 'muted' : 'default') : 'muted'

    return (
      <ConfigPickerMenu
        key={option.id}
        ariaLabel={`切换 ACP ${displayTitle}`}
        ariaDescription={title}
        title={title}
        disabled={disabled}
        placement={placement}
        tone={tone}
        showChevron={!pairedInDuo}
        shrinkable={!isThought}
        triggerClassName={isThought && pairedInDuo ? 'gap-1' : undefined}
        contentClassName={
          isThought
            ? 'max-h-[min(280px,var(--available-height))] w-[min(220px,calc(100vw-16px))]'
            : undefined
        }
        trigger={
          <>
            <OptionIcon option={option} />
            <span
              className={
                isModel
                  ? 'max-w-[min(200px,34cqi)] min-w-0 truncate composer-compact:max-w-[min(124px,32cqi)]'
                  : isThought
                    ? 'max-w-[72px] min-w-0 truncate'
                    : 'max-w-[min(148px,26cqi)] min-w-0 truncate composer-compact:hidden'
              }
            >
              {currentLabel}
            </span>
          </>
        }
      >
        <ConfigOptionRadioGroup
          option={option}
          disabled={disabled}
          onChange={(value) => onChange(option.id, value)}
        />
      </ConfigPickerMenu>
    )
  }

  return (
    <>
      {modelOption || thoughtOption ? (
        <div className="composer-model-duo">
          {modelOption ? renderOptionMenu(modelOption, Boolean(thoughtOption)) : null}
          {modelOption && thoughtOption ? (
            <Separator
              orientation="vertical"
              className="composer-model-duo-sep h-[11px] self-center"
              aria-hidden="true"
            />
          ) : null}
          {thoughtOption ? renderOptionMenu(thoughtOption, Boolean(modelOption)) : null}
        </div>
      ) : null}
      {primaryOther ? renderOptionMenu(primaryOther) : null}
      {overflowOthers.length > 0 ? (
        <ConfigPickerMenu
          ariaLabel="更多 ACP 会话配置"
          ariaDescription={overflowTitle}
          title={overflowTitle}
          disabled={disabled}
          placement={placement}
          showChevron={false}
          triggerClassName="px-0 composer-compact:px-0"
          trigger={<SlidersHorizontal className="size-4 shrink-0" aria-hidden="true" />}
        >
          {overflowOthers.map((option, index) => (
            <Fragment key={option.id}>
              {index > 0 ? <DropdownMenuSeparator /> : null}
              <ConfigOptionRadioGroup
                option={option}
                disabled={disabled}
                onChange={(value) => onChange(option.id, value)}
              />
            </Fragment>
          ))}
        </ConfigPickerMenu>
      ) : null}
    </>
  )
}
