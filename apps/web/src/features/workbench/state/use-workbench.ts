import { useCallback, useMemo, useState, type KeyboardEvent } from 'react'
import type { Message } from '@/api'
import type { CodeLineRange, DiffLayout } from '@/components'
import { analyzeDiff } from '@/lib'
import {
  collectPreviewableMessageBlocks,
  collectSessionArtifacts,
  hasArtifactDiff,
  isExecutionArtifact,
  isFileChangeArtifact,
  type ExecutionArtifact,
  type FileChangeArtifact,
  type PreviewableMessageBlock,
  type SessionArtifact,
} from './artifacts'
import { parseOutputDiagnostics } from './diagnostics'
import { buildInspectorNav } from './inspector-nav'
import { useWorkspaceCacheSync } from './workspace-queries'

export type WorkbenchTab = 'review' | 'files' | 'git' | 'preview' | 'runs'
export type OutputDrawerTab = 'output' | 'problems'

const layoutStorageKey = 'ashore.inspector-diff-layout.v1'
const wrapStorageKey = 'ashore.inspector-diff-wrap.v1'
const drawerHeightStorageKey = 'ashore.workbench-output-height.v1'

export const DEFAULT_OUTPUT_DRAWER_HEIGHT = 188
export const MIN_OUTPUT_DRAWER_HEIGHT = 120
export const MAX_OUTPUT_DRAWER_HEIGHT = 360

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

function clampDrawerHeight(value: number): number {
  return Math.min(MAX_OUTPUT_DRAWER_HEIGHT, Math.max(MIN_OUTPUT_DRAWER_HEIGHT, Math.round(value)))
}

function readDrawerHeight(): number {
  const parsed = Number(readStorage(drawerHeightStorageKey))
  return Number.isFinite(parsed) ? clampDrawerHeight(parsed) : DEFAULT_OUTPUT_DRAWER_HEIGHT
}

type PanelOverride = {
  scopeKey: string
  open: boolean
  selectedReviewId: string | null
  selectedRunId: string | null
  activeTab: WorkbenchTab | null
  handledApprovalId: string | null
}

type FullscreenState = {
  scopeKey: string
  open: boolean
}

type FileWorkspaceState = {
  scopeKey: string
  openFiles: string[]
  activeFilePath: string | null
  highlightLine: number | null
  selectedRange: CodeLineRange | null
  previewFilePath: string | null
  previewBlockId: string | null
}

function emptyFileState(scopeKey: string): FileWorkspaceState {
  return {
    scopeKey,
    openFiles: [],
    activeFilePath: null,
    highlightLine: null,
    selectedRange: null,
    previewFilePath: null,
    previewBlockId: null,
  }
}

type GitSelectionState = {
  scopeKey: string
  path: string | null
  staged: boolean
}

