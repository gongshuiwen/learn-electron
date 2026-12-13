import { PanelRight } from 'lucide-react'
import { Button, StatusDot, Tooltip, TooltipContent, TooltipTrigger } from '@/components'
import { cn, shiftedShortcutLabel } from '@/lib'
import type { WorkbenchController } from '../state/use-workbench'

export function WorkbenchToggleButton({
  workbench,
  disabled = false,
}: {
  workbench: WorkbenchController
  disabled?: boolean
}) {
  const count = workbench.artifacts.length
  const available = workbench.available
  const expanded = available && workbench.open
  const pending = available && Boolean(workbench.pendingArtifact)
  const noun = workbench.isProjectWorkspace ? '工作台' : '产物画布'
  const label = expanded ? `收起${noun}` : `展开${noun}`
  const shortcut = shiftedShortcutLabel('E')
  const tooltip = !available
    ? '当前对话暂无可预览产物'
    : workbench.isProjectWorkspace
      ? `${label} (${shortcut})${count > 0 ? ` · ${count} 项产物` : ''}${pending ? '（待审批）' : ''}`
      : `${label} (${shortcut}) · ${workbench.previewBlocks.length + count} 项内容`

  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex shrink-0" />}>
        <Button
          variant="ghost"
          size="icon-sm"
          data-slot="inspector-toggle"
          data-count={count}
          className={cn(
            'relative text-muted-foreground',
            expanded && 'bg-selected text-foreground enabled:hover:bg-selected',
            !available && 'disabled:opacity-35',
          )}
          aria-expanded={expanded}
          aria-label={label}
          disabled={disabled || !available}
          onClick={workbench.toggle}
        >
          <PanelRight strokeWidth={1.7} aria-hidden="true" />
          {pending ? (
            <StatusDot
              kind="warn"
              pulse
              data-slot="inspector-pending-dot"
              className="pointer-events-none absolute top-1 end-1"
            />
          ) : null}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{tooltip}</TooltipContent>
    </Tooltip>
  )
}
