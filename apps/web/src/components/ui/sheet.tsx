import type { ComponentProps } from 'react'
import { Dialog as SheetPrimitive } from '@base-ui/react/dialog'
import { cn } from '@/lib'
import { useOverlayOpenChange } from '../modal-stack'

function Sheet({ open, defaultOpen = false, onOpenChange, ...props }: SheetPrimitive.Root.Props) {
  const handleOpenChange = useOverlayOpenChange(open, defaultOpen, onOpenChange)
  return (
    <SheetPrimitive.Root
      data-slot="sheet"
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={handleOpenChange}
      {...props}
    />
  )
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetContent({
  side = 'left',
  className,
  children,
  ...props
}: SheetPrimitive.Popup.Props & {
  side?: 'left' | 'right'
}) {
  return (
    <SheetPrimitive.Portal data-slot="sheet-portal">
      <SheetPrimitive.Backdrop
        data-slot="sheet-backdrop"
        className="fixed inset-x-0 top-(--chrome-top,0px) bottom-0 z-(--z-sheet) overflow-hidden overscroll-contain bg-overlay transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0"
      />
      <SheetPrimitive.Viewport
        data-slot="sheet-viewport"
        className={cn(
          'fixed inset-x-0 top-(--chrome-top,0px) bottom-0 z-(--z-sheet) flex overflow-hidden overscroll-contain',
          side === 'right' ? 'justify-end' : 'justify-start',
        )}
      >
        <SheetPrimitive.Popup
          data-slot="sheet-content"
          data-side={side}
          className={cn(
            'relative flex h-full max-w-full flex-col overscroll-contain bg-popover bg-clip-padding text-sm text-popover-foreground shadow-lg transition duration-200 ease-in-out outline-none data-ending-style:opacity-0 data-starting-style:opacity-0',
            side === 'right'
              ? 'data-ending-style:translate-x-full data-starting-style:translate-x-full'
              : 'data-ending-style:-translate-x-full data-starting-style:-translate-x-full',
            className,
          )}
          {...props}
        >
          {children}
        </SheetPrimitive.Popup>
      </SheetPrimitive.Viewport>
    </SheetPrimitive.Portal>
  )
}

function SheetHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-header"
      className={cn('flex flex-col gap-0.5 p-4', className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn('mt-auto flex flex-col gap-2 p-4', className)}
      {...props}
    />
  )
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn('text-base font-medium text-foreground', className)}
      {...props}
    />
  )
}

function SheetDescription({ className, ...props }: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
}
