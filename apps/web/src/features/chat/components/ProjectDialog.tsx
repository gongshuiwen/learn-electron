import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Copy, FolderOpen, LockKeyhole, Pencil, ShieldCheck, X } from 'lucide-react'
import {
  httpConstraints,
  ProjectName,
  ProjectShortName,
  type ExecutionMode,
  type Project,
  type UpdateProjectRequest,
} from '@/api'
import {
  BusyLabel,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  EmptyState,
  Field,
  FieldLabel,
  InlineBanner,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  PaneFooter,
  SettingRow,
  SettingRows,
  SidebarAcpIcon,
  SidebarArrowLeftIcon,
  SidebarMcpIcon,
  SidebarSlidersIcon,
  SplitDialog,
  SplitDialogContent,
  SplitDialogMain,
  SplitDialogSidebar,
  SplitDialogSidebarFooter,
  SplitDialogSidebarHeader,
  SplitDialogTabList,
  SplitDialogTabTrigger,
  StatusBadge,
  StatusDot,
  Tabs,
  TabsContent,
  useCopyFeedback,
} from '@/components'
import { AcpProjectDefaultFields } from '@/features/acp'
import { McpServerChecklist, sameIdList } from '@/features/mcp'
import { cn, isAcpAgentId, normalizeAgentId, type AgentId } from '@/lib'
import type { Platform, ProjectSelection } from '@/platform'
import { clampExecutionMode, EXECUTION_MODES, executionModeMeta } from '../state/execution-mode'
import {
  computeAutoProjectHue,
  computeSmartProjectBadges,
  projectBadgeText,
} from '../state/project-badges'
import { cacheProject, projectErrorMessage, saveProject } from '../state/project-queries'
import {
  ProjectCreateBadgePopover,
  ProjectIdentityFields,
  type ProjectBadgeControls,
} from './ProjectBadgeFields'
import { ProjectPermissionFields } from './ProjectPermissionFields'

export type ProjectDialogAction =
  | { kind: 'add'; selection: ProjectSelection | null; error: string | null }
  | { kind: 'edit'; project: Project }

type ProjectSectionId = 'general' | 'permissions' | 'acp' | 'mcp'

function splitDisplayPath(path: string): { parent: string; leaf: string } {
  const trimmed = path.replace(/[\\/]+$/u, '')
  const sepIndex = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'))
  if (sepIndex < 0) return { parent: '', leaf: path }
  return { parent: path.slice(0, sepIndex + 1), leaf: path.slice(sepIndex + 1) }
}

const nameLimit = httpConstraints.UpdateProjectRequest.name['x-trimmed-utf16-maxLength']

function suggestedName(selection: ProjectSelection | null): string {
  return (
    selection?.workspaceName
      .trim()
      .slice(0, nameLimit)
      .replace(/[\uD800-\uDBFF]$/u, '') || '项目'
  )
}

