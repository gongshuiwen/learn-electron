import type { ComponentProps, ReactNode, Ref } from 'react'
import { ChevronLeft, CircleAlert, X } from 'lucide-react'
import { cn } from '@/lib'
import { Button } from '../ui/button'
import { Label } from '../ui/label'

export function PaneColumn({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="pane-column"
      className={cn('flex min-h-0 min-w-0 flex-1 flex-col', className)}
      {...props}
    />
  )
}

export function PaneBody({
  stack = false,
  scrollFade = false,
  className,
  ...props
}: ComponentProps<'div'> & {
  stack?: boolean | undefined
  scrollFade?: boolean | undefined
}) {
  return (
    <div
      data-slot="pane-body"
      className={cn(
        'thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-4 [scrollbar-gutter:stable] max-[680px]:px-3.5 max-[680px]:pt-3 max-[680px]:pb-4',
        stack && 'flex flex-col gap-5',
        scrollFade && 'scroll-fade-y',
        className,
      )}
      {...props}
    />
  )
}

export function PaneFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="pane-footer"
      className={cn(
        'mt-auto flex min-h-[53px] shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border/70 bg-sidebar px-6 py-2.5 dark:bg-background max-[680px]:px-3.5 [&>[data-slot=inline-status]]:flex-[1_1_94px]',
        className,
      )}
      {...props}
    />
  )
}

export function DetailToolbar({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="detail-toolbar"
      className={cn(
        'grid shrink-0 gap-2 border-b border-border/70 px-6 py-3 max-[680px]:px-3.5',
        className,
      )}
      {...props}
    />
  )
}

export function CatalogScroll({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="catalog-scroll"
      className={cn(
        'thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2 [scrollbar-gutter:stable]',
        className,
      )}
      {...props}
    />
  )
}

export function SettingRows({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="setting-rows"
      className={cn(
        'divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-2xs dark:inset-ring dark:inset-ring-foreground/5',
        className,
      )}
      {...props}
    />
  )
}

export function CollectionSection({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      data-slot="collection-section"
      className={cn('grid min-w-0 gap-2', className)}
      {...props}
    />
  )
}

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
  const hideOnCompact = !isBreadcrumb && !actions
  const heading = title ? (
    <h1
      ref={headingRef}
      tabIndex={headingTabIndex}
      className="min-w-0 truncate text-base font-semibold text-foreground focus:outline-none"
      title={title}
    >
      {title}
    </h1>
  ) : null
  const closeButton = onClose ? (
    <Button
      variant="ghost"
      size="icon-sm"
      data-slot="pane-close"
      className="text-muted-foreground"
      aria-label="关闭设置"
      title="关闭设置 (Esc)"
      onClick={onClose}
    >
      <X aria-hidden="true" />
    </Button>
  ) : null

  return (
    <header
      data-slot="pane-header"
      className={cn(
        'flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border/70 max-[680px]:h-11 max-[680px]:px-3.5',
        isBreadcrumb ? 'px-5' : 'px-6',
        hideOnCompact && 'max-[680px]:sr-only',
      )}
    >
      {isBreadcrumb ? (
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="gap-0.5 rounded-md px-1.5 font-normal text-muted-foreground hover:text-foreground [&_svg]:size-4"
            aria-label={backAriaLabel ?? `返回 ${backLabel}`}
            onClick={onBack}
          >
            <ChevronLeft aria-hidden="true" />
            <span>{backLabel}</span>
          </Button>
          {heading ? (
            <>
              <span
                className="shrink-0 text-xs text-muted-foreground opacity-60"
                aria-hidden="true"
              >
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
        <div className="relative flex shrink-0 items-center gap-1.5">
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
    <div
      data-slot="setting-row"
      className={cn(
        'grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-2.5 max-[680px]:grid-cols-[minmax(0,1fr)] max-[680px]:gap-2',
        className,
      )}
      {...props}
    >
      {hint ? (
        <div className="grid min-w-0 gap-0.5">
          <span className="text-sm leading-5 font-medium text-foreground">{label}</span>
          <small className="text-xs leading-[1.45] text-muted-foreground">{hint}</small>
        </div>
      ) : (
        <span className="text-sm leading-5 font-medium text-foreground">{label}</span>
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
  persistentHintId,
  labelAlign = 'control',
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
  persistentHintId?: string | undefined
  labelAlign?: 'control' | 'compact' | 'text' | 'inset'
  controlAs?: 'div' | 'fieldset' | undefined
  legend?: string | undefined
  controlClassName?: string | undefined
  children: ReactNode
}) {
  const controlClasses = cn('grid min-w-0 gap-1', controlClassName)
  const LabelTag = htmlFor ? Label : 'span'
  const body = (
    <>
      {children}
      {hint && persistentHintId ? (
        <span
          id={persistentHintId}
          className="text-xs leading-5 text-muted-foreground wrap-anywhere"
        >
          {hint}
        </span>
      ) : null}
      {errorId || error || (hint && !persistentHintId) ? (
        <div data-slot="field-message" className="grid min-h-5 text-xs leading-5 wrap-anywhere">
          {hint && !persistentHintId ? (
            <span
              className={cn('col-start-1 row-start-1 text-muted-foreground', error && 'invisible')}
            >
              {hint}
            </span>
          ) : null}
          {error ? (
            <span
              id={errorId}
              role="alert"
              className="col-start-1 row-start-1 flex items-start gap-1 text-destructive-text"
            >
              <CircleAlert className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" />
              {error}
            </span>
          ) : null}
        </div>
      ) : null}
    </>
  )
  return (
    <div
      data-slot="form-field"
      className={cn(
        'grid min-h-12 grid-cols-[100px_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5 py-2 max-[680px]:grid-cols-[minmax(0,1fr)]',
        errorId && 'pb-0',
      )}
    >
      <LabelTag
        htmlFor={htmlFor}
        className={cn(
          'self-start text-sm leading-5 font-medium text-foreground',
          labelAlign === 'control' && 'min-[680px]:mt-1.5',
          labelAlign === 'compact' && 'min-[680px]:mt-1',
          // 与文本域及卡片使用相同的边框取整，分数缩放下首行仍然对齐。
          labelAlign === 'inset' &&
            'min-[680px]:mt-2 min-[680px]:border-y min-[680px]:border-transparent',
        )}
      >
        {label}
      </LabelTag>
      {controlAs === 'fieldset' ? (
        <fieldset className={controlClasses}>
          {legend ? <legend className="sr-only">{legend}</legend> : null}
          {body}
        </fieldset>
      ) : (
        <div className={controlClasses}>{body}</div>
      )}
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
    <div data-slot="collection-header" className="flex items-center justify-between gap-2">
      <div className="flex items-baseline gap-1.5">
        <h2 className="text-xs leading-4 font-semibold text-muted-foreground">{title}</h2>
        {count !== undefined ? (
          <span
            className="text-xs text-muted-foreground tabular-nums"
            role="status"
            aria-label={countLabel}
          >
            {count}
          </span>
        ) : null}
      </div>
      {action}
    </div>
  )
}
