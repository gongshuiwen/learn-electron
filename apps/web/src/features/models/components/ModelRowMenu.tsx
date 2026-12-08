import { useRef } from 'react'
import { Ellipsis } from 'lucide-react'
import type { ModelDefinition } from '@/api'
import { Select, useDismissableLayer } from '@/components'

const contextPresets = [
  [32768, '32K'],
  [65536, '64K'],
  [131072, '128K'],
  [200000, '200K'],
  [400000, '400K'],
  [1000000, '1M'],
] as const

export function ModelRowMenu({
  model,
  open,
  disabled,
  onToggleOpen,
  onClose,
  onChange,
  onRemove,
}: {
  model: ModelDefinition
  open: boolean
  disabled: boolean
  onToggleOpen: () => void
  onClose: () => void
  onChange: (patch: {
    supportsImages?: boolean
    supportsThinking?: boolean
    contextWindow?: number
  }) => void
  onRemove: () => void
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const close = (restoreFocus = false) => {
    onClose()
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }

  const { onBlur } = useDismissableLayer({
    open,
    refs: [panelRef, triggerRef],
    onDismiss: (reason) => close(reason === 'escape'),
  })

  const hasPreset = contextPresets.some(([value]) => value === model.contextWindow)
  const supportsImages = Boolean(model.supportsImages)
  const supportsThinking = Boolean(model.thinkingLevels?.length)

  return (
    <div className="model-row-menu-anchor">
      <button
        ref={triggerRef}
        type="button"
        className="icon-button model-row-more"
        data-pin={open || undefined}
        aria-label={`${model.name}的参数设置`}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={onToggleOpen}
      >
        <Ellipsis aria-hidden="true" />
      </button>

      {open ? (
        <div
          ref={panelRef}
          className="details-menu-panel model-row-popover"
          role="dialog"
          aria-label={`${model.name} 参数`}
          onBlur={onBlur}
        >
          <p className="model-row-popover-title" title={model.name}>
            {model.name}
          </p>

          <button
            type="button"
            role="switch"
            aria-checked={supportsImages}
            className="model-row-switch-item"
            disabled={disabled}
            onClick={() => onChange({ supportsImages: !supportsImages })}
          >
            <span>支持图片输入</span>
            <span className="model-row-switch" data-checked={supportsImages} aria-hidden="true">
              <span className="model-row-switch-thumb" />
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={supportsThinking}
            className="model-row-switch-item"
            disabled={disabled}
            onClick={() => onChange({ supportsThinking: !supportsThinking })}
          >
            <span>支持思考等级</span>
            <span className="model-row-switch" data-checked={supportsThinking} aria-hidden="true">
              <span className="model-row-switch-thumb" />
            </span>
          </button>

          <div className="model-row-ctx-item">
            <label htmlFor={`model-ctx-${model.id}`}>上下文长度</label>
            <Select
              id={`model-ctx-${model.id}`}
              aria-label="上下文长度"
              value={String(model.contextWindow)}
              disabled={disabled}
              onChange={(event) => onChange({ contextWindow: Number(event.target.value) })}
            >
              {!hasPreset ? (
                <option value={String(model.contextWindow)}>{model.contextWindow}</option>
              ) : null}
              {contextPresets.map(([value, label]) => (
                <option key={value} value={String(value)}>
                  {label}
                </option>
              ))}
            </Select>
          </div>

          <hr className="menu-separator" />

          <button
            type="button"
            className="model-row-remove"
            disabled={disabled}
            onClick={() => {
              close(false)
              onRemove()
            }}
          >
            移除此模型
          </button>
        </div>
      ) : null}
    </div>
  )
}
