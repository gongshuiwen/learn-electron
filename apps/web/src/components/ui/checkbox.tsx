import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox'
import { Check } from 'lucide-react'
import { cn } from '@/lib'

export function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        'peer inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-2xs border border-input bg-card text-primary-foreground transition-colors duration-100 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-1 focus-visible:outline-transparent data-[checked]:border-primary data-[checked]:bg-primary data-[disabled]:cursor-default data-[disabled]:opacity-50 aria-[invalid=true]:border-danger-text [&:not([data-disabled])]:hover:border-field-hover-border',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-items-center text-current"
      >
        <Check className="size-3" strokeWidth={2.6} aria-hidden="true" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}
