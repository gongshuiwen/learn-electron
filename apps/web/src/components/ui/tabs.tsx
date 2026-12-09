import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { cn } from '@/lib'
import { splitDialogNavClass, splitDialogNavItemClass } from './ui-styles'

function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn('min-w-0', className)} {...props} />
}

function TabsList({
  variant = 'default',
  className,
  ...props
}: TabsPrimitive.List.Props & {
  variant?: 'default' | 'nav'
}) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        variant === 'nav' ? splitDialogNavClass : 'flex items-center gap-0.5',
        className,
      )}
      {...props}
    />
  )
}

function TabsTrigger({
  variant = 'default',
  className,
  ...props
}: TabsPrimitive.Tab.Props & {
  variant?: 'default' | 'nav'
}) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        variant === 'nav'
          ? cn(
              splitDialogNavItemClass,
              'cursor-pointer disabled:pointer-events-none disabled:opacity-50',
            )
          : 'inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-2 text-start text-sm leading-4 text-muted-foreground transition-colors duration-100 hover:bg-hover-surface hover:text-foreground disabled:pointer-events-none disabled:opacity-50 data-[selected]:bg-soft data-[selected]:font-medium data-[selected]:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn('min-w-0 outline-none', className)}
      {...props}
    />
  )
}

export { Tabs, TabsContent, TabsList, TabsTrigger }
