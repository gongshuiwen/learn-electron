import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import type { Conversation, MovePinnedConversationRequest } from '@/api'
import { SidebarGripIcon } from '@/components'

type Drag = {
  id: string
  pointerId: number
  handle: HTMLButtonElement
  startY: number
  point?: { x: number; y: number }
}

export function PinnedConversationList({
  items,
  viewport,
  disabled,
  renderConversation,
  move,
}: {
  items: Conversation[]
  viewport: RefObject<HTMLElement | null>
  disabled: boolean
  renderConversation: (item: Conversation) => ReactNode
  move: (id: string, request: MovePinnedConversationRequest) => Promise<number>
}) {
  const list = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const frame = useRef(0)
  const [preview, setPreview] = useState<{
    id: string
    drop: MovePinnedConversationRequest | null
  } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  function locate(id: string, x: number, y: number) {
    const element = list.current
    const scroller = viewport.current
    if (!element || !scroller) return null
    const region = element.getBoundingClientRect()
    const visible = scroller.getBoundingClientRect()
    if (
      x < region.left ||
      x > region.right ||
      y < Math.max(region.top - 8, visible.top) ||
      y > Math.min(region.bottom + 8, visible.bottom)
    )
      return null

    const from = items.findIndex((item) => item.id === id)
    if (from < 0) return null
    const boundary = Array.from(element.children).findIndex((row) => {
      const { top, height } = row.getBoundingClientRect()
      return y < top + height / 2
    })
    const slot = boundary < 0 ? items.length : boundary
    const before = slot <= from
    const target = items[before ? slot : slot - 1]
    const drop: MovePinnedConversationRequest | null =
      target && target.id !== id
        ? { targetId: target.id, position: before ? 'before' : 'after' }
        : null
    const scrollUp = region.top < visible.top && y < visible.top + 28
    const scrollDown = region.bottom > visible.bottom && y > visible.bottom - 28
    return { drop, scroll: scrollUp ? -10 : scrollDown ? 10 : 0 }
  }

  function updatePreview() {
    frame.current = 0
    const session = drag.current
    if (!session?.point) return
    const place = locate(session.id, session.point.x, session.point.y)
    const drop = place?.drop ?? null
    setPreview((current) =>
      current?.id === session.id &&
      current.drop?.targetId === drop?.targetId &&
      current.drop?.position === drop?.position
        ? current
        : { id: session.id, drop },
    )
    const scroller = viewport.current
    if (place?.scroll && scroller) {
      const previous = scroller.scrollTop
      scroller.scrollBy({ top: place.scroll, behavior: 'instant' })
      if (scroller.scrollTop !== previous) frame.current = requestAnimationFrame(updatePreview)
    }
  }

  function start(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (disabled || !event.isPrimary || event.button !== 0 || drag.current) return
    const handle = event.currentTarget
    event.preventDefault()
    handle.focus({ preventScroll: true })
    handle.setPointerCapture(event.pointerId)
    drag.current = {
      id,
      pointerId: event.pointerId,
      handle,
      startY: event.clientY,
    }
  }

  function follow(event: PointerEvent<HTMLDivElement>) {
    const session = drag.current
    if (!session || event.pointerId !== session.pointerId) return
    if (!session.point && Math.abs(event.clientY - session.startY) < 4) return
    session.point = { x: event.clientX, y: event.clientY }
    if (!frame.current) frame.current = requestAnimationFrame(updatePreview)
  }

  function reset() {
    drag.current = null
    cancelAnimationFrame(frame.current)
    frame.current = 0
    setPreview(null)
  }

  async function commit(
    item: Conversation,
    drop: MovePinnedConversationRequest,
    handle: HTMLButtonElement,
  ) {
    if (disabled) return
    setAnnouncement('')
    const rank = await move(item.id, drop)
    if (!rank) return
    setAnnouncement(`「${item.title}」已移到置顶第 ${rank} 位`)
    requestAnimationFrame(() => {
      const owner = handle.ownerDocument
      if (
        handle.getClientRects().length &&
        (owner.activeElement === handle || owner.activeElement === owner.body)
      ) {
        handle.focus({ preventScroll: true })
        handle.scrollIntoView({ block: 'nearest' })
      }
    })
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const session = drag.current
    if (!session || event.pointerId !== session.pointerId) return
    const place = session.point ? locate(session.id, event.clientX, event.clientY) : null
    reset()
    const item = items.find(({ id }) => id === session.id)
    if (item && place?.drop) void commit(item, place.drop, session.handle)
  }

  function cancel(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === event.pointerId) reset()
  }

  return (
    <>
      <div
        ref={list}
        className="space-y-0.5"
        onPointerMove={follow}
        onPointerUp={finish}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      >
        {items.map((item, index) => (
          <div
            key={item.id}
            className="pinned-conversation relative data-[dragging]:opacity-50"
            data-dragging={preview?.id === item.id || undefined}
            data-drop={preview?.drop?.targetId === item.id ? preview.drop.position : undefined}
          >
            {renderConversation(item)}
            <button
              type="button"
              className="pin-drag-handle [&_svg]:size-[15px]"
              aria-label={`排序「${item.title}」`}
              title="拖动排序，或用上下方向键调整"
              aria-keyshortcuts="ArrowUp ArrowDown"
              aria-disabled={disabled || undefined}
              onPointerDown={(event) => start(event, item.id)}
              onKeyDown={(event) => {
                const session = drag.current
                if (session) {
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    reset()
                    if (session.handle.hasPointerCapture(session.pointerId))
                      session.handle.releasePointerCapture(session.pointerId)
                  }
                  return
                }
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                event.preventDefault()
                const up = event.key === 'ArrowUp'
                const target = items[index + (up ? -1 : 1)]
                if (target)
                  void commit(
                    item,
                    { targetId: target.id, position: up ? 'before' : 'after' },
                    event.currentTarget,
                  )
              }}
            >
              <SidebarGripIcon />
            </button>
          </div>
        ))}
      </div>
      <span className="sr-only" role="status">
        {announcement}
      </span>
    </>
  )
}
