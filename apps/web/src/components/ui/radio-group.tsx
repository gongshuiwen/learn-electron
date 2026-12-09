import { Radio as RadioPrimitive } from '@base-ui/react/radio'
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group'
import { cn } from '@/lib'

function RadioGroup({ className, ...props }: RadioGroupPrimitive.Props) {
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      className={cn('grid gap-1.5', className)}
      {...props}
    />
  )
}

function RadioGroupItem({ className, ...props }: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group-item"
      className={cn(
        'peer inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full border border-input bg-card text-primary transition-colors duration-100 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-1 focus-visible:outline-transparent data-[checked]:border-primary data-[disabled]:cursor-default data-[disabled]:opacity-50 [&:not([data-disabled])]:hover:border-field-hover-border',
        className,
      )}
      {...props}
    >
      <RadioPrimitive.Indicator
        data-slot="radio-group-indicator"
        className="size-2 rounded-full bg-current forced-colors:bg-[Highlight]"
      />
    </RadioPrimitive.Root>
  )
}

export { RadioGroup, RadioGroupItem }
