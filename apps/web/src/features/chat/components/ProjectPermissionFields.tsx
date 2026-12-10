import { useId, type RefObject } from 'react'
import { ShieldAlert } from 'lucide-react'
import type { ExecutionMode } from '@/api'
import { Badge, Checkbox, FieldLabel, RadioCardGroup, RadioCardItem } from '@/components'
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
    <fieldset
      className="m-0 grid min-w-0 gap-2 border-0 p-0"
      disabled={disabled}
      aria-labelledby={headingId}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <FieldLabel id={headingId}>新对话默认执行权限</FieldLabel>
        <button
          type="button"
          className="rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground transition-[opacity,background-color,color] duration-100 hover:bg-accent hover:text-foreground disabled:opacity-50 data-[visible=false]:pointer-events-none data-[visible=false]:invisible data-[visible=false]:opacity-0"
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
                    <Badge variant="secondary" className="bg-warning-soft text-warning-text">
                      高风险
                    </Badge>
                  ) : null}
                  {!supported ? <Badge variant="secondary">当前平台不可用</Badge> : null}
                </>
              }
            />
          )
        })}
      </RadioCardGroup>

      {value === 'full_auto' ? (
        <div
          className="grid gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2.5 text-xs leading-5 text-warning-text"
          role="note"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning-text" aria-hidden="true" />
            <p className="m-0 min-w-0 flex-1">
              新建该项目对话将默认自动修改、删除文件并执行本机命令，无系统沙箱隔离，命令以当前用户权限运行并可访问项目外文件与网络。
            </p>
          </div>
          {needsFullAutoConfirm ? (
            <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
              <Checkbox
                ref={confirmCheckRef}
                className="data-[checked]:border-warning data-[checked]:bg-warning data-[checked]:text-warning-foreground"
                checked={fullAutoConfirmed}
                disabled={disabled}
                onCheckedChange={(checked) => onFullAutoConfirmChange(checked)}
              />
              <span>我了解风险，允许该项目新建对话默认使用「完全自动」</span>
            </label>
          ) : null}
        </div>
      ) : null}

      <small className="text-xs leading-[1.45] text-muted-foreground">
        {readOnlyPlatform
          ? '当前平台仅支持只读工作区；新建项目对话均以只读模式运行。'
          : '仅作为该项目新建对话的默认权限，不影响已有对话；在聊天输入栏仍可按会话单独切换。'}
      </small>
    </fieldset>
  )
}
