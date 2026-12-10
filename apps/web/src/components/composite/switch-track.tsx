import { cn } from '@/lib'

type SwitchSize = 'default' | 'sm' | undefined

/** 纯视觉开关指示器（用于按钮行内部避免嵌套交互元素），视觉与 ui/switch.tsx 保持同频 */
export function SwitchTrack({ checked, size = 'sm' }: { checked: boolean; size?: SwitchSize }) {
  const checkedAttr = checked ? '' : undefined
  return (
    <span
      data-slot="switch-track"
      data-checked={checkedAttr}
      aria-hidden="true"
      className={cn(
        'relative inline-flex shrink-0 items-center rounded-full border border-transparent bg-input transition-colors duration-100 data-checked:bg-primary dark:bg-input/80 dark:data-checked:bg-primary',
        size === 'sm' ? 'h-[14px] w-[24px]' : 'h-[18.4px] w-[32px]',
      )}
    >
      <span
        data-slot="switch-thumb"
        data-checked={checkedAttr}
        className={cn(
          'pointer-events-none block rounded-full bg-background ring-0 transition-transform duration-100 dark:bg-foreground dark:data-checked:bg-primary-foreground',
          size === 'sm'
            ? 'size-3 data-checked:translate-x-[calc(100%-2px)]'
            : 'size-4 shadow-xs data-checked:translate-x-[calc(100%-2px)]',
        )}
      />
    </span>
  )
}
