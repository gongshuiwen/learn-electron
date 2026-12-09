import type { ComponentProps, ReactNode, Ref } from 'react'
import { ChevronLeft, X } from 'lucide-react'
import { cn } from '@/lib'

export function PaneHeader({
  title,
  headingRef,
  headingTabIndex,
  backLabel,
  backAriaLabel,
  onBack,
  actions,
  onClose,
}: {
  title?: string | undefined
  headingRef?: Ref<HTMLHeadingElement> | undefined
  headingTabIndex?: number | undefined
  backLabel?: string | undefined
  backAriaLabel?: string | undefined
  onBack?: (() => void) | undefined
  actions?: ReactNode | undefined
  onClose?: (() => void) | undefined
}) {
  const isBreadcrumb = Boolean(backLabel && onBack)
  const heading = title ? (
    <h1 ref={headingRef} tabIndex={headingTabIndex} className="ui-pane-title" title={title}>
      {title}
    </h1>
  ) : null
  const closeButton = onClose ? (
    <button
      type="button"
      className="icon-button ui-pane-close"
      aria-label="关闭设置"
      title="关闭设置 (Esc)"
      onClick={onClose}
    >
      <X aria-hidden="true" />
    </button>
  ) : null

  return (
    <header className={cn('ui-pane-header', isBreadcrumb && 'ui-detail-header')}>
      {isBreadcrumb ? (
        <div className="ui-breadcrumb">
          <button
            type="button"
            className="text-button ui-back-btn"
            aria-label={backAriaLabel ?? `返回 ${backLabel}`}
            onClick={onBack}
          >
            <ChevronLeft aria-hidden="true" />
            <span>{backLabel}</span>
          </button>
          {heading ? (
            <>
              <span className="ui-breadcrumb-sep" aria-hidden="true">
                /
              </span>
              {heading}
            </>
          ) : null}
        </div>
      ) : (
        heading
      )}

      {actions ? (
        <div className="ui-header-actions">
          {actions}
          {closeButton}
        </div>
      ) : (
        closeButton
      )}
    </header>
  )
}

export function SettingRow({
  label,
  hint,
  control,
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'children'> & {
  label: ReactNode
  hint?: ReactNode | undefined
  control: ReactNode
}) {
  return (
    <div className={cn('ui-setting-row', className)} {...props}>
      {hint ? (
        <div className="ui-setting-row-info">
          <span className="ui-setting-row-label">{label}</span>
          <small className="ui-setting-row-hint">{hint}</small>
        </div>
      ) : (
        <span className="ui-setting-row-label">{label}</span>
      )}
      {control}
    </div>
  )
}

export function FormField({
  label,
  htmlFor,
  hint,
  error,
  errorId,
  controlAs = 'div',
  legend,
  controlClassName,
  children,
}: {
  label: ReactNode
  htmlFor?: string | undefined
  hint?: ReactNode | undefined
  error?: string | undefined
  errorId?: string | undefined
  controlAs?: 'div' | 'fieldset' | undefined
  legend?: string | undefined
  controlClassName?: string | undefined
  children: ReactNode
}) {
  const controlClasses = cn('ui-field-control', controlClassName)
  const body = (
    <>
      {children}
      {hint ? <small className="ui-field-hint">{hint}</small> : null}
    </>
  )
  return (
    <div className="ui-form-field">
      {htmlFor ? (
        <label className="ui-setting-row-label" htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <span className="ui-setting-row-label">{label}</span>
      )}
      {controlAs === 'fieldset' ? (
        <fieldset className={controlClasses}>
          {legend ? <legend className="sr-only">{legend}</legend> : null}
          {body}
        </fieldset>
      ) : (
        <div className={controlClasses}>{body}</div>
      )}
      {error ? (
        <span className="ui-field-error" id={errorId} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  )
}

export function CollectionHeader({
  title,
  count,
  countLabel,
  action,
}: {
  title: string
  count?: number | undefined
  countLabel?: string | undefined
  action?: ReactNode | undefined
}) {
  return (
    <div className="ui-collection-header">
      <div className="ui-collection-heading">
        <h2>{title}</h2>
        {count !== undefined ? (
          <span className="ui-collection-count" role="status" aria-label={countLabel}>
            {count}
          </span>
        ) : null}
      </div>
      {action}
    </div>
  )
}