export function ProjectDialog({
  action,
  bridge,
  projects,
  mcpEnabled = false,
  acpEnabled = false,
  supportedExecutionModes = EXECUTION_MODES,
  conversationCount,
  onOpenMcpSettings,
  onOpenAcpSettings,
  onRequestDelete,
  onClose,
  onOpenProject,
}: {
  action: ProjectDialogAction
  bridge: NonNullable<Platform['projects']>
  projects: readonly Project[]
  mcpEnabled?: boolean
  acpEnabled?: boolean
  supportedExecutionModes?: readonly ExecutionMode[] | undefined
  conversationCount?: number | undefined
  onOpenMcpSettings?: (() => void) | undefined
  onOpenAcpSettings?: (() => void) | undefined
  onRequestDelete?: (() => void) | undefined
  onClose: () => void
  onOpenProject: (project: Project, created: boolean) => void
}) {
  const client = useQueryClient()
  const nameInputRef = useRef<HTMLInputElement>(null)
  const shortInputRef = useRef<HTMLInputElement>(null)
  const fullAutoConfirmRef = useRef<HTMLElement>(null)
  const continueEditBtnRef = useRef<HTMLButtonElement>(null)
  const createdProjectRef = useRef<Project | null>(null)
  const { copied: copiedPath, copy: copyPath } = useCopyFeedback(1500)

  const project = action.kind === 'edit' ? action.project : undefined
  const isCreate = !project

  const [selection, setSelection] = useState(action.kind === 'add' ? action.selection : null)
  const [name, setName] = useState(project?.name ?? suggestedName(selection))
  const [shortName, setShortName] = useState(project?.shortName ?? '')
  const [color, setColor] = useState(project?.color)
  const [executionMode, setExecutionMode] = useState<ExecutionMode | undefined>(
    project?.executionMode,
  )
  const [fullAutoConfirmed, setFullAutoConfirmed] = useState(false)
  const [mcpServerIds, setMcpServerIds] = useState<string[]>(() => [
    ...(project?.mcpServerIds ?? []),
  ])
  const [defaultAgentId, setDefaultAgentId] = useState<AgentId | undefined>(() =>
    isAcpAgentId(project?.defaultAgentId) ? normalizeAgentId(project?.defaultAgentId) : undefined,
  )
  const [directory, setDirectory] = useState<string>()
  const [busy, setBusy] = useState<'pick' | 'save' | null>(null)
  const [error, setError] = useState(action.kind === 'add' ? action.error : null)
  const [activeSection, setActiveSection] = useState<ProjectSectionId>('general')
  const [createExpanded, setCreateExpanded] = useState(false)
  const [createBadgeOpen, setCreateBadgeOpen] = useState(false)
  const [touched, setTouched] = useState({ name: false, shortName: false })
  const [closeGuard, setCloseGuard] = useState(false)

  const baseId = useId()
  const createNameId = `${baseId}-create-name`
  const unsavedGuardId = `${baseId}-unsaved-guard`
  const existing = selection?.existingProject

  const visibleSections: readonly ProjectSectionId[] = [
    'general',
    'permissions',
    ...(acpEnabled ? (['acp'] as const) : []),
    ...(mcpEnabled ? (['mcp'] as const) : []),
  ]
  const currentSection: ProjectSectionId = visibleSections.includes(activeSection)
    ? activeSection
    : 'general'

  const platformDefaultMode = clampExecutionMode(undefined, supportedExecutionModes)
  const effectiveExecutionMode = clampExecutionMode(executionMode, supportedExecutionModes)
  const savedExecutionMode = clampExecutionMode(project?.executionMode, supportedExecutionModes)
  const requiresFullAutoConfirm =
    effectiveExecutionMode === 'full_auto' && (!project || savedExecutionMode !== 'full_auto')
  const fullAutoPendingConfirm = requiresFullAutoConfirm && !fullAutoConfirmed

  const trimmedName = name.trim()
  const newShortName = projectBadgeText(shortName)
  const nameChanged = Boolean(project && name !== project.name && trimmedName !== project.name)
  const shortChanged = newShortName !== (project?.shortName ?? '')
  const colorChanged = color !== project?.color
  const permissionsChanged = Boolean(
    project && (executionMode ?? null) !== (project.executionMode ?? null),
  )
  const mcpChanged = Boolean(
    project && mcpEnabled && !sameIdList(mcpServerIds, project.mcpServerIds),
  )
  const savedDefaultAgentId = isAcpAgentId(project?.defaultAgentId)
    ? normalizeAgentId(project?.defaultAgentId)
    : undefined
  const acpChanged = Boolean(
    project && acpEnabled && (defaultAgentId ?? null) !== (savedDefaultAgentId ?? null),
  )
  const generalChanged = Boolean(project && (nameChanged || shortChanged || colorChanged))
  const dirtySections = [
    ...(generalChanged ? ['常规'] : []),
    ...(permissionsChanged ? ['权限'] : []),
    ...(acpChanged ? ['代理'] : []),
    ...(mcpChanged ? ['MCP'] : []),
  ]
  const hasEditChanges = dirtySections.length > 0

  const editPatch: UpdateProjectRequest = {
    ...(nameChanged ? { name: trimmedName } : {}),
    ...(project && shortChanged ? { shortName: newShortName || null } : {}),
    ...(project && colorChanged ? { color: color ?? null } : {}),
    ...(permissionsChanged ? { executionMode: executionMode ?? null } : {}),
    ...(acpChanged ? { defaultAgentId: defaultAgentId ?? null } : {}),
    ...(mcpChanged ? { mcpServerIds } : {}),
  }

  const invalidName =
    (!project || editPatch.name !== undefined) && !ProjectName.safeParse(trimmedName).success
  const invalidShortName = Boolean(
    newShortName && !ProjectShortName.safeParse(newShortName).success,
  )
  const showNameError = touched.name && invalidName
  const canSubmit = Boolean(
    existing ||
    ((project || selection) &&
      !invalidName &&
      !invalidShortName &&
      !fullAutoPendingConfirm &&
      (!project || hasEditChanges)),
  )

  const previewId = project?.id ?? selection?.selectionId ?? 'new-project-preview'
  const autoHue = computeAutoProjectHue(previewId)
  const displayName = trimmedName || project?.name || selection?.workspaceName || '未命名项目'

  const preview = useMemo(() => {
    const draftEntry = {
      id: previewId,
      name: trimmedName || project?.name || selection?.workspaceName || '项目',
      ...(newShortName && !invalidShortName ? { shortName: newShortName } : {}),
      ...(color ? { color } : {}),
    }
    const list =
      project && projects.some((entry) => entry.id === project.id)
        ? projects.map((entry) => (entry.id === project.id ? draftEntry : entry))
        : [draftEntry, ...projects]
    return computeSmartProjectBadges(list).get(previewId)!
  }, [
    color,
    invalidShortName,
    newShortName,
    previewId,
    project,
    projects,
    selection?.workspaceName,
    trimmedName,
  ])

  const existingBadge = useMemo(() => {
    if (!existing) return null
    const list = projects.some((entry) => entry.id === existing.id)
      ? projects
      : [existing, ...projects]
    return computeSmartProjectBadges(list).get(existing.id) ?? null
  }, [existing, projects])

  const hasCustomBadge = Boolean(color || newShortName)
  const hasCustomPermission = Boolean(executionMode && executionMode !== platformDefaultMode)
  const layoutMode: 'compact' | 'split' = isCreate
    ? selection && !existing && createExpanded
      ? 'split'
      : 'compact'
    : 'split'

  const shownDirectory = selection?.directory ?? directory ?? project?.workspaceName
  const shownWorkspaceName = project?.workspaceName ?? selection?.workspaceName ?? ''

  useLayoutEffect(() => {
    nameInputRef.current?.select()
  }, [])

  const projectId = project?.id
  useEffect(() => {
    if (!projectId) return
    let open = true
    void bridge.getProjectDirectory(projectId).then(
      (path) => {
        if (open) setDirectory(path)
      },
      () => {},
    )
    return () => {
      open = false
    }
  }, [bridge, projectId])

  function discardSelection() {
    if (selection && !createdProjectRef.current) {
      void bridge.discardProjectSelection(selection.selectionId).catch(() => {})
    }
  }

  function closeImmediately() {
    discardSelection()
    onClose()
  }

  function requestClose() {
    if (busy) return
    if (project && hasEditChanges) {
      setCloseGuard(true)
      requestAnimationFrame(() => continueEditBtnRef.current?.focus({ preventScroll: true }))
      return
    }
    closeImmediately()
  }

  function revertEdit() {
    if (!project || busy) return
    setName(project.name)
    setShortName(project.shortName ?? '')
    setColor(project.color)
    setExecutionMode(project.executionMode)
    setFullAutoConfirmed(false)
    setMcpServerIds([...(project.mcpServerIds ?? [])])
    setDefaultAgentId(savedDefaultAgentId)
    setTouched({ name: false, shortName: false })
    setCloseGuard(false)
    setError(null)
  }

  function handleExecutionModeChange(next: ExecutionMode) {
    setExecutionMode(next === platformDefaultMode ? undefined : next)
    if (next !== 'full_auto') setFullAutoConfirmed(false)
    setCloseGuard(false)
  }

  async function selectDirectory() {
    setBusy('pick')
    setError(null)
    try {
      const next = await bridge.pickProjectDirectory()
      if (!next) return
      createdProjectRef.current = null
      if (!selection || name === suggestedName(selection)) setName(suggestedName(next))
      setSelection(next)
      setTouched((prev) => ({ ...prev, name: false }))
      if (next.existingProject) {
        setCreateExpanded(false)
        setCreateBadgeOpen(false)
      }
    } catch (failure) {
      setError(projectErrorMessage(failure))
    } finally {
      setBusy(null)
    }
  }

  async function copyDirectory() {
    if (!shownDirectory || busy) return
    const ok = await copyPath(shownDirectory)
    if (!ok) setError('无法复制目录路径，请手动选择复制。')
  }

  async function submit() {
    if (busy) return
    if (existing) {
      setBusy('save')
      setError(null)
      try {
        const saved = projects.find(({ id }) => id === existing.id) ?? existing
        await cacheProject(client, saved)
        discardSelection()
        onOpenProject(saved, false)
      } catch (failure) {
        setError(projectErrorMessage(failure))
      } finally {
        setBusy(null)
      }
      return
    }

    if (invalidName || invalidShortName) {
      setTouched({ name: true, shortName: true })
      if (layoutMode === 'split' && currentSection !== 'general') setActiveSection('general')
      requestAnimationFrame(() =>
        (invalidName ? nameInputRef.current : shortInputRef.current)?.focus(),
      )
      return
    }

    if (fullAutoPendingConfirm) {
      if (layoutMode === 'split' && currentSection !== 'permissions')
        setActiveSection('permissions')
      requestAnimationFrame(() => fullAutoConfirmRef.current?.focus())
      return
    }

    if (!canSubmit) return

    setBusy('save')
    setError(null)
    try {
      if (project) {
        await saveProject(client, project.id, editPatch)
        onClose()
        return
      }
      if (!selection) return

      const extraPatch: UpdateProjectRequest = {
        ...(newShortName ? { shortName: newShortName } : {}),
        ...(color ? { color } : {}),
        ...(executionMode ? { executionMode } : {}),
        ...(acpEnabled && defaultAgentId ? { defaultAgentId } : {}),
        ...(mcpEnabled && mcpServerIds.length ? { mcpServerIds } : {}),
      }
      const alreadyCreated = createdProjectRef.current
      if (alreadyCreated) {
        const retryPatch: UpdateProjectRequest = {
          ...(trimmedName !== alreadyCreated.name ? { name: trimmedName } : {}),
          ...extraPatch,
        }
        const finalProject = Object.keys(retryPatch).length
          ? await saveProject(client, alreadyCreated.id, retryPatch)
          : alreadyCreated
        onOpenProject(finalProject, true)
        return
      }

      const result = await bridge.confirmProject(selection.selectionId, trimmedName)
      if (!result.created) {
        setSelection({ ...selection, existingProject: result.project })
        setCreateExpanded(false)
        setCreateBadgeOpen(false)
        return
      }
      await cacheProject(client, result.project)
      createdProjectRef.current = result.project
      const finalProject = Object.keys(extraPatch).length
        ? await saveProject(client, result.project.id, extraPatch)
        : result.project
      onOpenProject(finalProject, true)
    } catch (failure) {
      setError(projectErrorMessage(failure))
    } finally {
      setBusy(null)
    }
  }

  function handleNameChange(next: string) {
    setName(next)
    setCloseGuard(false)
    if (ProjectName.safeParse(next.trim()).success) {
      setTouched((prev) => (prev.name ? { ...prev, name: false } : prev))
    }
  }

  function handleDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return
    if (event.key.toLowerCase() === 's' && project) {
      event.preventDefault()
      if (canSubmit) void submit()
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
  }

  const badgeControls: ProjectBadgeControls = {
    shortName,
    previewAbbr: preview.abbr,
    selectedColor: color,
    autoHue,
    hasCustomBadge,
    showShortError: touched.shortName && invalidShortName,
    disabled: Boolean(busy),
    onShortNameChange: (next) => {
      setShortName(next)
      setCloseGuard(false)
      const cleaned = projectBadgeText(next)
      if (!cleaned || ProjectShortName.safeParse(cleaned).success) {
        setTouched((prev) => (prev.shortName ? { ...prev, shortName: false } : prev))
      }
    },
    onShortNameBlur: () => setTouched((prev) => ({ ...prev, shortName: true })),
    onSelectColor: (next) => {
      setColor(next)
      setCloseGuard(false)
    },
    onResetBadge: () => {
      setShortName('')
      setColor(undefined)
      setTouched((prev) => ({ ...prev, shortName: false }))
      setCloseGuard(false)
    },
  }

  const navItems = [
    {
      id: 'general' as const,
      label: '常规',
      Icon: SidebarSlidersIcon,
      dirty: project ? generalChanged : hasCustomBadge,
      count: null as number | null,
    },
    {
      id: 'permissions' as const,
      label: '权限',
      Icon: ShieldCheck,
      dirty: project ? permissionsChanged : hasCustomPermission,
      count: null as number | null,
    },
    ...(acpEnabled
      ? [
          {
            id: 'acp' as const,
            label: '代理',
            Icon: SidebarAcpIcon,
            dirty: project ? acpChanged : isAcpAgentId(defaultAgentId),
            count: null as number | null,
          },
        ]
      : []),
    ...(mcpEnabled
      ? [
          {
            id: 'mcp' as const,
            label: 'MCP',
            Icon: SidebarMcpIcon,
            dirty: project ? mcpChanged : mcpServerIds.length > 0,
            count: mcpServerIds.length > 0 ? mcpServerIds.length : null,
          },
        ]
      : []),
  ]

  const createPresetParts = [
    ...(hasCustomPermission ? [executionModeMeta[effectiveExecutionMode].label] : []),
    ...(acpEnabled && isAcpAgentId(defaultAgentId) ? ['ACP 默认代理'] : []),
    ...(mcpEnabled && mcpServerIds.length > 0 ? [`${mcpServerIds.length} 个 MCP`] : []),
  ]
  const createPresetCount =
    Number(hasCustomPermission) +
    Number(acpEnabled && isAcpAgentId(defaultAgentId)) +
    (mcpEnabled ? mcpServerIds.length : 0)

  const guardActive = Boolean(project && closeGuard && hasEditChanges)
  const submitLabel = project ? '保存' : existing ? '打开已有项目' : '添加项目'
  const currentSectionTitle = navItems.find((item) => item.id === currentSection)?.label ?? '常规'
  const directoryParts = shownDirectory ? splitDisplayPath(shownDirectory) : null

  const footerNode = (
    <PaneFooter
      className={cn(
        'flex-nowrap justify-between gap-3 data-[guard=true]:border-t-warning-border data-[guard=true]:bg-warning-soft max-[680px]:flex-wrap',
        layoutMode === 'compact' && 'bg-sidebar px-5 dark:bg-sidebar',
      )}
      data-guard={guardActive ? 'true' : 'false'}
    >
      <div
        className="group flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground"
        data-tone={guardActive ? 'warn' : undefined}
      >
        {guardActive ? (
          <>
            <StatusDot kind="warn" />
            <span
              className="min-w-0 truncate group-data-[tone=warn]:font-medium group-data-[tone=warn]:text-warning-text"
              id={unsavedGuardId}
            >
              有 {dirtySections.length} 处未保存更改，确认放弃吗？
            </span>
          </>
        ) : layoutMode === 'compact' ? (
          selection && !existing ? (
            <Button
              variant="ghost"
              size="xs"
              className="-ms-1.5 min-h-7 gap-1.5 rounded-md px-1.5 text-muted-foreground hover:text-foreground [&_svg]:size-3.5"
              disabled={Boolean(busy)}
              onClick={() => {
                setCreateBadgeOpen(false)
                setActiveSection('permissions')
                setCreateExpanded(true)
              }}
            >
              <ShieldCheck aria-hidden="true" />
              <span>
                {mcpEnabled
                  ? `权限与 MCP${createPresetCount > 0 ? ` (${createPresetCount})` : ''}`
                  : `默认权限${hasCustomPermission ? ` · ${executionModeMeta[effectiveExecutionMode].label}` : ''}`}
              </span>
            </Button>
          ) : null
        ) : project ? (
          hasEditChanges ? (
            <>
              <StatusDot kind="active" />
              <span className="min-w-0 truncate" title={`已修改：${dirtySections.join('、')}`}>
                已修改：{dirtySections.join('、')}
              </span>
              <Button
                variant="ghost"
                size="xs"
                className="min-h-6 px-1.5 text-primary-text enabled:hover:bg-primary-soft"
                disabled={Boolean(busy)}
                onClick={revertEdit}
              >
                还原
              </Button>
            </>
          ) : null
        ) : createPresetParts.length > 0 ? (
          <>
            <StatusDot kind="active" />
            <span className="min-w-0 truncate">已预设：{createPresetParts.join(' · ')}</span>
          </>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2">
        {guardActive ? (
          <>
            <Button
              key="discard"
              variant="destructive"
              size="sm"
              disabled={Boolean(busy)}
              aria-describedby={unsavedGuardId}
              onClick={closeImmediately}
            >
              放弃更改
            </Button>
            <Button
              key="continue"
              ref={continueEditBtnRef}
              variant="outline"
              size="sm"
              disabled={Boolean(busy)}
              onClick={() => setCloseGuard(false)}
            >
              继续编辑
            </Button>
          </>
        ) : (
          <Button
            key="cancel"
            variant="outline"
            size="sm"
            disabled={Boolean(busy)}
            onClick={requestClose}
          >
            取消
          </Button>
        )}
        <Button key="submit" type="submit" size="sm" disabled={Boolean(busy) || !canSubmit}>
          <BusyLabel
            busy={busy === 'save'}
            idle={submitLabel}
            pending={project ? '正在保存…' : '正在处理…'}
          />
        </Button>
      </div>
    </PaneFooter>
  )

  const renderCloseButton = (className?: string) => (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn('rounded-lg text-muted-foreground', className)}
      aria-label="关闭弹窗"
      title="关闭 (Esc)"
      disabled={Boolean(busy)}
      onClick={requestClose}
    >
      <X aria-hidden="true" />
    </Button>
  )

  return (
    <SplitDialog
      open
      onOpenChange={(nextOpen, details) => {
        if (nextOpen) return
        details.cancel()
        requestClose()
      }}
    >
      <SplitDialogContent
        size={layoutMode}
        data-layout={layoutMode}
        aria-label={project ? '编辑项目' : '添加项目'}
        initialFocus={nameInputRef}
        finalFocus={isCreate ? false : undefined}
        onKeyDown={handleDialogKeyDown}
      >
        <form
          className="flex min-h-0 min-w-0 flex-1 flex-col"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          {layoutMode === 'compact' ? (
            <>
              <header className="flex shrink-0 items-center justify-between bg-card pt-4 ps-5 pe-3.5 pb-1">
                <h1 className="m-0 text-base font-semibold text-foreground">添加项目</h1>
                {renderCloseButton()}
              </header>

              <div className="thin-scroll grid min-h-0 flex-1 gap-2 overflow-y-auto overscroll-contain bg-card px-5 pt-3 pb-2 max-[680px]:px-3.5 max-[680px]:pt-3 max-[680px]:pb-4">
                {!selection ? (
                  <EmptyState
                    compact
                    icon={<FolderOpen aria-hidden="true" />}
                    title="选择本机项目文件夹"
                    hint="将本机目录关联为独立项目工作空间。"
                    className="mb-3 bg-background px-4 py-5"
                    action={
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={Boolean(busy)}
                        onClick={() => void selectDirectory()}
                      >
                        <BusyLabel busy={busy === 'pick'} idle="选择目录" pending="正在选择…" />
                      </Button>
                    }
                  />
                ) : existing ? (
                  <div className="grid min-w-0 gap-2.5 pb-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {existingBadge ? (
                        <span
                          className="project-badge size-[38px] shrink-0 rounded-lg text-sm"
                          data-hue={existingBadge.hue}
                          aria-hidden="true"
                        >
                          {existingBadge.abbr}
                        </span>
                      ) : null}
                      <div className="grid min-w-0 flex-1 gap-0.5">
                        <span className="truncate text-sm leading-snug font-semibold text-foreground">
                          {existing.name}
                        </span>
                        <p className="text-xs leading-normal text-muted-foreground">
                          此目录已添加为「{existing.name}」。
                        </p>
                      </div>
                    </div>
                    <div className="flex min-w-0 items-center justify-between gap-2.5 text-xs leading-4 text-muted-foreground">
                      <span
                        className="min-w-0 flex-1 truncate font-mono"
                        title={selection.directory}
                      >
                        {selection.directory}
                      </span>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="-me-1.5 h-auto px-1.5 py-0.5 font-normal text-muted-foreground hover:text-foreground"
                        disabled={Boolean(busy)}
                        onClick={() => void selectDirectory()}
                      >
                        <BusyLabel busy={busy === 'pick'} idle="重新选择" pending="选择中…" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Collapsible
                    open={createBadgeOpen}
                    onOpenChange={(open) => {
                      setCreateBadgeOpen(open)
                      if (open) requestAnimationFrame(() => shortInputRef.current?.focus())
                    }}
                    className="grid gap-2"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <CollapsibleTrigger
                        className="group relative grid size-[38px] shrink-0 place-items-center rounded-lg transition-shadow duration-100 enabled:hover:ring-[1.5px] enabled:hover:ring-input enabled:hover:ring-offset-2 enabled:hover:ring-offset-card disabled:opacity-60 aria-expanded:ring-[1.5px] aria-expanded:ring-ring aria-expanded:ring-offset-2 aria-expanded:ring-offset-card"
                        aria-label="自定义短名与色标"
                        title="自定义短名与色标"
                        disabled={Boolean(busy)}
                      >
                        <span
                          className="project-badge size-[38px] rounded-lg text-sm"
                          data-hue={preview.hue}
                          aria-hidden="true"
                        >
                          {preview.abbr}
                        </span>
                        <span
                          className="absolute inset-0 grid place-items-center rounded-[inherit] bg-scrim-bg text-scrim-ink opacity-0 transition-opacity duration-100 group-enabled:group-hover:opacity-100 group-enabled:group-focus-visible:opacity-100 [&_svg]:size-3.5"
                          aria-hidden="true"
                        >
                          <Pencil />
                        </span>
                      </CollapsibleTrigger>

                      <Field
                        className="min-w-0 flex-1 gap-1.5"
                        data-invalid={showNameError || undefined}
                      >
                        <FieldLabel className="sr-only" htmlFor={createNameId}>
                          项目名称
                        </FieldLabel>
                        <Input
                          ref={nameInputRef}
                          id={createNameId}
                          className="h-[38px] font-medium"
                          type="text"
                          value={name}
                          placeholder="输入项目名称"
                          disabled={Boolean(busy)}
                          aria-invalid={showNameError}
                          autoComplete="off"
                          onChange={(event) => handleNameChange(event.currentTarget.value)}
                          onBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
                        />

                        <div className="flex min-w-0 items-center justify-between gap-2.5 text-xs leading-4 text-muted-foreground">
                          <span
                            className="min-w-0 flex-1 truncate font-mono"
                            title={selection.directory}
                          >
                            {selection.directory}
                          </span>
                          <Button
                            variant="ghost"
                            size="xs"
                            className="-me-1.5 h-auto px-1.5 py-0.5 font-normal text-muted-foreground hover:text-foreground"
                            disabled={Boolean(busy)}
                            onClick={() => void selectDirectory()}
                          >
                            <BusyLabel busy={busy === 'pick'} idle="更改" pending="选择中…" />
                          </Button>
                        </div>

                        <div
                          className="-mt-0.5 flex min-h-4 items-center text-xs leading-4 text-muted-foreground data-[state=empty]:invisible data-[state=error]:text-destructive-text"
                          data-state={showNameError ? 'error' : 'empty'}
                        >
                          {showNameError ? `请输入项目名称（不超过 ${nameLimit} 字符）` : '\u00a0'}
                        </div>
                      </Field>
                    </div>

                    <CollapsibleContent>
                      <ProjectCreateBadgePopover
                        badge={badgeControls}
                        shortInputRef={shortInputRef}
                      />
                    </CollapsibleContent>
                  </Collapsible>
                )}

                {error ? (
                  <InlineBanner kind="error" flush className="text-xs">
                    {error}
                  </InlineBanner>
                ) : null}
              </div>

              {footerNode}
            </>
          ) : (
            <Tabs
              orientation="vertical"
              value={currentSection}
              onValueChange={(next: unknown) => {
                if (
                  next === 'general' ||
                  next === 'permissions' ||
                  next === 'acp' ||
                  next === 'mcp'
                ) {
                  setActiveSection(next)
                }
              }}
              className="flex min-h-0 min-w-0 flex-1 gap-0 overflow-hidden max-[680px]:flex-col"
            >
              <SplitDialogSidebar aria-label="项目配置分区">
                <SplitDialogSidebarHeader>
                  <div
                    data-slot="project-identity-anchor"
                    className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border/70 bg-card/80 px-2.5 py-2 max-[680px]:hidden"
                  >
                    <span
                      className="project-badge size-7 shrink-0 rounded-md text-xs"
                      data-hue={preview.hue}
                      aria-label={`徽标 ${preview.abbr}`}
                    >
                      {preview.abbr}
                    </span>
                    <div className="grid min-w-0 flex-1 gap-0.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="min-w-0 flex-1 truncate text-sm leading-4 font-semibold text-foreground"
                          title={displayName}
                        >
                          {displayName}
                        </span>
                        {isCreate ? <StatusBadge tone="active">新建</StatusBadge> : null}
                      </div>
                      {shownWorkspaceName ? (
                        <span
                          className="min-w-0 truncate font-mono text-xs leading-4 text-muted-foreground"
                          title={shownDirectory}
                        >
                          {shownWorkspaceName}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  {renderCloseButton('hidden max-[680px]:inline-flex')}
                </SplitDialogSidebarHeader>

                <SplitDialogTabList
                  activateOnFocus
                  className="max-[680px]:order-1"
                  aria-label="项目配置分类"
                >
                  {navItems.map(({ id, label, Icon, dirty, count }) => (
                    <SplitDialogTabTrigger
                      key={id}
                      value={id}
                      className="group"
                      disabled={Boolean(busy)}
                    >
                      <Icon aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{label}</span>
                      <span className="inline-flex shrink-0 items-center justify-end gap-1.5 max-[680px]:hidden">
                        <StatusDot
                          kind="active"
                          className="opacity-0 transition-opacity duration-100 data-[visible=true]:opacity-100"
                          data-visible={dirty ? 'true' : 'false'}
                        />
                        {count !== null ? (
                          <span className="min-w-3.5 text-end text-xs leading-4 text-muted-foreground tabular-nums group-aria-selected:text-muted-foreground">
                            {count}
                          </span>
                        ) : null}
                      </span>
                    </SplitDialogTabTrigger>
                  ))}
                </SplitDialogTabList>

                <SplitDialogSidebarFooter data-slot="project-nav-footer">
                  {isCreate ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="-ms-1.5 min-h-7 gap-1.5 rounded-md px-1.5 text-muted-foreground hover:text-foreground [&_svg]:size-3.5"
                      disabled={Boolean(busy)}
                      onClick={() => {
                        setCreateExpanded(false)
                        setActiveSection('general')
                      }}
                    >
                      <SidebarArrowLeftIcon aria-hidden="true" />
                      <span>收起为精简创建</span>
                    </Button>
                  ) : typeof conversationCount === 'number' ? (
                    <span>{conversationCount} 条会话</span>
                  ) : null}
                </SplitDialogSidebarFooter>
              </SplitDialogSidebar>

              <SplitDialogMain>
                <header
                  data-slot="pane-header"
                  data-minimal=""
                  className="flex h-10 shrink-0 items-center justify-end gap-2 px-4 pt-2 max-[680px]:h-10 max-[680px]:justify-between max-[680px]:border-b max-[680px]:border-border/70 max-[680px]:px-3.5 max-[680px]:pt-0"
                >
                  <h1 className="sr-only">{currentSectionTitle}</h1>
                  <div className="hidden min-w-0 flex-1 items-center gap-1.5 max-[680px]:flex">
                    <span
                      className="project-badge size-5 shrink-0 rounded-sm text-xs"
                      data-hue={preview.hue}
                      aria-hidden="true"
                    >
                      {preview.abbr}
                    </span>
                    <span
                      className="min-w-0 truncate text-xs font-medium text-foreground"
                      title={displayName}
                    >
                      {displayName}
                    </span>
                  </div>
                  {renderCloseButton('max-[680px]:hidden')}
                </header>

                <TabsContent
                  value={currentSection}
                  className="thin-scroll scroll-fade-y flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-6 pt-1.5 pb-4 [scrollbar-gutter:stable] max-[680px]:px-3.5 max-[680px]:pt-3 max-[680px]:pb-4"
                >
                  {currentSection === 'permissions' ? (
                    <ProjectPermissionFields
                      value={effectiveExecutionMode}
                      platformDefault={platformDefaultMode}
                      supportedModes={supportedExecutionModes}
                      hasDefaultAcp={Boolean(acpEnabled && isAcpAgentId(defaultAgentId))}
                      needsFullAutoConfirm={requiresFullAutoConfirm}
                      fullAutoConfirmed={fullAutoConfirmed}
                      confirmCheckRef={fullAutoConfirmRef}
                      disabled={Boolean(busy)}
                      onChange={handleExecutionModeChange}
                      onFullAutoConfirmChange={setFullAutoConfirmed}
                      onReset={() => handleExecutionModeChange(platformDefaultMode)}
                    />
                  ) : currentSection === 'acp' && acpEnabled ? (
                    <AcpProjectDefaultFields
                      selectedAgentId={defaultAgentId}
                      disabled={Boolean(busy)}
                      onChange={(nextAgentId) => {
                        setDefaultAgentId(nextAgentId)
                        setCloseGuard(false)
                      }}
                      onOpenSettings={
                        onOpenAcpSettings
                          ? () => {
                              if (busy) return
                              discardSelection()
                              onOpenAcpSettings()
                            }
                          : undefined
                      }
                    />
                  ) : currentSection === 'mcp' && mcpEnabled ? (
                    <>
                      {acpEnabled && isAcpAgentId(defaultAgentId) ? (
                        <InlineBanner kind="info" flush className="text-xs">
                          当前项目默认使用外部 ACP 代理：兼容的 MCP 服务器（默认支持 Stdio，是否支持
                          HTTP 取决于代理能力）将直接透传给外部代理；按工具禁用的开关仅作用于内置
                          Pi。
                        </InlineBanner>
                      ) : null}
                      <McpServerChecklist
                        selectedIds={mcpServerIds}
                        disabled={Boolean(busy)}
                        onChange={(nextIds) => {
                          setMcpServerIds(nextIds)
                          setCloseGuard(false)
                        }}
                        onOpenSettings={
                          onOpenMcpSettings
                            ? () => {
                                if (busy) return
                                discardSelection()
                                onOpenMcpSettings()
                              }
                            : undefined
                        }
                      />
                    </>
                  ) : (
                    <>
                      <SettingRows>
                        <div className="px-4 py-3.5">
                          <ProjectIdentityFields
                            name={name}
                            nameLimit={nameLimit}
                            showNameError={showNameError}
                            nameInputRef={nameInputRef}
                            shortInputRef={shortInputRef}
                            onNameChange={handleNameChange}
                            onNameBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
                            badge={badgeControls}
                          />
                        </div>
                        {shownDirectory && directoryParts ? (
                          <section className="grid min-w-0 gap-1.5 px-4 py-3" aria-label="本机目录">
                            <span className="text-xs leading-4 font-medium text-foreground">
                              本机目录
                            </span>
                            <InputGroup className="h-8 border-border bg-secondary shadow-none">
                              <span
                                className="min-w-0 flex-1 truncate ps-2.5 font-mono text-xs text-foreground"
                                title={shownDirectory}
                              >
                                {directoryParts.parent ? (
                                  <span className="text-muted-foreground">
                                    {directoryParts.parent}
                                  </span>
                                ) : null}
                                <span className="font-medium text-foreground">
                                  {directoryParts.leaf}
                                </span>
                              </span>
                              <InputGroupAddon
                                align="inline-end"
                                className="cursor-default gap-1.5 pe-1.5"
                              >
                                {isCreate ? (
                                  <InputGroupButton
                                    size="xs"
                                    className="text-xs text-muted-foreground hover:text-foreground"
                                    disabled={Boolean(busy)}
                                    onClick={() => void selectDirectory()}
                                  >
                                    <BusyLabel
                                      busy={busy === 'pick'}
                                      idle="更改"
                                      pending="选择中…"
                                    />
                                  </InputGroupButton>
                                ) : (
                                  <>
                                    <InputGroupText
                                      aria-hidden="true"
                                      className="gap-1 text-xs max-[680px]:hidden"
                                    >
                                      <LockKeyhole className="size-3.5" />
                                      只读
                                    </InputGroupText>
                                    <InputGroupButton
                                      size="xs"
                                      className="text-xs text-muted-foreground hover:text-foreground"
                                      disabled={Boolean(busy)}
                                      onClick={() => void copyDirectory()}
                                    >
                                      {copiedPath ? (
                                        <Check className="size-3 text-success" aria-hidden="true" />
                                      ) : (
                                        <Copy className="size-3" aria-hidden="true" />
                                      )}
                                      <span className="inline-grid place-items-center">
                                        <span
                                          className={cn(
                                            'col-start-1 row-start-1',
                                            copiedPath && 'invisible',
                                          )}
                                          aria-hidden={copiedPath || undefined}
                                        >
                                          复制
                                        </span>
                                        <span
                                          className={cn(
                                            'col-start-1 row-start-1 text-foreground',
                                            !copiedPath && 'invisible',
                                          )}
                                          aria-hidden={!copiedPath || undefined}
                                        >
                                          已复制
                                        </span>
                                      </span>
                                    </InputGroupButton>
                                    <span className="sr-only" role="status">
                                      {copiedPath ? '已复制项目路径' : ''}
                                    </span>
                                  </>
                                )}
                              </InputGroupAddon>
                            </InputGroup>
                          </section>
                        ) : null}
                      </SettingRows>
                      {!isCreate && onRequestDelete ? (
                        <section aria-label="移除项目">
                          <SettingRows className="border-destructive-border/70 bg-destructive-soft/40">
                            <SettingRow
                              label="移除项目"
                              hint="从 Ashore 移除该项目并删除旗下对话，不会删除本机目录文件。"
                              control={
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="shrink-0 justify-self-start border-destructive-border text-destructive-text hover:bg-destructive-soft hover:text-destructive-text active:bg-destructive/20"
                                  disabled={Boolean(busy)}
                                  onClick={onRequestDelete}
                                >
                                  移除项目
                                </Button>
                              }
                            />
                          </SettingRows>
                        </section>
                      ) : null}
                    </>
                  )}
                  {error ? (
                    <InlineBanner kind="error" flush className="text-xs">
                      {error}
                    </InlineBanner>
                  ) : null}
                </TabsContent>

                {footerNode}
              </SplitDialogMain>
            </Tabs>
          )}
        </form>
      </SplitDialogContent>
    </SplitDialog>
  )
}
