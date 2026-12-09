import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type UIEvent,
} from 'react'

interface ScrollMetrics {
  scrolledTop: boolean
  scrolledBottom: boolean
  canScroll: boolean
  activeTurn: number | undefined
}

const initialScrollMetrics: ScrollMetrics = {
  scrolledTop: false,
  scrolledBottom: false,
  canScroll: false,
  activeTurn: undefined,
}

function measureScrollMetrics(element: HTMLElement, turnCount: number): ScrollMetrics {
  const { clientHeight, scrollHeight, scrollTop } = element
  if (!clientHeight) return initialScrollMetrics
  const maxScroll = Math.max(0, scrollHeight - clientHeight)
  const canScroll = maxScroll > 24
  const scrolledTop = scrollTop > 4
  const scrolledBottom = maxScroll - scrollTop > 6

  let activeTurn: number | undefined
  if (canScroll && turnCount >= 3) {
    const turns = element.querySelectorAll<HTMLElement>('.conversation-turn[data-turn]')
    const containerRect = element.getBoundingClientRect()
    const anchorY = containerRect.top + Math.min(120, clientHeight * 0.25)
    for (const turn of turns) {
      const num = Number(turn.dataset.turn)
      if (!Number.isFinite(num)) continue
      if (activeTurn === undefined || turn.getBoundingClientRect().top <= anchorY) {
        activeTurn = num
      } else {
        break
      }
    }
    if (maxScroll - scrollTop <= 4) {
      const lastNum = Number(turns[turns.length - 1]?.dataset.turn)
      if (Number.isFinite(lastNum)) activeTurn = lastNum
    }
  }

  return { scrolledTop, scrolledBottom, canScroll, activeTurn }
}

