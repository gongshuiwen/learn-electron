import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { cn } from '@/lib'
import { useOverlayOpenChange } from './modal-stack'

function Sheet({ open, defaultOpen = false, onOpenChange, ...props }: DialogPrimitive.Root.Props) {
  const handleOpenChange = useOverlayOpenChange(open, defaultOpen, onOpenChange)
  return (
    <DialogPrimitive.Root
      data-slot="sheet"
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={handleOpenChange}
      {...props}
    />
  )
}

function SheetContent({
  side = 'left',
  className,
  children,
  ...props
}: DialogPrimitive.Popup.Props & {
  side?: 'left' | 'right'
}) {
  return (
    <DialogPrimitive.Portal data-slot="sheet-portal">
      <DialogPrimitive.Backdrop
        data-slot="sheet-backdrop"
        className="fixed inset-x-0 top-(--chrome-top,0px) bottom-0 z-(--z-sheet) overflow-hidden overscroll-contain bg-overlay transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0"
      />
      <DialogPrimitive.Viewport
        data-slot="sheet-viewport"
        className={cn(
          'fixed inset-x-0 top-(--chrome-top,0px) bottom-0 z-(--z-sheet) flex overflow-hidden overscroll-contain',
          side === 'right' ? 'justify-end' : 'justify-start',
        )}
      >
        <DialogPrimitive.Popup
          data-slot="sheet-content"
          data-side={side}
          className={cn(
            'relative flex h-full max-w-full flex-col overscroll-contain text-ink outline-none transition-[transform,opacity] duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0',
            side === 'right'
              ? 'data-[ending-style]:translate-x-full data-[starting-style]:translate-x-full'
              : 'data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full',
            className,
          )}
          {...props}
        >
          {children}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Viewport>
    </DialogPrimitive.Portal>
  )
}

export { Sheet, SheetContent }
