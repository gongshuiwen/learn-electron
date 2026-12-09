import { Switch as SwitchPrimitive } from '@base-ui/react/switch'
import { cn } from '@/lib'

type SwitchSize = 'default' | 'sm' | undefined

const switchTrackClass = (size: SwitchSize) =>
  cn(
    'relative inline-flex shrink-0 items-center rounded-full bg-input p-0.5 transition-colors duration-100 data-[checked]:bg-primary',
    size === 'sm' ? 'h-4 w-7' : 'h-5 w-9',
  )

const switchThumbClass = (size: SwitchSize) =>
  cn(
    'block rounded-full bg-switch-thumb transition-transform duration-100 data-[checked]:bg-primary-foreground',
    size === 'sm'
      ? 'size-3 data-[checked]:translate-x-3'
      : 'size-4 shadow-xs data-[checked]:translate-x-4',
  )

export function SwitchTrack({ checked, size = 'sm' }: { checked: boolean; size?: SwitchSize }) {
  const checkedAttr = checked ? '' : undefined
  return (
    <span
      data-slot="switch-track"
      data-checked={checkedAttr}
      aria-hidden="true"
      className={switchTrackClass(size)}
    >
      <span
        data-slot="switch-thumb"
        data-checked={checkedAttr}
        className={switchThumbClass(size)}
      />
    </span>
  )
}

export function Switch({
  checked,
  onCheckedChange,
  size = 'default',
  className,
  ...props
}: Omit<SwitchPrimitive.Root.Props, 'checked' | 'onCheckedChange'> & {
  checked: boolean
  onCheckedChange: (next: boolean) => void
  size?: SwitchSize
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      checked={checked}
      onCheckedChange={(next) => onCheckedChange(next)}
      className={cn(
        'peer cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[disabled]:cursor-default data-[disabled]:opacity-50',
        switchTrackClass(size),
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb data-slot="switch-thumb" className={switchThumbClass(size)} />
    </SwitchPrimitive.Root>
  )
}