function hasOpenOverlay(): boolean {
  return Boolean(
    document.querySelector(
      '[data-slot="dialog-content"][data-open], [data-slot="alert-dialog-content"][data-open], [data-slot="sheet-content"][data-open], [data-slot="popover-content"][data-open], [data-slot="dropdown-menu-content"][data-open], [data-slot="context-menu-content"][data-open], [role="dialog"]:not([hidden]), [role="alertdialog"]:not([hidden]), [role="menu"]:not([hidden]), [role="listbox"]:not([hidden])',
    ),
  )
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

/**
 * 主会话消息流滚动控制钩子：
 * - 按会话持久化阅读偏移并在切回或视口恢复时精准还原；
 * - 流式输出时检测主动上翻手势/按键立即暂停贴底，仅在用户主动滚回底部或点击跳转后恢复；
 * - 顶层模态弹窗/菜单打开期间暂缓后台拉滚，关闭后自动补齐贴底；
 * - 实时追踪顶部/底部可滚动状态与当前视口对应轮次。
 */
export function useTranscriptScroll({
  conversationId,
  readingPositions,
  streaming,
  turnCount,
}: {
  conversationId: string
  readingPositions: RefObject<Map<string, number>>
  streaming: boolean
  turnCount: number
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  // null waits for layout, a number holds the clamped offset, and undefined is settled.
  const restoreOffset = useRef<number | null | undefined>(null)
  const lastScrollTop = useRef(0)
  const deferredAlign = useRef(false)
  const [showJump, setShowJump] = useState(false)
  const [metrics, setMetrics] = useState<ScrollMetrics>(initialScrollMetrics)

  function syncMetrics(element: HTMLElement | null, currentTurnCount = turnCount): void {
    if (!element) return
    const next = measureScrollMetrics(element, currentTurnCount)
    setMetrics((previous) =>
      previous.scrolledTop === next.scrolledTop &&
      previous.scrolledBottom === next.scrolledBottom &&
      previous.canScroll === next.canScroll &&
      previous.activeTurn === next.activeTurn
        ? previous
        : next,
    )
  }

  const syncMetricsOnLayout = useEffectEvent((element: HTMLElement | null): void => {
    syncMetrics(element, turnCount)
  })

  function rememberReading(top?: number): void {
    restoreOffset.current = undefined
    const positions = readingPositions.current
    const reading = top !== undefined
    if (positions.has(conversationId) !== reading) setShowJump(reading)
    if (reading) positions.set(conversationId, top)
    else positions.delete(conversationId)
  }

  const pauseForUserIntent = useEffectEvent((): void => {
    const element = containerRef.current
    if (!element || !element.clientHeight || element.scrollHeight <= element.clientHeight) return
    if (hasOpenOverlay()) return
    rememberReading(Math.max(0, element.scrollTop))
  })

  useLayoutEffect(() => {
    const element = containerRef.current
    const transcript = contentRef.current
    if (!element || !transcript) return
    let overlayObserver: MutationObserver | null = null

    const stopOverlayObserver = () => {
      overlayObserver?.disconnect()
      overlayObserver = null
    }

    const alignScroll = () => {
      if (!element.clientHeight) {
        restoreOffset.current = null
        return
      }
      const top = readingPositions.current.get(conversationId)
      const offset = restoreOffset.current
      if (top !== undefined && offset === undefined) {
        syncMetricsOnLayout(element)
        return
      }
      if (top === undefined && hasOpenOverlay()) {
        deferredAlign.current = true
        if (!overlayObserver) {
          overlayObserver = new MutationObserver(() => {
            if (!hasOpenOverlay()) {
              stopOverlayObserver()
              if (deferredAlign.current) {
                deferredAlign.current = false
                alignScroll()
              }
            }
          })
          overlayObserver.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['open', 'role'],
          })
        }
        syncMetricsOnLayout(element)
        return
      }
      deferredAlign.current = false
      stopOverlayObserver()
      element.scrollTop = top ?? element.scrollHeight
      lastScrollTop.current = element.scrollTop
      restoreOffset.current =
        top !== undefined && element.scrollTop + 1 < top ? element.scrollTop : undefined
      if (top !== undefined && offset === null) setShowJump(true)
      syncMetricsOnLayout(element)
    }

    alignScroll()
    const observer = new ResizeObserver(alignScroll)
    observer.observe(element)
    observer.observe(transcript)
    return () => {
      observer.disconnect()
      stopOverlayObserver()
    }
  }, [conversationId, readingPositions])

  useLayoutEffect(() => {
    syncMetricsOnLayout(containerRef.current)
  }, [turnCount])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    let touchStartY = 0

    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) pauseForUserIntent()
    }
    const onTouchStart = (event: TouchEvent) => {
      touchStartY = event.touches[0]?.clientY ?? 0
    }
    const onTouchMove = (event: TouchEvent) => {
      const currentY = event.touches[0]?.clientY ?? touchStartY
      if (currentY > touchStartY + 3) pauseForUserIntent()
      touchStartY = currentY
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!streaming || isEditableElement(event.target) || hasOpenOverlay()) return
      if (
        event.key === 'ArrowUp' ||
        event.key === 'PageUp' ||
        event.key === 'Home' ||
        (event.key === ' ' && event.shiftKey)
      ) {
        pauseForUserIntent()
      }
    }

    element.addEventListener('wheel', onWheel, { passive: true })
    element.addEventListener('touchstart', onTouchStart, { passive: true })
    element.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('keydown', onKeyDown)
    return () => {
      element.removeEventListener('wheel', onWheel)
      element.removeEventListener('touchstart', onTouchStart)
      element.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [streaming])

  function onScroll(event: UIEvent<HTMLDivElement>): void {
    const element = event.currentTarget
    const { clientHeight, scrollHeight, scrollTop } = element
    const previous = lastScrollTop.current
    lastScrollTop.current = scrollTop
    syncMetrics(element)
    const offset = restoreOffset.current
    if (!clientHeight || offset === null || offset === scrollTop) return
    const distanceToBottom = scrollHeight - clientHeight - scrollTop
    const scrollingUp = scrollTop < previous
    const scrollingDown = scrollTop > previous
    if (scrollingUp && distanceToBottom > 2) {
      rememberReading(Math.max(0, scrollTop))
      return
    }
    if (readingPositions.current.has(conversationId) && !scrollingDown) {
      if (distanceToBottom > 2) rememberReading(Math.max(0, scrollTop))
      return
    }
    rememberReading(distanceToBottom <= 48 ? undefined : Math.max(0, scrollTop))
  }

  function jumpToLatest(): void {
    const element = containerRef.current
    if (!element) return
    rememberReading()
    element.focus({ preventScroll: true })
    element.scrollTop = element.scrollHeight
    lastScrollTop.current = element.scrollTop
    syncMetrics(element)
  }

  return {
    containerRef,
    contentRef,
    showJump,
    scrolledTop: metrics.scrolledTop,
    scrolledBottom: metrics.scrolledBottom,
    canScroll: metrics.canScroll,
    activeTurn: metrics.activeTurn,
    onScroll,
    jumpToLatest,
  }
}