export function useWorkbench({
  conversationId,
  projectId,
  messages,
  suppressAutoOpenPending = false,
}: {
  conversationId: string | null
  projectId?: string | undefined
  messages: readonly Message[]
  suppressAutoOpenPending?: boolean | undefined
}) {
  const isProjectWorkspace = Boolean(projectId)
  const scopeKey = conversationId ?? (projectId ? `project:${projectId}` : 'home')
  const fileScopeKey = projectId ? `project:${projectId}` : scopeKey

  const artifacts = useMemo(() => collectSessionArtifacts(messages), [messages])
  const artifactsById = useMemo(
    () => new Map(artifacts.map((artifact) => [artifact.id, artifact])),
    [artifacts],
  )
  const reviewArtifacts = useMemo<FileChangeArtifact[]>(
    () => artifacts.filter(isFileChangeArtifact),
    [artifacts],
  )
  const reviewById = useMemo(
    () => new Map(reviewArtifacts.map((artifact) => [artifact.id, artifact])),
    [reviewArtifacts],
  )
  const runArtifacts = useMemo<ExecutionArtifact[]>(
    () => artifacts.filter(isExecutionArtifact),
    [artifacts],
  )
  const runById = useMemo(
    () => new Map(runArtifacts.map((artifact) => [artifact.id, artifact])),
    [runArtifacts],
  )
  const previewBlocks = useMemo(() => collectPreviewableMessageBlocks(messages), [messages])
  const diagnostics = useMemo(() => parseOutputDiagnostics(artifacts), [artifacts])
  const pendingArtifact = useMemo(() => artifacts.find((artifact) => artifact.pending), [artifacts])
  const pendingReviewArtifact = useMemo(
    () => reviewArtifacts.find((artifact) => artifact.pending),
    [reviewArtifacts],
  )
  const pendingRunArtifact = useMemo(
    () => runArtifacts.find((artifact) => artifact.pending),
    [runArtifacts],
  )
  const activeApprovalId = pendingArtifact?.approvalId ?? null

  useWorkspaceCacheSync(projectId, artifacts)

  const [override, setOverride] = useState<PanelOverride | null>(null)
  const [fullscreen, setFullscreen] = useState<FullscreenState>({ scopeKey: '', open: false })
  const [fileState, setFileState] = useState<FileWorkspaceState>(() => emptyFileState(fileScopeKey))
  const [gitSelection, setGitSelection] = useState<GitSelectionState>({
    scopeKey: fileScopeKey,
    path: null,
    staged: false,
  })
  const [diffLayout, setDiffLayoutState] = useState<DiffLayout>(() =>
    readStorage(layoutStorageKey) === 'split' ? 'split' : 'unified',
  )
  const [diffWrap, setDiffWrapState] = useState<boolean>(
    () => readStorage(wrapStorageKey) !== 'false',
  )
  const [outputDrawerOpen, setOutputDrawerOpen] = useState(false)
  const [outputDrawerTab, setOutputDrawerTab] = useState<OutputDrawerTab>('output')
  const [outputDrawerHeight, setOutputDrawerHeightState] = useState<number>(readDrawerHeight)

  const available = isProjectWorkspace || artifacts.length > 0 || previewBlocks.length > 0
  const matchesScope = override?.scopeKey === scopeKey
  const autoOpenPending = Boolean(
    !suppressAutoOpenPending &&
    activeApprovalId &&
    (!matchesScope || override.handledApprovalId !== activeApprovalId),
  )

  const open =
    available &&
    (autoOpenPending ||
      (matchesScope ? override.open : Boolean(pendingArtifact && !suppressAutoOpenPending)))

  const selectedReview: FileChangeArtifact | undefined =
    autoOpenPending && pendingReviewArtifact
      ? pendingReviewArtifact
      : ((matchesScope && override.selectedReviewId
          ? reviewById.get(override.selectedReviewId)
          : undefined) ??
        pendingReviewArtifact ??
        reviewArtifacts.at(-1))

  const selectedRun: ExecutionArtifact | undefined =
    autoOpenPending && pendingRunArtifact
      ? pendingRunArtifact
      : ((matchesScope && override.selectedRunId
          ? runById.get(override.selectedRunId)
          : undefined) ??
        pendingRunArtifact ??
        runArtifacts.at(-1))

  const pendingTargetTab: WorkbenchTab =
    pendingArtifact && isProjectWorkspace && isExecutionArtifact(pendingArtifact)
      ? 'runs'
      : 'review'

  const defaultTab: WorkbenchTab = !isProjectWorkspace
    ? artifacts.length > 0
      ? 'review'
      : 'preview'
    : pendingArtifact
      ? pendingTargetTab
      : reviewArtifacts.length > 0
        ? 'review'
        : runArtifacts.length > 0
          ? 'runs'
          : 'files'

  const activeTab: WorkbenchTab = autoOpenPending
    ? pendingTargetTab
    : !isProjectWorkspace
      ? matchesScope && override.activeTab === 'review' && artifacts.length > 0
        ? 'review'
        : artifacts.length > 0 && previewBlocks.length === 0
          ? 'review'
          : 'preview'
      : matchesScope && override.activeTab
        ? override.activeTab
        : defaultTab

  const selected: SessionArtifact | undefined = autoOpenPending
    ? pendingArtifact
    : !isProjectWorkspace
      ? (selectedRun ?? selectedReview)
      : activeTab === 'runs'
        ? selectedRun
        : activeTab === 'review'
          ? selectedReview
          : (selectedReview ?? selectedRun)

  const focusedPending = Boolean(
    open &&
    pendingArtifact &&
    (isFileChangeArtifact(pendingArtifact)
      ? activeTab === 'review' && selectedReview?.id === pendingArtifact.id
      : (isProjectWorkspace ? activeTab === 'runs' : activeTab === 'review') &&
        selectedRun?.id === pendingArtifact.id),
  )

  const fullscreenOpen = Boolean(
    fullscreen.open && fullscreen.scopeKey === scopeKey && hasArtifactDiff(selected),
  )

  const emptyScopedFiles = useMemo(() => emptyFileState(fileScopeKey), [fileScopeKey])
  const scopedFiles = fileState.scopeKey === fileScopeKey ? fileState : emptyScopedFiles
  const scopedGit =
    gitSelection.scopeKey === fileScopeKey
      ? gitSelection
      : { scopeKey: fileScopeKey, path: null, staged: false }

  const activePreviewBlock: PreviewableMessageBlock | undefined = useMemo(() => {
    if (!previewBlocks.length) return undefined
    if (scopedFiles.previewBlockId) {
      const match = previewBlocks.find((item) => item.id === scopedFiles.previewBlockId)
      if (match) return match
    }
    return previewBlocks.at(-1)
  }, [previewBlocks, scopedFiles.previewBlockId])

  const patchOverride = useCallback(
    (patch: Partial<Omit<PanelOverride, 'scopeKey' | 'handledApprovalId'>>) => {
      setOverride((current) => ({
        scopeKey,
        open: current?.scopeKey === scopeKey ? current.open : open,
        selectedReviewId:
          current?.scopeKey === scopeKey ? current.selectedReviewId : (selectedReview?.id ?? null),
        selectedRunId:
          current?.scopeKey === scopeKey ? current.selectedRunId : (selectedRun?.id ?? null),
        activeTab: current?.scopeKey === scopeKey ? current.activeTab : activeTab,
        handledApprovalId: activeApprovalId,
        ...patch,
      }))
    },
    [scopeKey, open, selectedReview?.id, selectedRun?.id, activeTab, activeApprovalId],
  )

  const updateFileState = useCallback(
    (updater: (current: FileWorkspaceState) => FileWorkspaceState) => {
      setFileState((current) =>
        updater(current.scopeKey === fileScopeKey ? current : emptyFileState(fileScopeKey)),
      )
    },
    [fileScopeKey],
  )

  const openArtifact = useCallback(
    (id: string) => {
      const target = artifactsById.get(id)
      if (target && isExecutionArtifact(target)) {
        patchOverride({
          open: true,
          selectedRunId: id,
          activeTab: isProjectWorkspace ? 'runs' : 'review',
        })
        return
      }
      patchOverride({ open: true, selectedReviewId: id, activeTab: 'review' })
    },
    [artifactsById, isProjectWorkspace, patchOverride],
  )

  const setActiveTab = useCallback(
    (tab: WorkbenchTab) => patchOverride({ open: true, activeTab: tab }),
    [patchOverride],
  )

  const openFile = useCallback(
    (path: string, options?: { line?: number | undefined; preview?: boolean | undefined }) => {
      const normalized = path.replaceAll('\\', '/').replace(/^\.\//u, '').trim()
      if (!normalized) return
      updateFileState((base) => ({
        ...base,
        openFiles: base.openFiles.includes(normalized)
          ? base.openFiles
          : [...base.openFiles, normalized],
        activeFilePath: normalized,
        highlightLine: options?.line ?? null,
        selectedRange: options?.line ? { start: options.line, end: options.line } : null,
        previewFilePath: options?.preview ? normalized : base.previewFilePath,
      }))
      patchOverride({ open: true, activeTab: options?.preview ? 'preview' : 'files' })
    },
    [updateFileState, patchOverride],
  )

  const closeFileTab = useCallback(
    (path: string) => {
      setFileState((current) => {
        if (current.scopeKey !== fileScopeKey) return current
        const nextFiles = current.openFiles.filter((item) => item !== path)
        const closingActive = current.activeFilePath === path
        return {
          ...current,
          openFiles: nextFiles,
          activeFilePath: closingActive ? (nextFiles.at(-1) ?? null) : current.activeFilePath,
          ...(closingActive ? { highlightLine: null, selectedRange: null } : {}),
        }
      })
    },
    [fileScopeKey],
  )

  const selectFileRange = useCallback(
    (range: CodeLineRange | null) => updateFileState((base) => ({ ...base, selectedRange: range })),
    [updateFileState],
  )

  const selectPreviewBlock = useCallback(
    (blockId: string) => {
      updateFileState((base) => ({ ...base, previewFilePath: null, previewBlockId: blockId }))
      patchOverride({ open: true, activeTab: 'preview' })
    },
    [updateFileState, patchOverride],
  )

  const selectGitFile = useCallback(
    (path: string, staged = false) => {
      setGitSelection({ scopeKey: fileScopeKey, path, staged })
      patchOverride({ open: true, activeTab: 'git' })
    },
    [fileScopeKey, patchOverride],
  )

  const toggle = useCallback(() => {
    if (!available) return
    patchOverride({
      open: !open,
      selectedReviewId: selectedReview?.id ?? null,
      selectedRunId: selectedRun?.id ?? null,
      activeTab: open ? activeTab : defaultTab,
    })
  }, [available, patchOverride, open, selectedReview?.id, selectedRun?.id, activeTab, defaultTab])

  const close = useCallback(() => {
    setFullscreen({ scopeKey, open: false })
    patchOverride({
      open: false,
      selectedReviewId: selectedReview?.id ?? null,
      selectedRunId: selectedRun?.id ?? null,
      activeTab,
    })
  }, [scopeKey, patchOverride, selectedReview?.id, selectedRun?.id, activeTab])

  const openFullscreen = useCallback(() => setFullscreen({ scopeKey, open: true }), [scopeKey])
  const closeFullscreen = useCallback(() => setFullscreen({ scopeKey, open: false }), [scopeKey])

  const setDiffLayout = useCallback((next: DiffLayout) => {
    setDiffLayoutState(next)
    writeStorage(layoutStorageKey, next)
  }, [])

  const setDiffWrap = useCallback((next: boolean) => {
    setDiffWrapState(next)
    writeStorage(wrapStorageKey, String(next))
  }, [])

  const toggleOutputDrawer = useCallback(() => {
    setOutputDrawerOpen((current) => !current)
  }, [])

  const setOutputDrawerHeight = useCallback((next: number) => {
    const clamped = clampDrawerHeight(next)
    setOutputDrawerHeightState(clamped)
    writeStorage(drawerHeightStorageKey, String(clamped))
  }, [])

  return {
    projectId,
    isProjectWorkspace,
    available,
    artifacts,
    artifactsById,
    reviewArtifacts,
    runArtifacts,
    previewBlocks,
    activePreviewBlock,
    diagnostics,
    pendingArtifact,
    pendingReviewArtifact,
    pendingRunArtifact,
    selected,
    selectedReview,
    selectedRun,
    open,
    activeTab,
    focusedPending,
    openFiles: scopedFiles.openFiles,
    activeFilePath: scopedFiles.activeFilePath,
    highlightLine: scopedFiles.highlightLine,
    selectedRange: scopedFiles.selectedRange,
    previewFilePath: scopedFiles.previewFilePath,
    selectedGitPath: scopedGit.path,
    selectedGitStaged: scopedGit.staged,
    diffLayout,
    diffWrap,
    fullscreenOpen,
    outputDrawerOpen,
    outputDrawerTab,
    outputDrawerHeight,
    openArtifact,
    setActiveTab,
    openFile,
    closeFileTab,
    selectFileRange,
    selectPreviewBlock,
    selectGitFile,
    toggle,
    close,
    openFullscreen,
    closeFullscreen,
    setDiffLayout,
    setDiffWrap,
    setOutputDrawerOpen,
    toggleOutputDrawer,
    setOutputDrawerTab,
    setOutputDrawerHeight,
  }
}

export type WorkbenchController = ReturnType<typeof useWorkbench>

const shortcutGuardSelector =
  'input, textarea, select, [role="combobox"], [role="menuitem"], [role="menuitemradio"], [aria-expanded="true"][aria-haspopup]'

export function useArtifactReviewControls({
  artifacts,
  selected,
  onSelectArtifact,
}: {
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact
  onSelectArtifact: (id: string) => void
}) {
  const diffAnalysis = useMemo(
    () => (hasArtifactDiff(selected) ? analyzeDiff(selected) : undefined),
    [selected],
  )
  const nav = useMemo(() => buildInspectorNav(artifacts, selected), [artifacts, selected])
  const [hunkState, setHunkState] = useState<{ artifactId: string; index: number }>({
    artifactId: selected.id,
    index: 0,
  })
  const activeHunk = hunkState.artifactId === selected.id ? hunkState.index : 0
  const setActiveHunk = useCallback(
    (index: number) => setHunkState({ artifactId: selected.id, index }),
    [selected.id],
  )
  const hunkCount = diffAnalysis?.blocks.length ?? 0

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      !(event.target instanceof HTMLElement) ||
      !event.currentTarget.contains(event.target) ||
      event.target.isContentEditable ||
      event.target.closest(shortcutGuardSelector)
    ) {
      return
    }
    if (event.key === 'j' && hunkCount > 1) {
      event.preventDefault()
      setActiveHunk((activeHunk + 1) % hunkCount)
    } else if (event.key === 'k' && hunkCount > 1) {
      event.preventDefault()
      setActiveHunk((activeHunk - 1 + hunkCount) % hunkCount)
    } else if (event.key === ']' && nav.nextId) {
      event.preventDefault()
      onSelectArtifact(nav.nextId)
    } else if (event.key === '[' && nav.previousId) {
      event.preventDefault()
      onSelectArtifact(nav.previousId)
    }
  }

  return { diffAnalysis, activeHunk, setActiveHunk, onKeyDown }
}
