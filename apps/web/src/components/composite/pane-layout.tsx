import type { ComponentProps, ReactNode, Ref } from 'react'
import { ChevronLeft, CircleAlert, X } from 'lucide-react'
import { cn } from '@/lib'
import { Button } from '../ui/button'
import { Label } from '../ui/label'
import { TabsList, TabsTrigger } from '../ui/tabs'
import { StatusDot } from './status'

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
      className={cn('grid shrink-0 gap-2 px-6 pt-3 pb-1 max-[680px]:px-3.5', className)}
      {...props}
    />
  )
}

export function CatalogScroll({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="catalog-scroll"
      className={cn(
        'thin-scroll scroll-fade-y min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-2 pb-3 [scrollbar-gutter:stable] max-[680px]:px-3.5',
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
        'divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-2xs dark:inset-ring dark:inset-ring-foreground/5 [&>[data-slot=form-field]]:px-4 [&>[data-slot=form-field]]:py-3 [&>[data-slot=form-field][data-error-slot]]:pb-1',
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
  backAriaLabel,
  onBack,
  meta,
  borderless = false,
  actions,
  onClose,
}: {
  title?: string | undefined
  headingRef?: Ref<HTMLHeadingElement> | undefined
  headingTabIndex?: number | undefined
  backAriaLabel?: string | undefined
  onBack?: (() => void) | undefined
  meta?: ReactNode | undefined
  borderless?: boolean | undefined
  actions?: ReactNode | undefined
  onClose?: (() => void) | undefined
}) {
  const isSubView = Boolean(onBack)
  const isRootMinimal = !isSubView && !actions
  const backText = backAriaLabel ?? '返回'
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

  if (isRootMinimal) {
    return (
      <header
        data-slot="pane-header"
        data-minimal=""
        className="flex h-10 shrink-0 items-center justify-end px-4 pt-2 max-[680px]:sr-only"
      >
        {title ? (
          <h1 ref={headingRef} tabIndex={headingTabIndex} className="sr-only focus:outline-none">
            {title}
          </h1>
        ) : null}
        {closeButton}
      </header>
    )
  }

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

  return (
    <header
      data-slot="pane-header"
      className={cn(
        'flex h-12 shrink-0 items-center justify-between gap-2 px-5 max-[680px]:h-11 max-[680px]:px-3.5',
        !borderless && 'border-b border-border/70',
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {isSubView ? (
          <Button
            variant="ghost"
            size="icon-sm"
            className="-ms-1.5 shrink-0 text-muted-foreground hover:text-foreground [&_svg]:size-4"
            aria-label={backText}
            title={backText}
            onClick={onBack}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
        ) : null}
        {heading}
        {meta ? (
          <div className="ms-1 flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground max-[680px]:hidden">
            {meta}
          </div>
        ) : null}
      </div>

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

export function PaneSubTabsBar({
  label,
  endSlot,
  children,
}: {
  label: string
  endSlot?: ReactNode | undefined
  children: ReactNode
}) {
  return (
    <div
      data-slot="pane-subtabs-bar"
      className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-border/70 px-6 max-[680px]:px-3.5"
    >
      <TabsList
        variant="line"
        aria-label={label}
        className="h-full gap-5 rounded-none p-0 group-data-horizontal/tabs:h-full"
      >
        {children}
      </TabsList>
      {endSlot ? <div className="flex min-w-0 shrink-0 items-center gap-2">{endSlot}</div> : null}
    </div>
  )
}

export function PaneSubTab({
  value,
  count,
  dirty,
  children,
}: {
  value: string
  count?: ReactNode | undefined
  dirty?: boolean | undefined
  children: ReactNode
}) {
  return (
    <TabsTrigger
      value={value}
      className="h-full flex-none gap-1.5 rounded-none border-0 px-0.5 py-0 text-sm font-medium text-muted-foreground hover:text-foreground data-active:text-foreground group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-0 group-data-horizontal/tabs:after:h-0.5 group-data-horizontal/tabs:after:bg-foreground forced-colors:data-active:after:border-b-2 forced-colors:data-active:after:border-[Highlight]"
    >
      <span>{children}</span>
      {count !== undefined ? (
        <span className="rounded-full bg-secondary px-1.5 py-0 text-xs leading-4 font-normal text-muted-foreground tabular-nums">
          {count}
        </span>
      ) : null}
      {dirty !== undefined ? (
        <StatusDot
          kind="active"
          className={cn('size-1.5 transition-opacity duration-100', !dirty && 'opacity-0')}
          aria-hidden={!dirty || undefined}
          title={dirty ? '有未保存更改' : undefined}
        />
      ) : null}
    </TabsTrigger>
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
      data-error-slot={errorId ? '' : undefined}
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
