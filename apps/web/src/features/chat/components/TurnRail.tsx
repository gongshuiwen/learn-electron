import { useEffect, useRef, useState } from 'react'
import type { ConversationTurn } from '../state/artifacts'

const POPOVER_ENTER_DELAY_MS = 120

function summarizeTurnPreview(turn: ConversationTurn): string {
  const text = turn.user?.content.replace(/\s+/gu, ' ').trim()
  if (text) return text
  const firstAttachment = turn.user?.attachments?.[0]?.name
  if (firstAttachment) return firstAttachment
  return `第 ${turn.turnNumber} 轮`
}

/**
 * 宽屏长对话右侧轮次刻度轨：
 * - 严格门控：仅在轮次数 ≥ 3 且消息流真实溢出滚动时挂载，宽屏门槛（≥ 960px）由容器查询控制；
 * - 悬停 120ms 延迟后或键盘聚焦时展开浮层目录，避免指针掠过滚动条时误触闪动。
 */
export function TurnRail({
  turns,
  activeTurn,
  canScroll,
  onLocateTurn,
}: {
  turns: readonly ConversationTurn[]
  activeTurn?: number | undefined
  canScroll: boolean
  onLocateTurn: (turnNumber: number) => void
}) {
  const [open, setOpen] = useState(false)
  const enterTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(enterTimer.current), [])

  if (turns.length < 3 || !canScroll) return null

  const currentTurn = activeTurn ?? turns.at(-1)?.turnNumber

  function close(): void {
    clearTimeout(enterTimer.current)
    setOpen(false)
  }

  function handleMouseEnter(): void {
    clearTimeout(enterTimer.current)
    enterTimer.current = setTimeout(() => setOpen(true), POPOVER_ENTER_DELAY_MS)
  }

  function handleLocate(turnNumber: number): void {
    close()
    onLocateTurn(turnNumber)
  }

  return (
    <nav
      className="turn-rail flex flex-col items-end gap-2 px-1 py-2.5 @max-[960px]/chat-primary:hidden"
      aria-label="轮次导航"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={close}
      onFocus={() => {
        clearTimeout(enterTimer.current)
        setOpen(true)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close()
      }}
    >
      <div className="no-scrollbar flex flex-col items-end gap-1.5 overflow-y-auto py-0.5">
        {turns.map((turn) => {
          const isActive = turn.turnNumber === currentTurn
          return (
            <button
              key={turn.key}
              type="button"
              className="group flex shrink-0 items-center px-0.5 py-[3px]"
              data-active={isActive || undefined}
              aria-label={`跳至第 ${turn.turnNumber} 轮`}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => handleLocate(turn.turnNumber)}
            >
              <span
                className="block h-[2.5px] w-[11px] rounded-full bg-input opacity-60 transition-[width,background-color,opacity] duration-150 motion-reduce:transition-none group-hover:w-[19px] group-hover:bg-primary-text group-hover:opacity-100 group-focus-visible:w-[19px] group-focus-visible:bg-primary-text group-focus-visible:opacity-100 group-data-[active=true]:w-[19px] group-data-[active=true]:bg-primary-text group-data-[active=true]:opacity-100"
                aria-hidden="true"
              />
            </button>
          )
        })}
      </div>
      {open ? (
        <div
          className="turn-rail-popover thin-scroll max-h-[min(320px,calc(100%-24px))] w-[228px] overflow-y-auto rounded-lg border border-border bg-card p-1.5"
          role="list"
          aria-label="轮次列表"
        >
          {turns.map((turn) => {
            const isActive = turn.turnNumber === currentTurn
            const preview = summarizeTurnPreview(turn)
            return (
              <button
                key={turn.key}
                type="button"
                role="listitem"
                className="group flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground data-[active=true]:bg-primary-soft data-[active=true]:font-medium data-[active=true]:text-primary-text"
                data-active={isActive || undefined}
                title={preview}
                onClick={() => handleLocate(turn.turnNumber)}
              >
                <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums group-data-[active=true]:text-current">
                  #{turn.turnNumber}
                </span>
                <span className="min-w-0 flex-1 truncate">{preview}</span>
              </button>
            )
          })}
        </div>
      ) : null}
    </nav>
  )
}
