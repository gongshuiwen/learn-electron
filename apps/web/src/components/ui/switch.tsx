import { Switch as SwitchPrimitive } from '@base-ui/react/switch'
import { cn } from '@/lib'

function Switch({
  className,
  size = 'default',
  ...props
}: SwitchPrimitive.Root.Props & {
  size?: 'sm' | 'default'
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        'peer group/switch relative inline-flex shrink-0 cursor-pointer items-center rounded-full border border-transparent p-px transition-colors outline-none after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=default]:h-5 data-[size=default]:w-9 data-[size=sm]:h-4 data-[size=sm]:w-7 dark:aria-invalid:ring-destructive/40 data-checked:bg-primary data-unchecked:bg-input dark:data-unchecked:bg-input/80 data-disabled:cursor-not-allowed data-disabled:opacity-50 forced-colors:border-[ButtonBorder] forced-colors:forced-color-adjust-none forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2 forced-colors:focus-visible:outline-[Highlight] forced-colors:focus-visible:outline-solid forced-colors:data-unchecked:bg-[Canvas] forced-colors:data-disabled:border-[GrayText] forced-colors:data-disabled:bg-[Canvas] forced-colors:not-data-disabled:data-checked:border-[Highlight] forced-colors:not-data-disabled:data-checked:bg-[Highlight]',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block rounded-full bg-background ring-0 transition-transform group-data-[size=default]/switch:size-4 group-data-[size=default]/switch:shadow-sm group-data-[size=sm]/switch:size-3 group-data-[size=sm]/switch:shadow-2xs group-data-[size=default]/switch:data-checked:translate-x-4 group-data-[size=sm]/switch:data-checked:translate-x-3 data-checked:bg-primary-foreground group-data-[size=default]/switch:data-unchecked:translate-x-0 group-data-[size=sm]/switch:data-unchecked:translate-x-0 dark:data-unchecked:bg-foreground forced-colors:data-disabled:bg-[GrayText] forced-colors:not-data-disabled:data-checked:bg-[HighlightText] forced-colors:not-data-disabled:data-unchecked:bg-[ButtonText]"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
