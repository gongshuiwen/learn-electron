import { useId, type RefObject } from 'react'
import { Check } from 'lucide-react'
import type { ProjectColor } from '@/api'
import { FieldLabel, Input } from '@/components'
import { projectBadgeHueLabels, projectBadgeHues } from '../state/project-badges'

export interface ProjectBadgeControls {
  shortName: string
  previewAbbr: string
  selectedColor: ProjectColor | undefined
  autoHue: ProjectColor
  hasCustomBadge: boolean
  showShortError: boolean
  disabled: boolean
  onShortNameChange: (value: string) => void
  onShortNameBlur: () => void
  onSelectColor: (color: ProjectColor | undefined) => void
  onResetBadge: () => void
}

export function ProjectHueDot({ hue }: { hue: ProjectColor }) {
  return <span className="project-hue-dot" data-hue={hue} aria-hidden="true" />
}

function ShortNameInput({
  id,
  badge,
  inputRef,
  compact = false,
}: {
  id: string
  badge: ProjectBadgeControls
  inputRef?: RefObject<HTMLInputElement | null>
  compact?: boolean
}) {
  return (
    <Input
      ref={inputRef}
      id={id}
      className={
        compact
          ? 'h-[30px] w-[76px] text-center font-mono font-semibold tracking-[0.04em] uppercase'
          : 'text-center font-mono font-semibold tracking-[0.04em] uppercase'
      }
      type="text"
      aria-label="短名（1–2 字符）"
      value={badge.shortName}
      placeholder={badge.previewAbbr}
      disabled={badge.disabled}
      aria-invalid={badge.showShortError}
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      onChange={(event) => badge.onShortNameChange(event.currentTarget.value)}
      onBlur={badge.onShortNameBlur}
    />
  )
}

