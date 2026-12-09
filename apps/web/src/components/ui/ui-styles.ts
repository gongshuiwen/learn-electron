import { cva } from 'class-variance-authority'
import { cn } from '@/lib'

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-transparent px-3 leading-5 font-medium whitespace-nowrap select-none transition-[background-color,border-color,color,transform] duration-100 enabled:active:scale-[0.985] disabled:cursor-default disabled:text-quiet disabled:opacity-100 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground enabled:hover:bg-action-hover enabled:active:bg-action-active disabled:border-border disabled:bg-secondary',
        outline:
          'border-input bg-card text-foreground enabled:hover:bg-accent enabled:active:bg-active-surface disabled:border-border disabled:bg-secondary',
        secondary:
          'bg-secondary text-secondary-foreground enabled:hover:bg-hover-soft enabled:active:bg-active-soft',
        ghost:
          'bg-transparent text-foreground enabled:hover:bg-accent enabled:active:bg-active-surface',
        warning:
          'bg-warning text-warning-ink enabled:hover:bg-warning-hover enabled:active:bg-warning-active disabled:border-border disabled:bg-secondary',
        destructive:
          'bg-destructive text-destructive-foreground enabled:hover:bg-danger-hover enabled:active:bg-danger-active disabled:border-border disabled:bg-secondary',
        destructiveOutline:
          'border-danger-border bg-card text-danger-text enabled:hover:bg-danger-soft enabled:active:bg-danger-soft-active disabled:border-border disabled:bg-secondary',
        link: 'border-0 bg-transparent px-0 text-action-text underline-offset-4 enabled:hover:underline enabled:active:scale-100 disabled:bg-transparent',
      },
      size: {
        default: 'min-h-9 py-1.5 text-sm [&_svg:not([class*="size-"])]:size-[17px]',
        sm: 'min-h-8 px-2.5 py-1 text-sm',
        xs: 'min-h-7 px-2 py-0.5 text-xs [&_svg:not([class*="size-"])]:size-3.5',
        icon: 'size-[34px] p-0 [&_svg:not([class*="size-"])]:size-[18px]',
        'icon-sm': 'size-[30px] p-0 [&_svg:not([class*="size-"])]:size-4',
        'icon-xs': 'size-[26px] p-0 [&_svg:not([class*="size-"])]:size-[15px]',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export const fieldControlClass = cn(
  'w-full min-w-0 rounded-md border border-input bg-card px-2.5 py-1.5 text-sm leading-5 text-foreground transition-[border-color,box-shadow] duration-100 selection:bg-primary selection:text-primary-foreground placeholder:text-quiet enabled:hover:border-field-hover-border focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-1 focus-visible:outline-transparent disabled:cursor-default disabled:opacity-60 aria-[invalid=true]:border-danger-text aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-danger-soft',
)

export const menuPopupClass = cn(
  'grid max-w-[min(280px,calc(100vw-16px))] origin-(--transform-origin) gap-px rounded-lg border border-border bg-popover p-1 text-sm text-popover-foreground shadow-lg outline-none transition-[opacity,transform] duration-100 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0 data-[ending-style]:duration-0',
)

export const menuItemVariants = cva(
  'flex min-h-[30px] w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-start text-sm font-normal text-popover-foreground transition-colors duration-100 outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:cursor-default data-[disabled]:opacity-45 pointer-coarse:min-h-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4 [&_svg]:text-muted data-[highlighted]:[&_svg]:text-popover-foreground',
  {
    variants: {
      variant: {
        default: '',
        destructive:
          'text-danger-text data-[highlighted]:bg-danger-soft data-[highlighted]:text-danger-text [&_svg]:text-current data-[highlighted]:[&_svg]:text-current',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

export const menuSeparatorClass = cn('mx-1 my-[3px] h-px bg-border')
