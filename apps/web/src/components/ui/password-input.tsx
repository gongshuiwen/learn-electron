import { useState, type ComponentProps } from 'react'
import { Eye, EyeOff } from 'lucide-react'

export function PasswordInput({
  showLabel,
  hideLabel = showLabel,
  showTitle = showLabel,
  hideTitle = hideLabel,
  disabled,
  ...inputProps
}: Omit<ComponentProps<'input'>, 'type'> & {
  showLabel: string
  hideLabel?: string | undefined
  showTitle?: string | undefined
  hideTitle?: string | undefined
}) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="ui-password-field">
      <input {...inputProps} disabled={disabled} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="icon-button"
        disabled={disabled}
        aria-pressed={visible}
        aria-label={visible ? hideLabel : showLabel}
        title={visible ? hideTitle : showTitle}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </button>
    </div>
  )
}