function ProjectHuePalette({ badge }: { badge: ProjectBadgeControls }) {
  return (
    <div
      data-slot="project-palette-row"
      className="-mt-1 flex flex-wrap items-center justify-between gap-2"
    >
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="项目徽标颜色">
        <span className="me-1 text-xs leading-4 font-medium text-muted-foreground">色标</span>
        <button
          type="button"
          className="inline-flex h-[26px] items-center gap-1.5 rounded-md border border-border bg-card px-2 text-xs text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground disabled:opacity-50 aria-pressed:border-primary-text/25 aria-pressed:bg-primary-soft aria-pressed:font-medium aria-pressed:text-foreground"
          aria-pressed={badge.selectedColor === undefined}
          disabled={badge.disabled}
          onClick={() => badge.onSelectColor(undefined)}
        >
          <ProjectHueDot hue={badge.autoHue} />
          <span>自动</span>
        </button>
        <div className="flex items-center gap-1.5">
          {projectBadgeHues.map((hue) => (
            <button
              key={hue}
              type="button"
              className="project-hue-swatch group grid size-[26px] place-items-center rounded-md inset-ring inset-ring-current/20 transition-[transform,box-shadow] duration-100 enabled:hover:-translate-y-px disabled:opacity-50 aria-pressed:ring-[1.5px] aria-pressed:ring-current aria-pressed:ring-offset-[1.5px] aria-pressed:ring-offset-background aria-pressed:inset-ring-[1.5px] aria-pressed:inset-ring-current"
              data-hue={hue}
              aria-pressed={badge.selectedColor === hue}
              aria-label={projectBadgeHueLabels[hue]}
              title={projectBadgeHueLabels[hue]}
              disabled={badge.disabled}
              onClick={() => badge.onSelectColor(hue)}
            >
              <Check
                className="size-[13px] opacity-0 transition-opacity duration-100 group-aria-pressed:opacity-100"
                aria-hidden="true"
                strokeWidth={2.4}
              />
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        className="rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground transition-[opacity,background-color,color] duration-100 hover:bg-accent hover:text-foreground disabled:opacity-50 data-[visible=false]:pointer-events-none data-[visible=false]:invisible data-[visible=false]:opacity-0"
        data-visible={badge.hasCustomBadge ? 'true' : 'false'}
        disabled={badge.disabled || !badge.hasCustomBadge}
        tabIndex={badge.hasCustomBadge ? 0 : -1}
        onClick={badge.onResetBadge}
      >
        恢复默认
      </button>
    </div>
  )
}

export function ProjectIdentityFields({
  name,
  nameLimit,
  showNameError,
  nameInputRef,
  shortInputRef,
  onNameChange,
  onNameBlur,
  badge,
}: {
  name: string
  nameLimit: number
  showNameError: boolean
  nameInputRef: RefObject<HTMLInputElement | null>
  shortInputRef: RefObject<HTMLInputElement | null>
  onNameChange: (value: string) => void
  onNameBlur: () => void
  badge: ProjectBadgeControls
}) {
  const baseId = useId()
  const nameId = `${baseId}-name`
  const shortId = `${baseId}-short`
  const trimmedLen = name.trim().length

  return (
    <section className="grid min-w-0 gap-2" aria-label="标识与色标">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_108px] gap-2.5 max-[680px]:grid-cols-[minmax(0,1fr)]">
        <div className="grid min-w-0 gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <FieldLabel as="label" htmlFor={nameId}>
              项目名称
            </FieldLabel>
            <span
              className="font-mono text-xs leading-4 text-muted-foreground tabular-nums data-[over=true]:text-destructive-text"
              data-over={trimmedLen > nameLimit || undefined}
            >
              {trimmedLen > 60 ? `${trimmedLen}/${nameLimit}` : ''}
            </span>
          </div>
          <Input
            ref={nameInputRef}
            id={nameId}
            type="text"
            value={name}
            placeholder="输入项目名称"
            disabled={badge.disabled}
            aria-invalid={showNameError}
            autoComplete="off"
            onChange={(event) => onNameChange(event.currentTarget.value)}
            onBlur={onNameBlur}
          />
          <div
            className="flex min-h-4 items-center text-xs leading-4 text-muted-foreground data-[state=empty]:invisible data-[state=error]:text-destructive-text"
            data-state={showNameError ? 'error' : 'empty'}
          >
            {showNameError ? `请输入项目名称（不超过 ${nameLimit} 字符）` : '\u00a0'}
          </div>
        </div>

        <div className="grid min-w-0 gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <FieldLabel as="label" htmlFor={shortId}>
              短名
            </FieldLabel>
            <span
              className="font-mono text-xs leading-4 text-muted-foreground tabular-nums"
              aria-hidden="true"
            >
              1–2 字
            </span>
          </div>
          <ShortNameInput id={shortId} badge={badge} inputRef={shortInputRef} />
          <div
            className="flex min-h-4 items-center text-xs leading-4 text-muted-foreground data-[state=empty]:invisible data-[state=error]:text-destructive-text"
            data-state={badge.showShortError ? 'error' : 'empty'}
          >
            {badge.showShortError ? '最多 2 字符' : '\u00a0'}
          </div>
        </div>
      </div>

      <ProjectHuePalette badge={badge} />
    </section>
  )
}

export function ProjectCreateBadgePopover({
  badge,
  shortInputRef,
}: {
  badge: ProjectBadgeControls
  shortInputRef: RefObject<HTMLInputElement | null>
}) {
  const shortId = useId()
  return (
    <div className="mb-2.5 grid gap-2.5 rounded-lg border border-border bg-background p-3">
      <div className="flex items-center gap-2.5">
        <FieldLabel as="label" htmlFor={shortId}>
          短名
        </FieldLabel>
        <ShortNameInput id={shortId} badge={badge} inputRef={shortInputRef} compact />
        <span
          className="text-xs text-muted-foreground data-[error=true]:text-destructive-text"
          data-error={badge.showShortError || undefined}
        >
          {badge.showShortError ? '短名最多 2 个字符' : '1–2 字符，留空自动生成'}
        </span>
      </div>
      <ProjectHuePalette badge={badge} />
    </div>
  )
}
