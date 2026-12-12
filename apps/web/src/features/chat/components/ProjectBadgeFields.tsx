import { useId, type RefObject } from 'react'
import { Check } from 'lucide-react'
import type { ProjectColor } from '@/api'
import { Button, Field, FieldLabel, Input, ToggleGroup, ToggleGroupItem } from '@/components'
import { cn } from '@/lib'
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

function ProjectHuePalette({
  badge,
  surface = 'card',
}: {
  badge: ProjectBadgeControls
  surface?: 'card' | 'background'
}) {
  return (
    <div
      data-slot="project-palette-row"
      className="-mt-1 flex flex-wrap items-center justify-between gap-2"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="me-1 text-xs leading-4 font-medium text-foreground">色标</span>
        <ToggleGroup
          spacing={1.5}
          disabled={badge.disabled}
          value={[badge.selectedColor ?? 'auto']}
          aria-label="项目徽标颜色"
          className="flex-wrap gap-1.5"
          onValueChange={(next) => {
            const selected = next[0]
            if (!selected) return
            badge.onSelectColor(selected === 'auto' ? undefined : (selected as ProjectColor))
          }}
        >
          <ToggleGroupItem
            value="auto"
            variant="outline"
            size="sm"
            className="h-[26px] min-w-0 gap-1.5 rounded-md px-2 text-xs font-normal shadow-none aria-pressed:border-input aria-pressed:bg-selected aria-pressed:text-foreground"
          >
            <ProjectHueDot hue={badge.autoHue} />
            <span>自动</span>
          </ToggleGroupItem>
          {projectBadgeHues.map((hue) => (
            <ToggleGroupItem
              key={hue}
              value={hue}
              data-hue={hue}
              aria-label={projectBadgeHueLabels[hue]}
              title={projectBadgeHueLabels[hue]}
              className={cn(
                'project-hue-swatch group grid size-[26px] min-w-0 place-items-center rounded-md bg-(--swatch-bg) p-0 text-(--swatch-fg) inset-ring inset-ring-current/20 transition-[transform,box-shadow] duration-100 hover:bg-(--swatch-bg) hover:text-(--swatch-fg) enabled:hover:-translate-y-px aria-pressed:bg-(--swatch-bg) aria-pressed:text-(--swatch-fg) aria-pressed:ring-[1.5px] aria-pressed:ring-current aria-pressed:ring-offset-[1.5px] aria-pressed:inset-ring-[1.5px] aria-pressed:inset-ring-current aria-pressed:enabled:hover:bg-(--swatch-bg)',
                surface === 'card'
                  ? 'aria-pressed:ring-offset-card'
                  : 'aria-pressed:ring-offset-background',
              )}
            >
              <Check
                className="size-[13px] opacity-0 transition-opacity duration-100 group-aria-pressed:opacity-100"
                aria-hidden="true"
                strokeWidth={2.4}
              />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <Button
        variant="ghost"
        size="xs"
        className="h-auto rounded-sm px-1.5 py-0.5 font-normal text-muted-foreground transition-[opacity,background-color,color] hover:text-foreground data-[visible=false]:pointer-events-none data-[visible=false]:invisible data-[visible=false]:opacity-0"
        data-visible={badge.hasCustomBadge ? 'true' : 'false'}
        disabled={badge.disabled || !badge.hasCustomBadge}
        tabIndex={badge.hasCustomBadge ? 0 : -1}
        onClick={badge.onResetBadge}
      >
        恢复默认
      </Button>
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
        <Field className="min-w-0 gap-1.5" data-invalid={showNameError || undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor={nameId} className="text-xs leading-4 font-medium text-foreground">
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
        </Field>

        <Field className="min-w-0 gap-1.5" data-invalid={badge.showShortError || undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor={shortId} className="text-xs leading-4 font-medium text-foreground">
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
        </Field>
      </div>

      <ProjectHuePalette badge={badge} surface="card" />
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
        <FieldLabel htmlFor={shortId} className="text-xs leading-4 font-medium text-foreground">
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
      <ProjectHuePalette badge={badge} surface="background" />
    </div>
  )
}
