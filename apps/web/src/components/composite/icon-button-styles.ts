import { cva } from 'class-variance-authority'
import { cn } from '@/lib'

export const iconButtonVariants = cva(
  'inline-grid shrink-0 place-items-center text-muted-foreground transition-colors duration-100 disabled:cursor-default disabled:text-muted-foreground disabled:opacity-50 pointer-coarse:min-h-10 pointer-coarse:min-w-10 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'enabled:hover:bg-accent enabled:hover:text-foreground enabled:active:bg-foreground/10',
        sidebar:
          'enabled:hover:bg-foreground/5 enabled:hover:text-foreground enabled:active:bg-foreground/13',
      },
      size: {
        md: 'size-(--icon-btn-md) rounded-md [&_svg:not([class*="size-"])]:size-(--icon-md)',
        sm: 'size-(--icon-btn-sm) rounded-md [&_svg:not([class*="size-"])]:size-(--icon-sm)',
        topbar: 'size-7 rounded-md [&_svg:not([class*="size-"])]:size-(--icon-sm)',
        xs: 'size-(--icon-btn-xs) rounded-md [&_svg:not([class*="size-"])]:size-[15px]',
        sidebar:
          'size-(--sidebar-tool-size) rounded-lg [&_svg:not([class*="size-"])]:size-(--icon-sm)',
      },
    },
    defaultVariants: { variant: 'default', size: 'md' },
  },
)

export const searchClearButtonClass = cn(
  'grid size-6 shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground [&_svg]:size-4 [&_svg]:text-current',
)
