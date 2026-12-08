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
      className="turn-rail"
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
      <div className="turn-rail-ticks">
        {turns.map((turn) => {
          const isActive = turn.turnNumber === currentTurn
          return (
            <button
              key={turn.key}
              type="button"
              className="turn-rail-tick"
              data-active={isActive || undefined}
              aria-label={`跳至第 ${turn.turnNumber} 轮`}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => handleLocate(turn.turnNumber)}
            >
              <span className="turn-rail-bar" aria-hidden="true" />
            </button>
          )
        })}
      </div>
      {open ? (
        <div className="turn-rail-popover" role="list" aria-label="轮次列表">
          {turns.map((turn) => {
            const isActive = turn.turnNumber === currentTurn
            const preview = summarizeTurnPreview(turn)
            return (
              <button
                key={turn.key}
                type="button"
                role="listitem"
                className="turn-rail-item"
                data-active={isActive || undefined}
                title={preview}
                onClick={() => handleLocate(turn.turnNumber)}
              >
                <span className="turn-rail-index">#{turn.turnNumber}</span>
                <span className="turn-rail-preview">{preview}</span>
              </button>
            )
          })}
        </div>
      ) : null}
    </nav>
  )
}
