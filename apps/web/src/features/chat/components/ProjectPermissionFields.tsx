import { useId, type RefObject } from 'react'
import { ShieldAlert } from 'lucide-react'
import type { ExecutionMode } from '@/api'
import { EXECUTION_MODES, executionModeMeta } from '../state/execution-mode'
import { ExecutionModeIcon } from './PermissionPicker'

export function ProjectPermissionFields({
  value,
  platformDefault,
  supportedModes,
  needsFullAutoConfirm,
  fullAutoConfirmed,
  confirmCheckRef,
  disabled,
  onChange,
  onFullAutoConfirmChange,
  onReset,
}: {
  value: ExecutionMode
  platformDefault: ExecutionMode
  supportedModes: readonly ExecutionMode[]
  needsFullAutoConfirm: boolean
  fullAutoConfirmed: boolean
  confirmCheckRef?: RefObject<HTMLInputElement | null>
  disabled: boolean
  onChange: (mode: ExecutionMode) => void
  onFullAutoConfirmChange: (checked: boolean) => void
  onReset: () => void
}) {
  const groupName = useId()
  const headingId = useId()
  const readOnlyPlatform = supportedModes.length === 1 && supportedModes[0] === 'read_only'
  const isCustom = value !== platformDefault

  return (
    <fieldset className="project-perm-panel" disabled={disabled} aria-labelledby={headingId}>
      <div className="project-perm-header">
        <span id={headingId} className="project-field-label">
          新对话默认执行权限
        </span>
        <button
          type="button"
          className="project-reset-link"
          data-visible={isCustom ? 'true' : 'false'}
          tabIndex={isCustom ? 0 : -1}
          disabled={disabled || !isCustom}
          onClick={onReset}
        >
          恢复平台默认
        </button>
      </div>

      <div className="project-perm-list">
        {EXECUTION_MODES.map((mode) => {
          const item = executionModeMeta[mode]
          const supported = supportedModes.includes(mode)
          const checked = value === mode
          const isPlatformDefault = mode === platformDefault
          return (
            <label
              key={mode}
              className="project-perm-option"
              data-checked={checked || undefined}
              data-disabled={!supported || undefined}
              data-tone={item.tone}
            >
              <input
                type="radio"
                className="project-perm-radio"
                name={groupName}
                value={mode}
                checked={checked}
                disabled={disabled || !supported}
                onChange={() => onChange(mode)}
              />
              <ExecutionModeIcon mode={mode} className="project-perm-icon" />
              <span className="project-perm-copy">
                <span className="project-perm-title-row">
                  <span className="project-perm-name">{item.label}</span>
                  {isPlatformDefault ? (
                    <span className="project-perm-badge" data-tone="neutral">
                      平台默认
                    </span>
                  ) : null}
                  {mode === 'full_auto' && supported ? (
                    <span className="project-perm-badge" data-tone="warning">
                      高风险
                    </span>
                  ) : null}
                  {!supported ? (
                    <span className="project-perm-badge" data-tone="muted">
                      当前平台不可用
                    </span>
                  ) : null}
                </span>
                <span className="project-perm-desc">{item.description}</span>
              </span>
            </label>
          )
        })}
      </div>

      {value === 'full_auto' ? (
        <div className="project-perm-warning" role="note">
          <div className="project-perm-warning-copy">
            <ShieldAlert className="project-perm-warning-icon" aria-hidden="true" />
            <p className="project-perm-warning-text">
              新建该项目对话将默认自动修改、删除文件并执行本机命令，无系统沙箱隔离，命令以当前用户权限运行并可访问项目外文件与网络。
            </p>
          </div>
          {needsFullAutoConfirm ? (
            <label className="project-perm-confirm">
              <input
                ref={confirmCheckRef}
                type="checkbox"
                className="project-perm-confirm-input"
                checked={fullAutoConfirmed}
                disabled={disabled}
                onChange={(event) => onFullAutoConfirmChange(event.currentTarget.checked)}
              />
              <span>我了解风险，允许该项目新建对话默认使用「完全自动」</span>
            </label>
          ) : null}
        </div>
      ) : null}

      <small className="field-hint">
        {readOnlyPlatform
          ? '当前平台仅支持只读工作区；新建项目对话均以只读模式运行。'
          : '仅作为该项目新建对话的默认权限，不影响已有对话；在聊天输入栏仍可按会话单独切换。'}
      </small>
    </fieldset>
  )
}
