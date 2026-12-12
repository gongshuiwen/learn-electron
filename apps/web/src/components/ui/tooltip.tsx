import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip'
import { cn } from '@/lib'
import { ChromeSafePositioner, useOverlayOpenChange } from '../modal-stack'

function TooltipProvider({
  delay = 320,
  timeout = 850,
  ...props
}: TooltipPrimitive.Provider.Props) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delay={delay}
      timeout={timeout}
      {...props}
    />
  )
}

function Tooltip({
  open,
  defaultOpen = false,
  onOpenChange,
  ...props
}: TooltipPrimitive.Root.Props) {
  const handleOpenChange = useOverlayOpenChange(open, defaultOpen, onOpenChange)
  return (
    <TooltipPrimitive.Root
      data-slot="tooltip"
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={handleOpenChange}
      {...props}
    />
  )
}

function TooltipTrigger({ ...props }: TooltipPrimitive.Trigger.Props) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  side = 'top',
  align = 'center',
  sideOffset = 6,
  collisionPadding = 8,
  ...props
}: TooltipPrimitive.Popup.Props &
  Pick<TooltipPrimitive.Positioner.Props, 'side' | 'align' | 'sideOffset' | 'collisionPadding'>) {
  return (
    <TooltipPrimitive.Portal>
      <ChromeSafePositioner
        as={TooltipPrimitive.Positioner}
        data-slot="tooltip-positioner"
        className="pointer-events-none isolate z-(--z-tooltip) [@media(hover:none),(pointer:coarse)]:hidden"
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            'grid max-w-60 origin-(--transform-origin) gap-0.5 rounded-md bg-foreground px-2.5 py-1.5 text-xs leading-4 text-background shadow-md duration-100 data-instant:duration-0 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
            className,
          )}
          {...props}
        />
      </ChromeSafePositioner>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }
