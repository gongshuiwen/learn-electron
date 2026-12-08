import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { httpConstraints, ProjectName, ProjectShortName, type Project } from '@/api'
import { Button, ModalDialog } from '@/components'
import { McpServerChecklist, sameIdList } from '@/features/mcp'
import type { Platform, ProjectSelection } from '@/platform'
import {
  computeSmartProjectBadges,
  projectBadgeHueLabels,
  projectBadgeHues,
  projectBadgeText,
} from '../state/project-badges'
import { cacheProject, projectErrorMessage, saveProject } from '../state/project-queries'

export type ProjectDialogAction =
  | { kind: 'add'; selection: ProjectSelection | null; error: string | null }
  | { kind: 'edit'; project: Project }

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
  onOpenMcpSettings,
  onClose,
  onOpenProject,
}: {
  action: ProjectDialogAction
  bridge: NonNullable<Platform['projects']>
  projects: readonly Project[]
  mcpEnabled?: boolean
  onOpenMcpSettings?: (() => void) | undefined
  onClose: () => void
  onOpenProject: (project: Project, created: boolean) => void
}) {
  const client = useQueryClient()
  const project = action.kind === 'edit' ? action.project : undefined
  const [selection, setSelection] = useState(action.kind === 'add' ? action.selection : null)
  const [name, setName] = useState(project?.name ?? suggestedName(selection))
  const [shortName, setShortName] = useState(project?.shortName ?? '')
  const [color, setColor] = useState(project?.color)
  const [mcpServerIds, setMcpServerIds] = useState<string[]>(() => [
    ...(project?.mcpServerIds ?? []),
  ])
  const [directory, setDirectory] = useState<string>()
  const [busy, setBusy] = useState<'pick' | 'save' | null>(null)
  const [error, setError] = useState(action.kind === 'add' ? action.error : null)
  const existing = selection?.existingProject

  const trimmedName = name.trim()
  const newShortName = projectBadgeText(shortName)
  const mcpChanged = Boolean(
    project && mcpEnabled && !sameIdList(mcpServerIds, project.mcpServerIds),
  )
  const patch = {
    ...(project && name !== project.name && trimmedName !== project.name
      ? { name: trimmedName }
      : {}),
    ...(newShortName !== (project?.shortName ?? '') ? { shortName: newShortName || null } : {}),
    ...(color !== project?.color ? { color: color ?? null } : {}),
    ...(mcpChanged ? { mcpServerIds } : {}),
  }
  const invalidName =
    (!project || patch.name !== undefined) && !ProjectName.safeParse(trimmedName).success
  const invalidShortName = Boolean(
    newShortName && !ProjectShortName.safeParse(newShortName).success,
  )
  const canSubmit = Boolean(
    existing ||
    ((project || selection) &&
      !invalidName &&
      !invalidShortName &&
      (!project || Object.keys(patch).length)),
  )
  const preview =
    project &&
    computeSmartProjectBadges(
      projects.map((entry) =>
        entry.id === project.id
          ? {
              id: project.id,
              name: trimmedName || project.name,
              ...(newShortName && !invalidShortName ? { shortName: newShortName } : {}),
              ...(color ? { color } : {}),
            }
          : entry,
      ),
    ).get(project.id)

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

  async function selectDirectory() {
    setBusy('pick')
    setError(null)
    try {
      const next = await bridge.pickProjectDirectory()
      if (!next) return
      if (!selection || name === suggestedName(selection)) setName(suggestedName(next))
      setSelection(next)
    } catch (failure) {
      setError(projectErrorMessage(failure))
    } finally {
      setBusy(null)
    }
  }

  function discardSelection() {
    if (selection) void bridge.discardProjectSelection(selection.selectionId).catch(() => {})
  }

  async function submit() {
    if (busy || !canSubmit) return
    setBusy('save')
    setError(null)
    try {
      if (project) {
        await saveProject(client, project.id, patch)
        onClose()
      } else if (existing) {
        const saved = projects.find(({ id }) => id === existing.id) ?? existing
        await cacheProject(client, saved)
        discardSelection()
        onOpenProject(saved, false)
      } else if (selection) {
        const result = await bridge.confirmProject(selection.selectionId, trimmedName)
        if (result.created) {
          await cacheProject(client, result.project)
          onOpenProject(result.project, true)
        } else {
          setSelection({ ...selection, existingProject: result.project })
        }
      }
    } catch (failure) {
      setError(projectErrorMessage(failure))
    } finally {
      setBusy(null)
    }
  }

  function close() {
    discardSelection()
    onClose()
  }

  const shownDirectory = selection?.directory ?? directory ?? project?.workspaceName

  return (
    <ModalDialog
      labelledBy="project-dialog-title"
      busy={Boolean(busy)}
      className="project-dialog"
      onClose={close}
      onOpen={(dialog) => dialog.querySelector('input')?.select()}
    >
      <form
        className="ui-form"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <h2 id="project-dialog-title" className="dialog-title">
          {project ? '编辑项目' : '添加项目'}
        </h2>
        <div className="project-directory-field">
          <div>
            <div className="project-field-label">本机目录</div>
            {shownDirectory ? (
              <div className="project-directory-value" title={shownDirectory}>
                {shownDirectory}
              </div>
            ) : null}
          </div>
          {!project ? (
            <Button
              variant="outline"
              disabled={Boolean(busy)}
              onClick={() => void selectDirectory()}
            >
              {busy === 'pick' ? '正在选择…' : selection ? '重新选择' : '选择目录'}
            </Button>
          ) : null}
        </div>
        {existing ? (
          <p className="dialog-description">此目录已添加为「{existing.name}」。</p>
        ) : project || selection ? (
          <label className="project-dialog-field">
            <span className="project-field-label">项目名称</span>
            <input
              value={name}
              disabled={Boolean(busy)}
              aria-invalid={invalidName}
              onChange={(event) => setName(event.currentTarget.value)}
            />
            {invalidName ? (
              <span className="danger-action text-sm">请输入项目名称，最多 {nameLimit} 字符。</span>
            ) : null}
          </label>
        ) : null}
        {project && preview ? (
          <div className="project-dialog-badge">
            <div className="project-dialog-badge-heading">
              <span className="project-field-label">徽标预览</span>
              <span
                className="project-badge"
                data-hue={preview.hue}
                aria-label={`徽标 ${preview.abbr}`}
              >
                {preview.abbr}
              </span>
            </div>
            <label className="project-dialog-field">
              <span className="project-field-label">短名（1–2 字符）</span>
              <input
                className="project-short-name"
                value={shortName}
                placeholder={preview.abbr}
                disabled={Boolean(busy)}
                aria-invalid={invalidShortName}
                onChange={(event) => setShortName(event.currentTarget.value)}
              />
              {invalidShortName ? (
                <span className="danger-action text-sm">短名最多 2 个字符。</span>
              ) : null}
            </label>
            <fieldset className="project-dialog-field" disabled={Boolean(busy)}>
              <legend className="project-field-label">颜色</legend>
              <div className="project-badge-hues">
                <button
                  type="button"
                  className="project-auto-color"
                  aria-pressed={color === undefined}
                  onClick={() => setColor(undefined)}
                >
                  自动
                </button>
                {projectBadgeHues.map((hue) => (
                  <button
                    key={hue}
                    type="button"
                    className="project-badge-hue-option"
                    data-hue={hue}
                    aria-pressed={hue === color}
                    aria-label={projectBadgeHueLabels[hue]}
                    title={projectBadgeHueLabels[hue]}
                    onClick={() => setColor(hue)}
                  >
                    {preview.abbr}
                  </button>
                ))}
              </div>
            </fieldset>
            {color || shortName ? (
              <button
                type="button"
                className="project-reset-badge"
                disabled={Boolean(busy)}
                onClick={() => {
                  setShortName('')
                  setColor(undefined)
                }}
              >
                恢复默认徽标
              </button>
            ) : null}
          </div>
        ) : null}
        {project && mcpEnabled ? (
          <McpServerChecklist
            selectedIds={mcpServerIds}
            disabled={Boolean(busy)}
            onChange={setMcpServerIds}
            onOpenSettings={onOpenMcpSettings}
          />
        ) : null}
        {error ? (
          <p role="alert" className="danger-action text-sm">
            {error}
          </p>
        ) : null}
        <div className="dialog-actions">
          <Button variant="outline" disabled={Boolean(busy)} onClick={close}>
            取消
          </Button>
          <Button type="submit" disabled={Boolean(busy) || !canSubmit}>
            {busy === 'save'
              ? '正在处理…'
              : project
                ? '保存'
                : existing
                  ? '打开已有项目'
                  : '添加项目'}
          </Button>
        </div>
      </form>
    </ModalDialog>
  )
}
