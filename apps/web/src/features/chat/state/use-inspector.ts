import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import type { Message } from '@/api'
import { collectSessionArtifacts, type SessionArtifact } from './artifacts'

export type DiffLayout = 'unified' | 'split'

const widthStorageKey = 'ashore.inspector-width.v1'
const layoutStorageKey = 'ashore.inspector-diff-layout.v1'
const defaultWidthPercent = 42
const minWidthPercent = 28
const maxWidthPercent = 58
const splitMinWorkbenchWidth = 800

const narrowMedia = window.matchMedia('(max-width: 960px)')

function subscribeNarrow(listener: () => void): () => void {
  narrowMedia.addEventListener('change', listener)
  return () => narrowMedia.removeEventListener('change', listener)
}

function clampWidth(value: number): number {
  return Math.max(minWidthPercent, Math.min(maxWidthPercent, Math.round(value)))
}

function readStoredWidth(): number {
  try {
    const parsed = Number(window.localStorage.getItem(widthStorageKey))
    return Number.isFinite(parsed) && parsed > 0 ? clampWidth(parsed) : defaultWidthPercent
  } catch {
    return defaultWidthPercent
  }
}

function readStoredLayout(): DiffLayout {
  try {
    return window.localStorage.getItem(layoutStorageKey) === 'split' ? 'split' : 'unified'
  } catch {
    return 'unified'
  }
}

type PanelOverride = {
  conversationId: string | null
  open: boolean
  selectedId: string | null
  handledApprovalId: string | null
}

export function useInspector({
  conversationId,
  messages,
  workbenchWidth = 0,
}: {
  conversationId: string | null
  messages: readonly Message[]
  workbenchWidth?: number
}) {
  const viewportNarrow = useSyncExternalStore(subscribeNarrow, () => narrowMedia.matches)
  const narrow = workbenchWidth > 0 ? workbenchWidth < splitMinWorkbenchWidth : viewportNarrow
  const artifacts = useMemo(() => collectSessionArtifacts(messages), [messages])
  const artifactsById = useMemo(
    () => new Map(artifacts.map((artifact) => [artifact.id, artifact])),
    [artifacts],
  )
  const pendingArtifact = useMemo(() => artifacts.find((artifact) => artifact.pending), [artifacts])
  const activeApprovalId = pendingArtifact?.approvalId ?? null

  const [override, setOverride] = useState<PanelOverride | null>(null)
  const [widthPercent, setWidthPercentState] = useState<number>(readStoredWidth)
  const [diffLayout, setDiffLayoutState] = useState<DiffLayout>(readStoredLayout)

  const matchesConversation = override?.conversationId === conversationId
  const autoOpenPending = Boolean(
    activeApprovalId && (!matchesConversation || override.handledApprovalId !== activeApprovalId),
  )

  const open =
    artifacts.length > 0 &&
    (autoOpenPending || (matchesConversation ? override.open : Boolean(pendingArtifact)))

  const selected: SessionArtifact | undefined = autoOpenPending
    ? pendingArtifact
    : ((matchesConversation && override.selectedId
        ? artifactsById.get(override.selectedId)
        : undefined) ??
      pendingArtifact ??
      artifacts.at(-1))

  const openArtifact = useCallback(
    (id: string) => {
      setOverride({
        conversationId,
        open: true,
        selectedId: id,
        handledApprovalId: activeApprovalId,
      })
    },
    [conversationId, activeApprovalId],
  )

  const toggle = useCallback(() => {
    setOverride({
      conversationId,
      open: !open,
      selectedId: selected?.id ?? null,
      handledApprovalId: activeApprovalId,
    })
  }, [conversationId, open, selected?.id, activeApprovalId])

  const close = useCallback(() => {
    setOverride({
      conversationId,
      open: false,
      selectedId: selected?.id ?? null,
      handledApprovalId: activeApprovalId,
    })
  }, [conversationId, selected?.id, activeApprovalId])

  const setWidthPercent = useCallback((next: number) => {
    const clamped = clampWidth(next)
    setWidthPercentState(clamped)
    try {
      window.localStorage.setItem(widthStorageKey, String(clamped))
    } catch {
      // Ignore storage quota / privacy mode failures.
    }
  }, [])

  const setDiffLayout = useCallback((next: DiffLayout) => {
    setDiffLayoutState(next)
    try {
      window.localStorage.setItem(layoutStorageKey, next)
    } catch {
      // Ignore storage quota / privacy mode failures.
    }
  }, [])

  return {
    artifacts,
    artifactsById,
    pendingArtifact,
    selected,
    open,
    narrow,
    widthPercent,
    diffLayout,
    openArtifact,
    toggle,
    close,
    setWidthPercent,
    setDiffLayout,
  }
}
