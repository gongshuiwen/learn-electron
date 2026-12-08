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
import { FolderOpen, Pencil, ShieldCheck, X } from 'lucide-react'
import {
  httpConstraints,
  ProjectName,
  ProjectShortName,
  type ExecutionMode,
  type Project,
  type UpdateProjectRequest,
} from '@/api'
import { Button, SidebarArrowLeftIcon, SidebarMcpIcon, SidebarSlidersIcon } from '@/components'
import { McpServerChecklist, sameIdList } from '@/features/mcp'
import { platform, type Platform, type ProjectSelection } from '@/platform'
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

type ProjectSectionId = 'general' | 'permissions' | 'mcp'

const nameLimit = httpConstraints.UpdateProjectRequest.name['x-trimmed-utf16-maxLength']

function suggestedName(selection: ProjectSelection | null): string {
  return (
    selection?.workspaceName
      .trim()
      .slice(0, nameLimit)
      .replace(/[\uD800-\uDBFF]$/u, '') || '项目'
  )
}

function isOutsideElement(
  event: { clientX: number; clientY: number },
  element: HTMLElement,
): boolean {
  const rect = element.getBoundingClientRect()
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
}

export function ProjectDialog({
  action,
  bridge,
  projects,
  mcpEnabled = false,
  supportedExecutionModes = EXECUTION_MODES,
  conversationCount,
  onOpenMcpSettings,
  onRequestDelete,
  onClose,
  onOpenProject,
}: {
  action: ProjectDialogAction
  bridge: NonNullable<Platform['projects']>
  projects: readonly Project[]
  mcpEnabled?: boolean
  supportedExecutionModes?: readonly ExecutionMode[] | undefined
  conversationCount?: number | undefined
  onOpenMcpSettings?: (() => void) | undefined
  onRequestDelete?: (() => void) | undefined
  onClose: () => void
  onOpenProject: (project: Project, created: boolean) => void
}) {
  const client = useQueryClient()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const shortInputRef = useRef<HTMLInputElement>(null)
  const fullAutoConfirmRef = useRef<HTMLInputElement>(null)
  const continueEditBtnRef = useRef<HTMLButtonElement>(null)
  const tabRefs = useRef<Partial<Record<ProjectSectionId, HTMLButtonElement | null>>>({})
  const pressedOutsideRef = useRef(false)
  const createdProjectRef = useRef<Project | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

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
  const [directory, setDirectory] = useState<string>()
  const [busy, setBusy] = useState<'pick' | 'save' | null>(null)
  const [error, setError] = useState(action.kind === 'add' ? action.error : null)
  const [activeSection, setActiveSection] = useState<ProjectSectionId>('general')
  const [createExpanded, setCreateExpanded] = useState(false)
  const [createBadgeOpen, setCreateBadgeOpen] = useState(false)
  const [touched, setTouched] = useState({ name: false, shortName: false })
  const [closeGuard, setCloseGuard] = useState(false)
  const [copiedPath, setCopiedPath] = useState(false)

  const baseId = useId()
  const createNameId = `${baseId}-create-name`
  const unsavedGuardId = `${baseId}-unsaved-guard`
  const existing = selection?.existingProject

  const visibleSections: readonly ProjectSectionId[] = mcpEnabled
    ? ['general', 'permissions', 'mcp']
    : ['general', 'permissions']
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
  const generalChanged = Boolean(project && (nameChanged || shortChanged || colorChanged))
  const dirtySections = [
    ...(generalChanged ? ['常规'] : []),
    ...(permissionsChanged ? ['权限'] : []),
    ...(mcpChanged ? ['MCP'] : []),
  ]
  const hasEditChanges = dirtySections.length > 0

  const editPatch: UpdateProjectRequest = {
    ...(nameChanged ? { name: trimmedName } : {}),
    ...(project && shortChanged ? { shortName: newShortName || null } : {}),
    ...(project && colorChanged ? { color: color ?? null } : {}),
    ...(permissionsChanged ? { executionMode: executionMode ?? null } : {}),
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
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    nameInputRef.current?.select()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  useEffect(() => () => clearTimeout(copyTimerRef.current), [])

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
    clearTimeout(copyTimerRef.current)
    try {
      await platform.copyText(shownDirectory)
      setCopiedPath(true)
      copyTimerRef.current = setTimeout(() => setCopiedPath(false), 1500)
    } catch {
      setError('无法复制目录路径，请手动选择复制。')
    }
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

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, section: ProjectSectionId) {
    const idx = visibleSections.indexOf(section)
    const nextIdx =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? (idx + 1) % visibleSections.length
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? (idx - 1 + visibleSections.length) % visibleSections.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? visibleSections.length - 1
              : -1
    if (nextIdx < 0) return
    event.preventDefault()
    const target = visibleSections[nextIdx]!
    setActiveSection(target)
    tabRefs.current[target]?.focus()
  }

  function handleDialogKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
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
    ...(mcpEnabled && mcpServerIds.length > 0 ? [`${mcpServerIds.length} 个 MCP`] : []),
  ]
  const createPresetCount = Number(hasCustomPermission) + (mcpEnabled ? mcpServerIds.length : 0)

  const guardActive = Boolean(project && closeGuard && hasEditChanges)
  const submitLabel =
    busy === 'save'
      ? project
        ? '正在保存…'
        : '正在处理…'
      : project
        ? '保存'
        : existing
          ? '打开已有项目'
          : '添加项目'

  const footerNode = (
    <footer className="project-dialog-footer" data-guard={guardActive ? 'true' : 'false'}>
      <div className="project-dialog-footer-status" data-tone={guardActive ? 'warn' : undefined}>
        {guardActive ? (
          <>
            <span className="project-dialog-status-dot" aria-hidden="true" />
            <span className="project-dialog-status-text" id={unsavedGuardId}>
              有 {dirtySections.length} 处未保存更改，确认放弃吗？
            </span>
          </>
        ) : layoutMode === 'compact' ? (
          selection && !existing ? (
            <button
              type="button"
              className="project-create-more-btn"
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
            </button>
          ) : null
        ) : project ? (
          hasEditChanges ? (
            <>
              <span className="project-dialog-status-dot" aria-hidden="true" />
              <span
                className="project-dialog-status-text"
                title={`已修改：${dirtySections.join('、')}`}
              >
                已修改：{dirtySections.join('、')}
              </span>
              <button
                type="button"
                className="project-dialog-revert-btn"
                disabled={Boolean(busy)}
                onClick={revertEdit}
              >
                还原
              </button>
            </>
          ) : null
        ) : createPresetParts.length > 0 ? (
          <>
            <span className="project-dialog-status-dot" aria-hidden="true" />
            <span className="project-dialog-status-text">
              已预设：{createPresetParts.join(' · ')}
            </span>
          </>
        ) : null}
      </div>

      <div className="project-dialog-footer-actions">
        {guardActive ? (
          <>
            <Button
              key="discard"
              variant="outline"
              size="sm"
              className="project-dialog-danger-outline"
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
          {submitLabel}
        </Button>
      </div>
    </footer>
  )

  const closeBtn = (
    <button
      type="button"
      className="icon-button project-dialog-close"
      aria-label="关闭弹窗"
      title="关闭 (Esc)"
      disabled={Boolean(busy)}
      onClick={requestClose}
    >
      <X aria-hidden="true" />
    </button>
  )

  return (
    <dialog
      ref={dialogRef}
      className="project-dialog ui-dialog-motion"
      data-layout={layoutMode}
      aria-label={project ? '编辑项目' : '添加项目'}
      onKeyDown={handleDialogKeyDown}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        requestClose()
      }}
      onPointerDown={(event) => {
        const dialog = dialogRef.current
        pressedOutsideRef.current = Boolean(
          dialog && event.target === dialog && isOutsideElement(event, dialog),
        )
      }}
      onPointerUp={(event) => {
        const dialog = dialogRef.current
        if (
          pressedOutsideRef.current &&
          dialog &&
          event.target === dialog &&
          isOutsideElement(event, dialog)
        ) {
          requestClose()
        }
        pressedOutsideRef.current = false
      }}
    >
      <form
        className="project-dialog-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {layoutMode === 'compact' ? (
          <>
            <header className="project-create-header">
              <h1 className="project-create-title">添加项目</h1>
              {closeBtn}
            </header>

            <div className="project-create-body">
              {!selection ? (
                <div className="project-create-empty">
                  <span className="project-create-empty-icon" aria-hidden="true">
                    <FolderOpen />
                  </span>
                  <span className="project-create-empty-title">选择本机项目文件夹</span>
                  <span className="project-create-empty-hint">
                    将本机目录关联为独立项目工作空间。
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={Boolean(busy)}
                    onClick={() => void selectDirectory()}
                  >
                    {busy === 'pick' ? '正在选择…' : '选择目录'}
                  </Button>
                </div>
              ) : existing ? (
                <div className="project-create-existing">
                  <div className="project-create-existing-row">
                    {existingBadge ? (
                      <span
                        className="project-badge project-badge-lg"
                        data-hue={existingBadge.hue}
                        aria-hidden="true"
                      >
                        {existingBadge.abbr}
                      </span>
                    ) : null}
                    <div className="project-create-existing-copy">
                      <span className="project-create-existing-name">{existing.name}</span>
                      <span className="project-create-existing-meta">
                        此目录已添加为「{existing.name}」。
                      </span>
                    </div>
                  </div>
                  <div className="project-create-path-line">
                    <span className="project-create-path-text" title={selection.directory}>
                      {selection.directory}
                    </span>
                    <button
                      type="button"
                      className="project-create-path-change"
                      disabled={Boolean(busy)}
                      onClick={() => void selectDirectory()}
                    >
                      {busy === 'pick' ? '选择中…' : '重新选择'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="project-create-primary-row">
                    <button
                      type="button"
                      className="project-create-badge-trigger"
                      aria-expanded={createBadgeOpen}
                      aria-label="自定义短名与色标"
                      title="自定义短名与色标"
                      disabled={Boolean(busy)}
                      onClick={() => {
                        setCreateBadgeOpen((open) => {
                          if (!open) requestAnimationFrame(() => shortInputRef.current?.focus())
                          return !open
                        })
                      }}
                    >
                      <span
                        className="project-badge project-badge-lg"
                        data-hue={preview.hue}
                        aria-hidden="true"
                      >
                        {preview.abbr}
                      </span>
                      <span className="project-create-badge-overlay" aria-hidden="true">
                        <Pencil />
                      </span>
                    </button>

                    <div className="project-create-axis">
                      <label className="sr-only" htmlFor={createNameId}>
                        项目名称
                      </label>
                      <input
                        ref={nameInputRef}
                        id={createNameId}
                        className="project-field-input project-create-name-input"
                        type="text"
                        value={name}
                        placeholder="输入项目名称"
                        disabled={Boolean(busy)}
                        aria-invalid={showNameError}
                        autoComplete="off"
                        onChange={(event) => handleNameChange(event.currentTarget.value)}
                        onBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
                      />

                      <div className="project-create-path-line">
                        <span className="project-create-path-text" title={selection.directory}>
                          {selection.directory}
                        </span>
                        <button
                          type="button"
                          className="project-create-path-change"
                          disabled={Boolean(busy)}
                          onClick={() => void selectDirectory()}
                        >
                          {busy === 'pick' ? '选择中…' : '更改'}
                        </button>
                      </div>

                      <div
                        className="project-feedback-slot project-create-error-slot"
                        data-state={showNameError ? 'error' : 'empty'}
                      >
                        {showNameError ? `请输入项目名称（不超过 ${nameLimit} 字符）` : '\u00a0'}
                      </div>
                    </div>
                  </div>

                  {createBadgeOpen ? (
                    <ProjectCreateBadgePopover
                      badge={badgeControls}
                      shortInputRef={shortInputRef}
                    />
                  ) : null}
                </>
              )}

              {error ? (
                <p role="alert" className="project-dialog-error-banner">
                  {error}
                </p>
              ) : null}
            </div>

            {footerNode}
          </>
        ) : (
          <>
            <header className="project-dialog-top-header">
              <div className="project-dialog-identity">
                <span
                  className="project-badge project-badge-md"
                  data-hue={preview.hue}
                  aria-label={`徽标 ${preview.abbr}`}
                >
                  {preview.abbr}
                </span>
                <div className="project-dialog-identity-text">
                  <h1 className="project-dialog-top-name" title={displayName}>
                    {displayName}
                  </h1>
                  {isCreate ? <span className="project-dialog-pill-tag">新建</span> : null}
                  {shownWorkspaceName ? (
                    <span className="project-dialog-top-workspace" title={shownDirectory}>
                      {shownWorkspaceName}
                    </span>
                  ) : null}
                </div>
              </div>
              {closeBtn}
            </header>

            <div className="project-dialog-columns">
              <aside className="project-dialog-nav-pane" aria-label="项目配置分区">
                <div
                  className="project-dialog-nav-list"
                  role="tablist"
                  aria-orientation="vertical"
                  aria-label="项目配置分类"
                >
                  {navItems.map(({ id, label, Icon, dirty, count }) => (
                    <button
                      key={id}
                      ref={(node) => {
                        tabRefs.current[id] = node
                      }}
                      type="button"
                      role="tab"
                      className="project-dialog-nav-item"
                      tabIndex={currentSection === id ? 0 : -1}
                      aria-selected={currentSection === id}
                      disabled={Boolean(busy)}
                      onClick={() => setActiveSection(id)}
                      onKeyDown={(event) => handleTabKeyDown(event, id)}
                    >
                      <Icon aria-hidden="true" />
                      <span className="project-dialog-nav-label">{label}</span>
                      <span className="project-dialog-nav-trailing">
                        <span
                          className="project-dialog-dirty-dot"
                          data-visible={dirty ? 'true' : 'false'}
                          aria-hidden="true"
                        />
                        {count !== null ? (
                          <span className="project-dialog-nav-count">{count}</span>
                        ) : null}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="project-dialog-nav-footer">
                  {isCreate ? (
                    <button
                      type="button"
                      className="project-dialog-nav-footer-link"
                      disabled={Boolean(busy)}
                      onClick={() => {
                        setCreateExpanded(false)
                        setActiveSection('general')
                      }}
                    >
                      <SidebarArrowLeftIcon aria-hidden="true" />
                      <span>收起为精简创建</span>
                    </button>
                  ) : typeof conversationCount === 'number' ? (
                    <span>{conversationCount} 条会话</span>
                  ) : null}
                </div>
              </aside>

              <div className="project-dialog-main">
                <div className="project-dialog-body scroll-fade-y" role="tabpanel">
                  {currentSection === 'permissions' ? (
                    <ProjectPermissionFields
                      value={effectiveExecutionMode}
                      platformDefault={platformDefaultMode}
                      supportedModes={supportedExecutionModes}
                      needsFullAutoConfirm={requiresFullAutoConfirm}
                      fullAutoConfirmed={fullAutoConfirmed}
                      confirmCheckRef={fullAutoConfirmRef}
                      disabled={Boolean(busy)}
                      onChange={handleExecutionModeChange}
                      onFullAutoConfirmChange={setFullAutoConfirmed}
                      onReset={() => handleExecutionModeChange(platformDefaultMode)}
                    />
                  ) : currentSection === 'mcp' && mcpEnabled ? (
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
                  ) : (
                    <>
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
                      {shownDirectory ? (
                        <section className="project-dialog-section" aria-label="本机目录">
                          <span className="project-field-label">本机目录</span>
                          <div className="project-dir-strip">
                            <span className="project-dir-value" title={shownDirectory}>
                              {shownDirectory}
                            </span>
                            {isCreate ? (
                              <button
                                type="button"
                                className="project-dir-action-btn"
                                disabled={Boolean(busy)}
                                onClick={() => void selectDirectory()}
                              >
                                {busy === 'pick' ? '选择中…' : '更改'}
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="project-dir-action-btn project-dir-copy-btn"
                                  disabled={Boolean(busy)}
                                  onClick={() => void copyDirectory()}
                                >
                                  {copiedPath ? '已复制' : '复制'}
                                </button>
                                <span className="sr-only" role="status">
                                  {copiedPath ? '已复制项目路径' : ''}
                                </span>
                              </>
                            )}
                          </div>
                        </section>
                      ) : null}
                      {!isCreate && onRequestDelete ? (
                        <section
                          className="project-dialog-section project-dialog-danger-section"
                          aria-label="移除项目"
                        >
                          <div className="project-dialog-danger-row">
                            <div className="project-dialog-danger-copy">
                              <span className="project-dialog-danger-title">移除项目</span>
                              <span className="project-dialog-danger-desc">
                                从 Ashore 移除该项目并删除旗下对话，不会删除本机目录文件。
                              </span>
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              className="project-dialog-danger-outline shrink-0"
                              disabled={Boolean(busy)}
                              onClick={onRequestDelete}
                            >
                              移除项目
                            </Button>
                          </div>
                        </section>
                      ) : null}
                    </>
                  )}
                  {error ? (
                    <p role="alert" className="project-dialog-error-banner">
                      {error}
                    </p>
                  ) : null}
                </div>

                {footerNode}
              </div>
            </div>
          </>
        )}
      </form>
    </dialog>
  )
}
