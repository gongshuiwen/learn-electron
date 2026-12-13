import { useId, type RefObject } from 'react'
import { ShieldAlert } from 'lucide-react'
import type { ExecutionMode } from '@/api'
import {
  Badge,
  Button,
  Checkbox,
  FieldDescription,
  FieldLegend,
  FieldSet,
  InlineBanner,
  Label,
  RadioCardGroup,
  RadioCardItem,
  StatusBadge,
} from '@/components'
import { EXECUTION_MODES, executionModeMeta } from '../state/execution-mode'
import { ExecutionModeIcon } from './PermissionPicker'

export function ProjectPermissionFields({
  value,
  platformDefault,
  supportedModes,
  hasDefaultAcp = false,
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
  hasDefaultAcp?: boolean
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
    <FieldSet
      className="m-0 min-w-0 gap-2 border-0 p-0"
      disabled={disabled}
      aria-labelledby={headingId}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <FieldLegend
          id={headingId}
          variant="label"
          className="mb-0 text-xs leading-4 font-semibold text-muted-foreground"
        >
          新对话默认执行权限
        </FieldLegend>
        <Button
          variant="ghost"
          size="xs"
          className="h-auto rounded-sm px-1.5 py-0.5 font-normal text-muted-foreground transition-[opacity,background-color,color] hover:text-foreground data-[visible=false]:pointer-events-none data-[visible=false]:invisible data-[visible=false]:opacity-0"
          data-visible={isCustom ? 'true' : 'false'}
          tabIndex={isCustom ? 0 : -1}
          disabled={disabled || !isCustom}
          onClick={onReset}
        >
          恢复平台默认
        </Button>
      </div>

      {hasDefaultAcp ? (
        <InlineBanner kind="info" flush className="text-xs">
          当前项目默认使用外部 ACP
          代理：仅「全自动」会自动放行代理请求，其余档位均按代理请求逐次确认；代理自身工作模式需在对话输入栏调整。
        </InlineBanner>
      ) : null}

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
                    <StatusBadge tone="warning">高风险</StatusBadge>
                  ) : null}
                  {!supported ? <Badge variant="secondary">当前平台不可用</Badge> : null}
                </>
              }
            />
          )
        })}
      </RadioCardGroup>

      {value === 'full_auto' ? (
        <InlineBanner
          kind="warn"
          flush
          role="note"
          className="gap-2 py-2.5 text-xs text-warning-text"
        >
          <ShieldAlert aria-hidden="true" />
          <div className="grid min-w-0 gap-2">
            <p className="m-0">
              新建该项目对话将默认自动修改、删除文件并执行本机命令，无系统沙箱隔离，命令以当前用户权限运行并可访问项目外文件与网络。
            </p>
            {needsFullAutoConfirm ? (
              <Label className="cursor-pointer text-xs leading-normal text-foreground">
                <Checkbox
                  ref={confirmCheckRef}
                  className="data-[checked]:border-warning data-[checked]:bg-warning data-[checked]:text-warning-foreground"
                  checked={fullAutoConfirmed}
                  disabled={disabled}
                  onCheckedChange={(checked) => onFullAutoConfirmChange(checked)}
                />
                <span>我了解风险，允许该项目新建对话默认使用「全自动」</span>
              </Label>
            ) : null}
          </div>
        </InlineBanner>
      ) : null}

      <FieldDescription className="text-xs leading-[1.45]">
        {readOnlyPlatform
          ? '当前平台仅支持只读工作区；新建项目对话均以只读模式运行。'
          : '仅作为该项目新建对话的默认权限，不影响已有对话；在聊天输入栏仍可按会话单独切换。'}
      </FieldDescription>
    </FieldSet>
  )
}
