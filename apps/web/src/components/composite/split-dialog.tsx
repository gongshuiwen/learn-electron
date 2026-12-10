import type { ComponentProps } from 'react'
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { cn } from '@/lib'
import { Dialog, DialogContent } from '../ui/dialog'

const splitDialogNavClass =
  'thin-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2 max-[680px]:flex-[0_1_auto] max-[680px]:flex-row max-[680px]:gap-0.5 max-[680px]:overflow-x-auto max-[680px]:overflow-y-hidden max-[680px]:rounded-md max-[680px]:border max-[680px]:border-border max-[680px]:bg-secondary max-[680px]:p-0.5'

const splitDialogNavItemClass =
  'flex min-h-9 items-center gap-2 rounded-lg px-2.5 text-start text-sm text-muted-foreground transition-[background-color,color,box-shadow] duration-100 hover:text-foreground [&:not([aria-current=page],[aria-selected=true])]:hover:bg-accent aria-[current=page]:bg-card aria-[current=page]:font-medium aria-[current=page]:text-foreground aria-[current=page]:shadow-xs aria-[current=page]:inset-ring aria-[current=page]:inset-ring-border aria-[selected=true]:bg-card aria-[selected=true]:font-medium aria-[selected=true]:text-foreground aria-[selected=true]:shadow-xs aria-[selected=true]:inset-ring aria-[selected=true]:inset-ring-border forced-colors:aria-[current=page]:outline-1 forced-colors:aria-[current=page]:outline-offset-[-1px] forced-colors:aria-[current=page]:outline-[Highlight] forced-colors:aria-[selected=true]:outline-1 forced-colors:aria-[selected=true]:outline-offset-[-1px] forced-colors:aria-[selected=true]:outline-[Highlight] max-[680px]:min-h-[30px] max-[680px]:rounded-sm max-[680px]:px-2.5 max-[680px]:py-0 max-[680px]:text-xs max-[680px]:whitespace-nowrap max-[680px]:aria-[current=page]:inset-ring-0 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:opacity-85 aria-[current=page]:[&_svg]:opacity-100 aria-[selected=true]:[&_svg]:opacity-100 max-[680px]:[&_svg]:hidden'

const splitDialogSizeClass: Record<'settings' | 'split' | 'compact', string> = {
  settings:
    'flex h-[min(560px,calc(100dvh-var(--chrome-top,0px)-32px))] w-[min(780px,calc(100vw-32px))] bg-background max-[680px]:h-[calc(100dvh-var(--chrome-top,0px)-16px)] max-[680px]:w-[calc(100vw-16px)] max-[680px]:rounded-lg',
  split:
    'flex h-[min(528px,calc(100dvh-var(--chrome-top,0px)-32px))] w-[min(720px,calc(100vw-32px))] flex-col bg-background max-[680px]:h-[min(560px,calc(100dvh-var(--chrome-top,0px)-16px))] max-[680px]:w-[calc(100vw-16px)] max-[680px]:rounded-lg',
  compact:
    'flex max-h-[min(540px,calc(100dvh-var(--chrome-top,0px)-32px))] w-[min(452px,calc(100vw-32px))] flex-col bg-card max-[680px]:max-h-[calc(100dvh-var(--chrome-top,0px)-16px)] max-[680px]:w-[calc(100vw-16px)] max-[680px]:rounded-lg',
}

/** 统一双栏/精简弹窗根容器（承载 SettingsDialog 与 ProjectDialog） */
function SplitDialog({ ...props }: ComponentProps<typeof Dialog>) {
  return <Dialog {...props} />
}

function SplitDialogContent({
  size = 'split',
  className,
  ...props
}: ComponentProps<typeof DialogContent> & {
  size?: 'settings' | 'split' | 'compact'
}) {
  return (
    <DialogContent
      className={cn('max-h-none overflow-hidden p-0', splitDialogSizeClass[size], className)}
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
        'flex w-[180px] shrink-0 flex-col border-e border-border bg-sidebar max-[680px]:w-auto max-[680px]:flex-row max-[680px]:items-center max-[680px]:gap-2 max-[680px]:border-e-0 max-[680px]:border-b max-[680px]:border-border max-[680px]:px-2.5 max-[680px]:py-2',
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
      className={cn('flex min-h-0 min-w-0 flex-1 flex-col bg-background', className)}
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

function SplitDialogTabList({ className, ...props }: TabsPrimitive.List.Props) {
  return (
    <TabsPrimitive.List
      data-slot="split-dialog-tab-list"
      className={cn(splitDialogNavClass, className)}
      {...props}
    />
  )
}

function SplitDialogTabTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="split-dialog-tab-trigger"
      className={cn(
        splitDialogNavItemClass,
        'cursor-pointer disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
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
  SplitDialogTabList,
  SplitDialogTabTrigger,
}
