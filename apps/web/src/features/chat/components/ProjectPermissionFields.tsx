import { useId, type RefObject } from 'react'
import { ShieldAlert } from 'lucide-react'
import type { ExecutionMode } from '@/api'
import { Badge, Checkbox, RadioCardGroup, RadioCardItem } from '@/components'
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
  confirmCheckRef?: RefObject<HTMLElement | null>
  disabled: boolean
  onChange: (mode: ExecutionMode) => void
  onFullAutoConfirmChange: (checked: boolean) => void
  onReset: () => void
}) {
  const headingId = useId()
  const readOnlyPlatform = supportedModes.length === 1 && supportedModes[0] === 'read_only'
  const isCustom = value !== platformDefault

  return (
    <fieldset className="project-perm-panel" disabled={disabled} aria-labelledby={headingId}>
      <div className="project-perm-header">
        <span id={headingId} className="ui-field-label">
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

      <RadioCardGroup
        aria-labelledby={headingId}
        value={value}
        disabled={disabled}
        onValueChange={(next) => onChange(next as ExecutionMode)}
      >
        {EXECUTION_MODES.map((mode) => {
          const item = executionModeMeta[mode]
          const supported = supportedModes.includes(mode)
          const checked = value === mode
          const isPlatformDefault = mode === platformDefault
          return (
            <RadioCardItem
              key={mode}
              value={mode}
              checked={checked}
              disabled={disabled || !supported}
              tone={item.tone === 'warning' ? 'warning' : 'default'}
              icon={<ExecutionModeIcon mode={mode} />}
              title={item.label}
              description={item.description}
              badges={
                <>
                  {isPlatformDefault ? <Badge variant="secondary">平台默认</Badge> : null}
                  {mode === 'full_auto' && supported ? (
                    <Badge variant="warning">高风险</Badge>
                  ) : null}
                  {!supported ? <Badge variant="muted">当前平台不可用</Badge> : null}
                </>
              }
            />
          )
        })}
      </RadioCardGroup>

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
              <Checkbox
                ref={confirmCheckRef}
                className="data-[checked]:border-warning data-[checked]:bg-warning data-[checked]:text-warning-ink"
                checked={fullAutoConfirmed}
                disabled={disabled}
                onCheckedChange={(checked) => onFullAutoConfirmChange(checked)}
              />
              <span>我了解风险，允许该项目新建对话默认使用「完全自动」</span>
            </label>
          ) : null}
        </div>
      ) : null}

      <small className="ui-field-hint">
        {readOnlyPlatform
          ? '当前平台仅支持只读工作区；新建项目对话均以只读模式运行。'
          : '仅作为该项目新建对话的默认权限，不影响已有对话；在聊天输入栏仍可按会话单独切换。'}
      </small>
    </fieldset>
  )
}
