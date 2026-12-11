import { useState, type ComponentProps } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '../ui/input-group'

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
    <InputGroup data-slot="password-input" className={className}>
      <InputGroupInput {...inputProps} disabled={disabled} type={visible ? 'text' : 'password'} />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          disabled={disabled}
          aria-pressed={visible}
          aria-label={visible ? hideLabel : showLabel}
          title={visible ? hideTitle : showTitle}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}
