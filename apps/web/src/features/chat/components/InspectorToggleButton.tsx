import { PanelRight } from 'lucide-react'
import { Button, StatusDot, Tooltip, TooltipContent, TooltipTrigger } from '@/components'
import { cn } from '@/lib'
import type { InspectorController } from '../state/use-inspector'

export function InspectorToggleButton({
  inspector,
  hasConversation,
  disabled = false,
}: {
  inspector: InspectorController
  hasConversation: boolean
  disabled?: boolean
}) {
  const count = hasConversation ? inspector.artifacts.length : 0
  const available = count > 0
  const expanded = available && inspector.open
  const pending = available && Boolean(inspector.pendingArtifact)
  const label = expanded ? '收起随行审阅台' : '展开随行审阅台'
  const tooltip = !available
    ? '当前会话暂无审阅产物'
    : `${label} · ${count} 项产物${pending ? '（待审批）' : ''}`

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
          onClick={inspector.toggle}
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
