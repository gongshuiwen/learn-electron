import { useCallback, useMemo, useState } from 'react'
import type { Message } from '@/api'
import { collectSessionArtifacts, type SessionArtifact } from './artifacts'

export type DiffLayout = 'unified' | 'split'

const layoutStorageKey = 'ashore.inspector-diff-layout.v1'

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
}: {
  conversationId: string | null
  messages: readonly Message[]
}) {
  const artifacts = useMemo(() => collectSessionArtifacts(messages), [messages])
  const artifactsById = useMemo(
    () => new Map(artifacts.map((artifact) => [artifact.id, artifact])),
    [artifacts],
  )
  const pendingArtifact = useMemo(() => artifacts.find((artifact) => artifact.pending), [artifacts])
  const activeApprovalId = pendingArtifact?.approvalId ?? null

  const [override, setOverride] = useState<PanelOverride | null>(null)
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
    diffLayout,
    openArtifact,
    toggle,
    close,
    setDiffLayout,
  }
}

export type InspectorController = ReturnType<typeof useInspector>
