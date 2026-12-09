import type { ComponentProps } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { cn } from '@/lib'
import { useOverlayOpenChange } from './modal-stack'

function Dialog({ open, defaultOpen = false, onOpenChange, ...props }: DialogPrimitive.Root.Props) {
  const handleOpenChange = useOverlayOpenChange(open, defaultOpen, onOpenChange)
  return (
    <DialogPrimitive.Root
      data-slot="dialog"
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={handleOpenChange}
      {...props}
    />
  )
}

const dialogContentVariantClass: Record<'default' | 'compact' | 'fullscreen' | 'bare', string> = {
  default:
    'max-h-[calc(100dvh-var(--chrome-top,0px)-32px)] w-[min(560px,calc(100vw-32px))] max-w-none overflow-auto rounded-xl border border-line bg-surface p-5 text-sm text-ink shadow-xl',
  compact:
    'max-h-[calc(100dvh-var(--chrome-top,0px)-32px)] w-[min(440px,calc(100vw-32px))] max-w-[440px] overflow-auto rounded-xl border border-line bg-surface p-[26px] text-sm text-ink shadow-xl',
  fullscreen:
    'flex max-h-[calc(100dvh-var(--chrome-top,0px)-32px)] w-[min(1080px,calc(100vw-32px))] max-w-none flex-col overflow-hidden rounded-xl border border-line bg-surface p-0 text-sm text-ink shadow-xl',
  bare: 'max-w-none overflow-hidden rounded-xl border border-line bg-surface p-0 text-sm text-ink shadow-xl',
}

function DialogContent({
  className,
  variant = 'default',
  placement = 'center',
  backdropBlur = false,
  children,
  ...props
}: DialogPrimitive.Popup.Props & {
  variant?: 'default' | 'compact' | 'fullscreen' | 'bare'
  placement?: 'center' | 'top'
  backdropBlur?: boolean
}) {
  return (
    <DialogPrimitive.Portal data-slot="dialog-portal">
      <DialogPrimitive.Backdrop
        data-slot="dialog-backdrop"
        className={cn(
          'fixed inset-x-0 top-(--chrome-top,0px) bottom-0 z-(--z-dialog) overflow-hidden overscroll-contain bg-overlay transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0',
          backdropBlur && 'backdrop-blur-[2px]',
        )}
      />
      <DialogPrimitive.Viewport
        data-slot="dialog-viewport"
        className={cn(
          'fixed inset-x-0 top-(--chrome-top,0px) bottom-0 z-(--z-dialog) flex justify-center overflow-hidden overscroll-contain',
          placement === 'top'
            ? 'items-start px-4 pt-[min(12vh,96px)] pb-4 max-sm:px-3 max-sm:pt-4'
            : 'items-center p-4 max-sm:p-2',
        )}
      >
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          className={cn(
            'relative overscroll-contain outline-none transition-[opacity,transform] duration-150 data-[ending-style]:translate-y-1 data-[ending-style]:scale-[0.985] data-[ending-style]:opacity-0 data-[starting-style]:translate-y-1 data-[starting-style]:scale-[0.985] data-[starting-style]:opacity-0',
            dialogContentVariantClass[variant],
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

function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('mt-6 flex flex-wrap justify-end gap-2', className)}
      {...props}
    />
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('text-title leading-snug font-semibold text-ink', className)}
      {...props}
    />
  )
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('mt-2.5 text-sm leading-[1.7] break-words text-muted', className)}
      {...props}
    />
  )
}

export { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle }
