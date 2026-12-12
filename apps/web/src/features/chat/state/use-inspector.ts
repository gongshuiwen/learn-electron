import { useCallback, useMemo, useState } from 'react'
import type { Message } from '@/api'
import { collectSessionArtifacts, type SessionArtifact } from './artifacts'

export type DiffLayout = 'unified' | 'split'

const layoutStorageKey = 'ashore.inspector-diff-layout.v1'
const wrapStorageKey = 'ashore.inspector-diff-wrap.v1'

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
}

type PanelOverride = {
  conversationId: string | null
  open: boolean
  selectedId: string | null
  handledApprovalId: string | null
}

type FullscreenState = {
  conversationId: string | null
  open: boolean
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
  const [fullscreen, setFullscreen] = useState<FullscreenState>({
    conversationId: null,
    open: false,
  })
  const [diffLayout, setDiffLayoutState] = useState<DiffLayout>(() =>
    readStorage(layoutStorageKey) === 'split' ? 'split' : 'unified',
  )
  const [diffWrap, setDiffWrapState] = useState<boolean>(
    () => readStorage(wrapStorageKey) !== 'false',
  )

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

  const fullscreenOpen = Boolean(
    fullscreen.open &&
    fullscreen.conversationId === conversationId &&
    selected?.kind === 'diff' &&
    selected.diff,
  )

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
    setFullscreen({ conversationId, open: false })
    setOverride({
      conversationId,
      open: false,
      selectedId: selected?.id ?? null,
      handledApprovalId: activeApprovalId,
    })
  }, [conversationId, selected?.id, activeApprovalId])

  const openFullscreen = useCallback(() => {
    setFullscreen({ conversationId, open: true })
  }, [conversationId])

  const closeFullscreen = useCallback(() => {
    setFullscreen({ conversationId, open: false })
  }, [conversationId])
  const setDiffLayout = useCallback((next: DiffLayout) => {
    setDiffLayoutState(next)
    writeStorage(layoutStorageKey, next)
  }, [])

  const setDiffWrap = useCallback((next: boolean) => {
    setDiffWrapState(next)
    writeStorage(wrapStorageKey, String(next))
  }, [])

  return {
    artifacts,
    artifactsById,
    pendingArtifact,
    selected,
    open,
    diffLayout,
    diffWrap,
    fullscreenOpen,
    openArtifact,
    toggle,
    close,
    openFullscreen,
    closeFullscreen,
    setDiffLayout,
    setDiffWrap,
  }
}

export type InspectorController = ReturnType<typeof useInspector>
