import type { ComponentProps } from 'react'
import { cn } from '@/lib'
import { Dialog, DialogContent } from '../ui/dialog'
import { TabsList, TabsTrigger } from '../ui/tabs'

const splitDialogNavClass =
  'thin-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pb-2 max-[680px]:flex-[0_1_auto] max-[680px]:flex-row max-[680px]:gap-0.5 max-[680px]:overflow-x-auto max-[680px]:overflow-y-hidden max-[680px]:rounded-md max-[680px]:border max-[680px]:border-border max-[680px]:bg-background max-[680px]:p-0.5'

const splitDialogNavItemClass =
  'flex min-h-9 items-center gap-2 rounded-lg border border-transparent px-2.5 text-start text-sm text-foreground/80 transition-[background-color,border-color,color] duration-100 hover:text-foreground [&:not([aria-current=page],[aria-selected=true])]:hover:bg-accent [&:is([aria-current=page],[aria-selected=true])]:border-border [&:is([aria-current=page],[aria-selected=true])]:bg-card [&:is([aria-current=page],[aria-selected=true])]:text-foreground forced-colors:[&:is([aria-current=page],[aria-selected=true])]:outline-1 forced-colors:[&:is([aria-current=page],[aria-selected=true])]:outline-offset-[-1px] forced-colors:[&:is([aria-current=page],[aria-selected=true])]:outline-[Highlight] max-[680px]:min-h-[30px] max-[680px]:rounded-sm max-[680px]:px-2.5 max-[680px]:py-0 max-[680px]:text-xs max-[680px]:whitespace-nowrap [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:opacity-75 [&:is([aria-current=page],[aria-selected=true])_svg]:text-primary-text [&:is([aria-current=page],[aria-selected=true])_svg]:opacity-100 max-[680px]:[&_svg]:hidden'

const splitDialogSizeClass: Record<'split' | 'compact', string> = {
  split:
    'flex h-[min(588px,calc(100dvh-var(--chrome-top,0px)-32px))] w-[min(820px,calc(100vw-32px))] flex-col rounded-2xl bg-sidebar dark:bg-background max-[680px]:h-[calc(100dvh-var(--chrome-top,0px)-16px)] max-[680px]:w-[calc(100vw-16px)] max-[680px]:rounded-lg',
  compact:
    'flex max-h-[min(540px,calc(100dvh-var(--chrome-top,0px)-32px))] w-[min(452px,calc(100vw-32px))] flex-col rounded-2xl bg-card max-[680px]:max-h-[calc(100dvh-var(--chrome-top,0px)-16px)] max-[680px]:w-[calc(100vw-16px)] max-[680px]:rounded-lg',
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
  size?: 'split' | 'compact'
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
        'flex w-[200px] shrink-0 flex-col border-e border-border bg-secondary/75 dark:bg-sidebar max-[680px]:w-auto max-[680px]:flex-row max-[680px]:items-center max-[680px]:gap-2 max-[680px]:border-e-0 max-[680px]:border-b max-[680px]:border-border max-[680px]:px-2.5 max-[680px]:py-2',
        className,
      )}
      {...props}
    />
  )
}

function SplitDialogSidebarHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="split-dialog-sidebar-header"
      className={cn(
        'flex shrink-0 flex-col gap-2.5 px-3 pt-3.5 pb-2.5 max-[680px]:order-2 max-[680px]:ms-auto max-[680px]:flex-row max-[680px]:items-center max-[680px]:gap-1 max-[680px]:p-0',
        className,
      )}
      {...props}
    />
  )
}

function SplitDialogSidebarFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="split-dialog-sidebar-footer"
      className={cn(
        'mt-auto flex min-h-[53px] shrink-0 items-center justify-between border-t border-border/70 px-3.5 py-2.5 text-xs text-muted-foreground tabular-nums max-[680px]:hidden',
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
      className={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col bg-sidebar dark:bg-background',
        className,
      )}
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

function SplitDialogTabList({ className, ...props }: ComponentProps<typeof TabsList>) {
  return (
    <TabsList
      variant="line"
      data-slot="split-dialog-tab-list"
      className={cn(
        'h-auto w-auto items-stretch justify-start p-0 text-inherit group-data-horizontal/tabs:h-auto group-data-vertical/tabs:h-auto max-[680px]:data-[variant=line]:rounded-md',
        splitDialogNavClass,
        className,
      )}
      {...props}
    />
  )
}

function SplitDialogTabTrigger({ className, ...props }: ComponentProps<typeof TabsTrigger>) {
  return (
    <TabsTrigger
      data-slot="split-dialog-tab-trigger"
      className={cn(
        'h-auto flex-none justify-start py-0 font-normal shadow-none after:hidden group-data-[variant=line]/tabs-list:data-active:border-border group-data-[variant=line]/tabs-list:data-active:bg-card dark:group-data-[variant=line]/tabs-list:data-active:border-border dark:group-data-[variant=line]/tabs-list:data-active:bg-card max-[680px]:w-auto',
        splitDialogNavItemClass,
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
  SplitDialogSidebarFooter,
  SplitDialogSidebarHeader,
  SplitDialogTabList,
  SplitDialogTabTrigger,
}
