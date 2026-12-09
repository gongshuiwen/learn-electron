import { useId, type RefObject } from 'react'
import { Check } from 'lucide-react'
import type { ProjectColor } from '@/api'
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
}: {
  id: string
  badge: ProjectBadgeControls
  inputRef?: RefObject<HTMLInputElement | null>
}) {
  return (
    <input
      ref={inputRef}
      id={id}
      className="project-field-input project-short-name-input"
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
    <div className="project-palette-row">
      <div className="project-palette-controls" role="group" aria-label="项目徽标颜色">
        <span className="project-palette-label">色标</span>
        <button
          type="button"
          className="project-hue-auto-btn"
          aria-pressed={badge.selectedColor === undefined}
          disabled={badge.disabled}
          onClick={() => badge.onSelectColor(undefined)}
        >
          <ProjectHueDot hue={badge.autoHue} />
          <span>自动</span>
        </button>
        <div className="project-hue-swatches">
          {projectBadgeHues.map((hue) => (
            <button
              key={hue}
              type="button"
              className="project-hue-swatch"
              data-hue={hue}
              aria-pressed={badge.selectedColor === hue}
              aria-label={projectBadgeHueLabels[hue]}
              title={projectBadgeHueLabels[hue]}
              disabled={badge.disabled}
              onClick={() => badge.onSelectColor(hue)}
            >
              <Check aria-hidden="true" strokeWidth={2.4} />
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        className="project-reset-badge-btn"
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
    <section className="project-dialog-section" aria-label="标识与色标">
      <div className="project-identity-grid">
        <div className="project-field-group">
          <div className="project-field-label-row">
            <label className="ui-field-label" htmlFor={nameId}>
              项目名称
            </label>
            <span className="project-field-counter" data-over={trimmedLen > nameLimit || undefined}>
              {trimmedLen > 60 ? `${trimmedLen}/${nameLimit}` : ''}
            </span>
          </div>
          <input
            ref={nameInputRef}
            id={nameId}
            className="project-field-input"
            type="text"
            value={name}
            placeholder="输入项目名称"
            disabled={badge.disabled}
            aria-invalid={showNameError}
            autoComplete="off"
            onChange={(event) => onNameChange(event.currentTarget.value)}
            onBlur={onNameBlur}
          />
          <div className="project-feedback-slot" data-state={showNameError ? 'error' : 'empty'}>
            {showNameError ? `请输入项目名称（不超过 ${nameLimit} 字符）` : '\u00a0'}
          </div>
        </div>

        <div className="project-field-group">
          <div className="project-field-label-row">
            <label className="ui-field-label" htmlFor={shortId}>
              短名
            </label>
            <span className="project-field-counter" aria-hidden="true">
              1–2 字
            </span>
          </div>
          <ShortNameInput id={shortId} badge={badge} inputRef={shortInputRef} />
          <div
            className="project-feedback-slot"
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
    <div className="project-create-badge-popover">
      <div className="project-create-badge-pop-row">
        <label className="ui-field-label" htmlFor={shortId}>
          短名
        </label>
        <ShortNameInput id={shortId} badge={badge} inputRef={shortInputRef} />
        <span
          className="project-create-badge-pop-hint"
          data-error={badge.showShortError || undefined}
        >
          {badge.showShortError ? '短名最多 2 个字符' : '1–2 字符，留空自动生成'}
        </span>
      </div>
      <ProjectHuePalette badge={badge} />
    </div>
  )
}
