import { useState, type ComponentProps } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

export function PasswordInput({
  showLabel,
  hideLabel = showLabel,
  showTitle = showLabel,
  hideTitle = hideLabel,
  disabled,
  className,
  ...inputProps
}: Omit<ComponentProps<'input'>, 'type'> & {
  showLabel: string
  hideLabel?: string | undefined
  showTitle?: string | undefined
  hideTitle?: string | undefined
}) {
  const [visible, setVisible] = useState(false)

  return (
    <div data-slot="password-input" className="relative min-w-0">
      <Input
        {...inputProps}
        disabled={disabled}
        type={visible ? 'text' : 'password'}
        className={cn('pe-9', className)}
      />
      <Button
        variant="ghost"
        size="icon-sm"
        className="absolute end-0.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        disabled={disabled}
        aria-pressed={visible}
        aria-label={visible ? hideLabel : showLabel}
        title={visible ? hideTitle : showTitle}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </div>
  )
}
