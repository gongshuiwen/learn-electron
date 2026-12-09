import type { ComponentProps } from 'react'
import { cn } from '@/lib'
import { Dialog, DialogContent } from '../ui/dialog'
import { splitDialogNavClass, splitDialogNavItemClass } from '../ui/ui-styles'

const splitDialogSizeClass: Record<'settings' | 'split' | 'compact', string> = {
  settings:
    'flex h-[min(560px,calc(100dvh-var(--chrome-top,0px)-32px))] w-[min(780px,calc(100vw-32px))] bg-canvas max-[680px]:h-[calc(100dvh-var(--chrome-top,0px)-16px)] max-[680px]:w-[calc(100vw-16px)] max-[680px]:rounded-lg',
  split:
    'flex h-[min(528px,calc(100dvh-var(--chrome-top,0px)-32px))] w-[min(720px,calc(100vw-32px))] flex-col bg-canvas max-[680px]:h-[min(560px,calc(100dvh-var(--chrome-top,0px)-16px))] max-[680px]:w-[calc(100vw-16px)] max-[680px]:rounded-lg',
  compact:
    'flex max-h-[min(540px,calc(100dvh-var(--chrome-top,0px)-32px))] w-[min(452px,calc(100vw-32px))] flex-col bg-surface max-[680px]:max-h-[calc(100dvh-var(--chrome-top,0px)-16px)] max-[680px]:w-[calc(100vw-16px)] max-[680px]:rounded-lg',
}

/** 统一双栏/精简弹窗根容器（承载 SettingsDialog 与 ProjectDialog） */
function SplitDialog({ ...props }: ComponentProps<typeof Dialog>) {
  return <Dialog {...props} />
}

function SplitDialogContent({
  size = 'split',
  className,
  ...props
}: Omit<ComponentProps<typeof DialogContent>, 'variant' | 'backdropBlur'> & {
  size?: 'settings' | 'split' | 'compact'
}) {
  return (
    <DialogContent
      variant="bare"
      backdropBlur
      className={cn(splitDialogSizeClass[size], className)}
      {...props}
    />
  )
}

function SplitDialogBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="split-dialog-body"
      className={cn('flex min-h-0 min-w-0 flex-1 overflow-hidden max-[680px]:flex-col', className)}
      {...props}
    />
  )
}

function SplitDialogSidebar({ className, ...props }: ComponentProps<'aside'>) {
  return (
    <aside
      data-slot="split-dialog-sidebar"
      className={cn(
        'flex w-[180px] shrink-0 flex-col border-e border-line bg-sidebar max-[680px]:w-auto max-[680px]:flex-row max-[680px]:items-center max-[680px]:gap-2 max-[680px]:border-e-0 max-[680px]:border-b max-[680px]:border-line max-[680px]:px-2.5 max-[680px]:py-2',
        className,
      )}
      {...props}
    />
  )
}

function SplitDialogMain({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="split-dialog-main"
      className={cn('flex min-h-0 min-w-0 flex-1 flex-col bg-canvas', className)}
      {...props}
    />
  )
}

function SplitDialogNav({ className, ...props }: ComponentProps<'nav'>) {
  return (
    <nav data-slot="split-dialog-nav" className={cn(splitDialogNavClass, className)} {...props} />
  )
}

function SplitDialogNavItem({ className, ...props }: ComponentProps<'a'>) {
  return (
    <a
      data-slot="split-dialog-nav-item"
      className={cn(splitDialogNavItemClass, className)}
      {...props}
    />
  )
}

export {
  SplitDialog,
  SplitDialogBody,
  SplitDialogContent,
  SplitDialogMain,
  SplitDialogNav,
  SplitDialogNavItem,
  SplitDialogSidebar,
}
