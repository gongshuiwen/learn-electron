import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { Conversation, ExecutionMode, Project } from '@/api'
import { platform, type Platform, type ProjectSelection } from '@/platform'
import {
  makeAcpAgent,
  makeAcpAgentsState,
  makeMcpServer,
  makeMcpServersState,
  makeMeta,
  renderApp,
} from './harness'

const timestamp = '2026-12-08T10:00:00.000Z'

function patchPlatform(
  projects: Platform['projects'],
  copyText?: Platform['copyText'],
): () => void {
  const mutable = platform as {
    projects?: Platform['projects']
    copyText: Platform['copyText']
  }
  const previousProjects = mutable.projects
  const previousCopyText = mutable.copyText
  mutable.projects = projects
  if (copyText) mutable.copyText = copyText
  return () => {
    mutable.projects = previousProjects
    mutable.copyText = previousCopyText
  }
}

test('renders Scheme A split workbench for editing projects, guards unsaved changes, copies path, and avoids layout shift on validation errors', async () => {
  const projects: Project[] = [
    {
      id: 'proj-ashore',
      name: 'Ashore Desktop',
      workspaceName: 'learn-electron',
      shortName: 'AS',
      color: 'pine',
      mcpServerIds: ['mcp-github'],
    },
  ]
  const conversations: Conversation[] = [
    {
      id: 'conv-1',
      title: '桌面架构梳理',
      createdAt: timestamp,
      updatedAt: timestamp,
      pinned: false,
      agent: { projectId: 'proj-ashore', workspaceName: 'learn-electron' },
    },
    {
      id: 'conv-2',
      title: '契约检查',
      createdAt: timestamp,
      updatedAt: timestamp,
      pinned: false,
      agent: { projectId: 'proj-ashore', workspaceName: 'learn-electron' },
    },
  ]
  const servers = [
    makeMcpServer('mcp-github', {
      name: 'GitHub Repository',
      status: 'connected',
      tools: [{ name: 'list_prs', description: '列出 PR' }],
    }),
    makeMcpServer('mcp-figma', {
      name: 'Figma Design',
      status: 'idle',
    }),
  ]
  const patches: Array<Record<string, unknown>> = []
  const copied: string[] = []

  const restore = patchPlatform(
    {
      pickProjectDirectory: () => Promise.resolve(null),
      confirmProject: () => Promise.reject(new Error('unused')),
      discardProjectSelection: () => Promise.resolve(),
      getProjectDirectory: () => Promise.resolve('E:\\workspace\\learn-electron'),
    },
    (text) => {
      copied.push(text)
      return Promise.resolve()
    },
  )

  try {
    await renderApp({
      viewport: { width: 1280, height: 760 },
      waitForWelcome: false,
      handlers: [
        http.get('/api/v1/meta', () =>
          HttpResponse.json(
            makeMeta({
              engine: 'mock',
              capabilities: { tools: true, editFiles: true, runCommands: true, mcp: true },
            }),
          ),
        ),
        http.get('/api/v1/projects', () => HttpResponse.json(projects)),
        http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
        http.get('/api/v1/conversations/:id', ({ params }) => {
          const matched = conversations.find((item) => item.id === params.id)
          if (!matched) return new HttpResponse(null, { status: 404 })
          return HttpResponse.json({
            conversation: matched,
            messages: [],
            run: null,
            sequence: 0,
          })
        }),
        http.get('/api/v1/mcp-servers', () =>
          HttpResponse.json(makeMcpServersState({ enabled: true, stdioEnabled: true, servers })),
        ),
        http.patch('/api/v1/projects/:id', async ({ params, request }) => {
          const body = (await request.json()) as Record<string, unknown>
          patches.push(body)
          const idx = projects.findIndex((item) => item.id === params.id)
          if (idx < 0) return new HttpResponse(null, { status: 404 })
          projects[idx] = { ...projects[idx]!, ...body }
          return HttpResponse.json(projects[idx])
        }),
      ],
    })

    const sidebar = page.getByRole('complementary', { name: '会话侧栏', exact: true })
    await sidebar.getByRole('button', { name: 'Ashore Desktop', exact: true }).click()
    await sidebar.getByRole('button', { name: '项目菜单「Ashore Desktop」', exact: true }).click()
    await page
      .getByRole('menu', { name: '项目菜单「Ashore Desktop」', exact: true })
      .getByRole('menuitem', { name: '编辑项目', exact: true })
      .click()

    const dialog = page.getByRole('dialog', { name: '编辑项目', exact: true })
    await expect.element(dialog).toBeVisible()
    expect(dialog.element().getAttribute('data-layout')).toBe('split')

    // Left rail anchors the project identity, right header stays minimal without duplicate section title, and sidebar footer shows conversation count.
    const dialogEl = dialog.element() as HTMLElement
    const anchor = dialogEl.querySelector<HTMLElement>('[data-slot="project-identity-anchor"]')!
    expect(anchor.textContent).toContain('Ashore Desktop')
    await expect
      .element(dialog.getByRole('heading', { name: '常规', exact: true, level: 1 }))
      .toBeInTheDocument()
    expect(dialogEl.querySelector('[data-slot="pane-header"]')?.hasAttribute('data-minimal')).toBe(
      true,
    )
    await expect.element(dialog.getByText('2 条会话', { exact: true })).toBeVisible()

    // Split workbench shares 920x680 geometry with SettingsDialog and aligns sidebar/pane footers.
    expect(dialogEl.offsetWidth).toBe(920)
    expect(dialogEl.offsetHeight).toBe(680)
    const navFooter = dialogEl.querySelector<HTMLElement>('[data-slot="project-nav-footer"]')!
    const paneFooter = dialogEl.querySelector<HTMLElement>('[data-slot="pane-footer"]')!
    expect(Math.abs(navFooter.offsetHeight - paneFooter.offsetHeight)).toBeLessThanOrEqual(1)
    expect(
      Math.abs(
        navFooter.getBoundingClientRect().bottom - paneFooter.getBoundingClientRect().bottom,
      ),
    ).toBeLessThanOrEqual(1)

    // Copy local directory path without shifting surrounding layout.
    await expect
      .element(dialog.getByText('E:\\workspace\\learn-electron', { exact: true }))
      .toBeVisible()
    const copyBtn = dialog.getByRole('button', { name: '复制', exact: true })
    const copyWidthBefore = (copyBtn.element() as HTMLElement).offsetWidth
    await copyBtn.click()
    expect(copied).toEqual(['E:\\workspace\\learn-electron'])
    const copiedBtn = dialog.getByRole('button', { name: '已复制', exact: true })
    await expect.element(copiedBtn).toBeVisible()
    expect((copiedBtn.element() as HTMLElement).offsetWidth).toBe(copyWidthBefore)

    // Validation on blur displays error inside reserved slot with zero vertical shift of the palette row.
    const paletteRow = dialog
      .element()
      .querySelector<HTMLElement>('[data-slot="project-palette-row"]')!
    const paletteTopBefore = paletteRow.offsetTop
    const nameInput = dialog.getByRole('textbox', { name: '项目名称', exact: true })
    await nameInput.fill('')
    await userEvent.tab()
    await expect.element(dialog.getByText(/请输入项目名称/)).toBeVisible()
    expect(paletteRow.offsetTop).toBe(paletteTopBefore)
    await expect.element(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled()

    // Fill valid new name and switch tabs via keyboard ArrowDown (常规 -> 权限 -> MCP).
    await nameInput.fill('Ashore Studio')
    const generalTab = dialog.getByRole('tab', { name: '常规', exact: true })
    const permissionsTab = dialog.getByRole('tab', { name: '权限', exact: true })
    const mcpTab = dialog.getByRole('tab', { name: /MCP/ })
    await generalTab.click()
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(permissionsTab).toHaveAttribute('aria-selected', 'true')
    await expect
      .element(dialog.getByRole('heading', { name: '权限', exact: true, level: 1 }))
      .toBeVisible()
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(mcpTab).toHaveAttribute('aria-selected', 'true')
    await expect
      .element(dialog.getByRole('heading', { name: 'MCP', exact: true, level: 1 }))
      .toBeVisible()
    await expect.element(dialog.getByText('已选 1 / 2', { exact: true })).toBeVisible()

    // Narrow viewport switches vertical tabs into a compact rounded horizontal strip without stretching items to 100%.
    await page.viewport(640, 760)
    try {
      const tabList = dialog.getByRole('tablist').element() as HTMLElement
      await expect.poll(() => getComputedStyle(tabList).flexDirection).toBe('row')
      expect(Number.parseFloat(getComputedStyle(tabList).borderTopLeftRadius)).toBeGreaterThan(0)
      expect(tabList.scrollWidth).toBeLessThanOrEqual(tabList.clientWidth + 1)
      for (const tab of [generalTab, permissionsTab, mcpTab]) {
        expect(tab.element().getBoundingClientRect().width).toBeLessThan(tabList.clientWidth / 2)
      }
    } finally {
      await page.viewport(1280, 760)
    }

    await dialog.getByRole('checkbox', { name: /Figma Design/ }).click()

    // Pressing Escape with unsaved edits reveals inline guard with destructive discard action.
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog.getByText(/有 2 处未保存更改/)).toBeVisible()
    await expect
      .element(dialog.getByRole('button', { name: '放弃更改', exact: true }))
      .toHaveAttribute('data-variant', 'destructive')
    await dialog.getByRole('button', { name: '继续编辑', exact: true }).click()
    await expect.element(dialog.getByText('已修改：常规、MCP', { exact: true })).toBeVisible()

    // Save persists both General and MCP edits in one PATCH payload.
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(patches).toEqual([
      {
        name: 'Ashore Studio',
        mcpServerIds: ['mcp-github', 'mcp-figma'],
      },
    ])
  } finally {
    restore()
  }
})

test('supports progressive compact create, inline badge popover, MCP expansion, and idempotent retry when follow-up PATCH fails', async () => {
  const selection: ProjectSelection = {
    selectionId: 'sel-create-1',
    directory: 'E:\\workspace\\athena-design',
    workspaceName: 'athena-design',
  }
  const existingSelection: ProjectSelection = {
    selectionId: 'sel-existing-1',
    directory: 'E:\\workspace\\existing-repo',
    workspaceName: 'existing-repo',
    existingProject: {
      id: 'proj-existing',
      name: 'Existing Repo',
      workspaceName: 'existing-repo',
    },
  }
  const projects: Project[] = [
    {
      id: 'proj-existing',
      name: 'Existing Repo',
      workspaceName: 'existing-repo',
      shortName: 'ER',
      color: 'slate',
    },
  ]
  const servers = [makeMcpServer('mcp-figma', { name: 'Figma Design', status: 'connected' })]

  let pickCall = 0
  const confirmProject = vi.fn((_selectionId: string, name: string) => {
    const created: Project = {
      id: 'proj-new-1',
      name,
      workspaceName: selection.workspaceName,
    }
    projects.unshift(created)
    return Promise.resolve({ project: created, created: true })
  })
  const discardProjectSelection = vi.fn(() => Promise.resolve())
  let failPatchOnce = true
  const patchPayloads: Array<Record<string, unknown>> = []

  const restore = patchPlatform({
    pickProjectDirectory: () => {
      pickCall += 1
      return Promise.resolve(pickCall === 1 ? selection : existingSelection)
    },
    confirmProject,
    discardProjectSelection,
    getProjectDirectory: () => Promise.resolve(selection.directory),
  })

  try {
    await renderApp({
      viewport: { width: 1280, height: 760 },
      waitForWelcome: false,
      handlers: [
        http.get('/api/v1/meta', () =>
          HttpResponse.json(
            makeMeta({
              engine: 'mock',
              capabilities: { tools: true, editFiles: true, runCommands: true, mcp: true },
            }),
          ),
        ),
        http.get('/api/v1/projects', () => HttpResponse.json(projects)),
        http.get('/api/v1/mcp-servers', () =>
          HttpResponse.json(makeMcpServersState({ enabled: true, stdioEnabled: true, servers })),
        ),
        http.patch('/api/v1/projects/:id', async ({ params, request }) => {
          const body = (await request.json()) as Record<string, unknown>
          patchPayloads.push(body)
          if (failPatchOnce) {
            failPatchOnce = false
            return HttpResponse.json(
              { error: { code: 'internal_error', message: '暂存项目附加配置失败' } },
              { status: 500 },
            )
          }
          const idx = projects.findIndex((item) => item.id === params.id)
          if (idx < 0) return new HttpResponse(null, { status: 404 })
          projects[idx] = { ...projects[idx]!, ...body }
          return HttpResponse.json(projects[idx])
        }),
      ],
    })

    await page.getByRole('button', { name: '添加项目', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '添加项目', exact: true })
    await expect.element(dialog).toBeVisible()
    expect(dialog.element().getAttribute('data-layout')).toBe('compact')

    // Open inline badge popover to customize short name and color.
    await dialog.getByRole('button', { name: '自定义短名与色标', exact: true }).click()
    await dialog.getByRole('textbox', { name: '短名（1–2 字符）' }).fill('AD')
    await dialog.getByRole('button', { name: '暖赭', exact: true }).click()

    // Expand in-place to Scheme A split workbench, pick read_only default permission and an MCP server.
    await dialog.getByRole('button', { name: '权限与 MCP', exact: true }).click()
    expect(dialog.element().getAttribute('data-layout')).toBe('split')
    await expect
      .element(dialog.getByRole('tab', { name: '权限', exact: true }))
      .toHaveAttribute('aria-selected', 'true')
    await dialog.getByRole('radio', { name: /只读/ }).click()
    await dialog.getByRole('tab', { name: /MCP/ }).click()
    await dialog.getByRole('checkbox', { name: /Figma Design/ }).click()

    // Collapse back to compact create and verify combined preset count updates.
    await dialog.getByRole('button', { name: '收起为精简创建', exact: true }).click()
    expect(dialog.element().getAttribute('data-layout')).toBe('compact')
    await expect
      .element(dialog.getByRole('button', { name: '权限与 MCP (2)', exact: true }))
      .toBeVisible()

    // First submit creates project then fails follow-up PATCH; retry only sends PATCH without duplicate confirmProject.
    await dialog.getByRole('button', { name: '添加项目', exact: true }).click()
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('暂存项目附加配置失败')
    expect(confirmProject).toHaveBeenCalledTimes(1)

    await dialog.getByRole('button', { name: '添加项目', exact: true }).click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(confirmProject).toHaveBeenCalledTimes(1)
    expect(patchPayloads).toEqual([
      { shortName: 'AD', color: 'ochre', executionMode: 'read_only', mcpServerIds: ['mcp-figma'] },
      { shortName: 'AD', color: 'ochre', executionMode: 'read_only', mcpServerIds: ['mcp-figma'] },
    ])

    // Second add-project pick hits an existing directory and opens it cleanly.
    await page.getByRole('button', { name: '添加项目', exact: true }).click()
    await expect
      .element(dialog.getByText('此目录已添加为「Existing Repo」。', { exact: true }))
      .toBeVisible()
    await dialog.getByRole('button', { name: '打开已有项目', exact: true }).click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(discardProjectSelection).toHaveBeenCalledWith(existingSelection.selectionId)
  } finally {
    restore()
  }
})

test('restores narrow navigation after picker cancellation and fits the project editor without MCP', async () => {
  const projects: Project[] = [
    {
      id: 'proj-simple',
      name: 'Enterprise Multi-Region Observability Console',
      workspaceName: 'observability-console',
    },
  ]

  const picker = Promise.withResolvers<null>()
  const restore = patchPlatform({
    pickProjectDirectory: () => picker.promise,
    confirmProject: () => Promise.reject(new Error('unused')),
    discardProjectSelection: () => Promise.resolve(),
    getProjectDirectory: () => Promise.resolve('E:\\workspace\\observability-console'),
  })

  try {
    await renderApp({
      viewport: { width: 390, height: 720 },
      handlers: [
        http.get('/api/v1/meta', () =>
          HttpResponse.json(
            makeMeta({
              engine: 'mock',
              capabilities: { tools: true, editFiles: true, runCommands: true, mcp: false },
            }),
          ),
        ),
        http.get('/api/v1/projects', () => HttpResponse.json(projects)),
      ],
    })

    await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
    const drawer = page.getByRole('dialog', { name: '会话导航', exact: true })
    const addProject = drawer.getByRole('button', { name: '添加项目', exact: true })
    await addProject.click()
    await expect.element(drawer).not.toBeInTheDocument()
    picker.resolve(null)
    await expect.element(addProject).toHaveFocus()
    await drawer
      .getByRole('button', { name: 'Enterprise Multi-Region Observability Console', exact: true })
      .click()
    await drawer
      .getByRole('button', {
        name: '项目菜单「Enterprise Multi-Region Observability Console」',
        exact: true,
      })
      .click()
    await page
      .getByRole('menu', {
        name: '项目菜单「Enterprise Multi-Region Observability Console」',
        exact: true,
      })
      .getByRole('menuitem', { name: '编辑项目', exact: true })
      .click()

    const dialog = page.getByRole('dialog', { name: '编辑项目', exact: true })
    await expect.element(dialog).toBeVisible()
    expect(dialog.element().getAttribute('data-layout')).toBe('split')
    await expect.element(dialog.getByRole('tab', { name: '常规', exact: true })).toBeVisible()
    await expect.element(dialog.getByRole('tab', { name: '权限', exact: true })).toBeVisible()
    await expect.element(dialog.getByRole('tab', { name: /MCP/ })).not.toBeInTheDocument()
    expect(dialog.element().scrollWidth).toBeLessThanOrEqual(dialog.element().clientWidth + 1)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      document.documentElement.clientWidth,
    )
    await page.viewport(1280, 760)
  } finally {
    restore()
  }
})

test('configures project default executionMode with full_auto risk confirmation, inherits into new drafts, and preserves draft overrides', async () => {
  const projects: Project[] = [
    {
      id: 'proj-perm',
      name: 'Permission Lab',
      workspaceName: 'permission-lab',
      shortName: 'PL',
      color: 'slate',
    },
  ]
  const patches: Array<Record<string, unknown>> = []
  const restore = patchPlatform({
    pickProjectDirectory: () => Promise.resolve(null),
    confirmProject: () => Promise.reject(new Error('unused')),
    discardProjectSelection: () => Promise.resolve(),
    getProjectDirectory: () => Promise.resolve('E:\\workspace\\permission-lab'),
  })

  try {
    await renderApp({
      viewport: { width: 1280, height: 760 },
      handlers: [
        http.get('/api/v1/meta', () =>
          HttpResponse.json(
            makeMeta({
              engine: 'mock',
              capabilities: { tools: true, editFiles: true, runCommands: true, mcp: false },
            }),
          ),
        ),
        http.get('/api/v1/projects', () => HttpResponse.json(projects)),
        http.patch('/api/v1/projects/:id', async ({ params, request }) => {
          const body = (await request.json()) as Record<string, unknown>
          patches.push(body)
          const idx = projects.findIndex((item) => item.id === params.id)
          if (idx < 0) return new HttpResponse(null, { status: 404 })
          const next: Project = { ...projects[idx]! }
          if (body.executionMode === null) delete next.executionMode
          else if (typeof body.executionMode === 'string') {
            next.executionMode = body.executionMode as ExecutionMode
          }
          projects[idx] = next
          return HttpResponse.json(next)
        }),
      ],
    })

    const sidebar = page.getByRole('complementary', { name: '会话侧栏', exact: true })
    const rail = sidebar.getByRole('navigation', { name: '空间导航', exact: true })
    await rail.getByRole('button', { name: 'Permission Lab', exact: true }).click()
    await rail.getByRole('button', { name: '在「Permission Lab」中新建对话', exact: true }).click()

    const permissionTrigger = page.getByRole('button', { name: '选择会话执行权限', exact: true })
    await expect.element(permissionTrigger).toHaveTextContent('自动编辑')

    // Open Edit Project -> Permissions tab, pick full_auto, verify risk checkbox gates Save.
    await sidebar.getByRole('button', { name: '项目菜单「Permission Lab」', exact: true }).click()
    await page
      .getByRole('menu', { name: '项目菜单「Permission Lab」', exact: true })
      .getByRole('menuitem', { name: '编辑项目', exact: true })
      .click()

    const dialog = page.getByRole('dialog', { name: '编辑项目', exact: true })
    await dialog.getByRole('tab', { name: '权限', exact: true }).click()
    await dialog.getByRole('radio', { name: /全自动/ }).click()
    await expect.element(dialog.getByText(/无系统沙箱隔离/)).toBeVisible()
    const saveBtn = dialog.getByRole('button', { name: '保存', exact: true })
    await expect.element(saveBtn).toBeDisabled()

    await dialog.getByRole('checkbox', { name: /我了解风险/ }).click()
    await expect.element(saveBtn).toBeEnabled()
    await saveBtn.click()
    await expect.element(dialog).not.toBeInTheDocument()

    // Untouched project draft immediately inherits full_auto and tags it as 项目默认 in PermissionPicker.
    await expect.element(permissionTrigger).toHaveTextContent('全自动')
    await permissionTrigger.click()
    const pickerMenu = page.getByRole('menu', { name: '会话执行权限', exact: true })
    await expect
      .element(pickerMenu.getByRole('menuitemradio', { name: /全自动/ }).getByText('项目默认'))
      .toBeVisible()
    await expect
      .element(pickerMenu.getByRole('menuitemradio', { name: /自动编辑/ }).getByText('默认'))
      .not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')

    // Resetting project default back to platform default sends executionMode: null and updates untouched draft.
    await sidebar.getByRole('button', { name: '项目菜单「Permission Lab」', exact: true }).click()
    await page
      .getByRole('menu', { name: '项目菜单「Permission Lab」', exact: true })
      .getByRole('menuitem', { name: '编辑项目', exact: true })
      .click()
    await dialog.getByRole('tab', { name: '权限', exact: true }).click()
    await dialog.getByRole('button', { name: '恢复平台默认', exact: true }).click()
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect.element(dialog).not.toBeInTheDocument()
    await expect.element(permissionTrigger).toHaveTextContent('自动编辑')

    // Explicit per-draft override stays intact even if project default is changed afterward.
    await permissionTrigger.click()
    await page.getByRole('menuitemradio', { name: /只读/ }).click()
    await expect.element(permissionTrigger).toHaveTextContent('只读')

    await sidebar.getByRole('button', { name: '项目菜单「Permission Lab」', exact: true }).click()
    await page
      .getByRole('menu', { name: '项目菜单「Permission Lab」', exact: true })
      .getByRole('menuitem', { name: '编辑项目', exact: true })
      .click()
    await dialog.getByRole('tab', { name: '权限', exact: true }).click()
    await dialog.getByRole('radio', { name: /全自动/ }).click()
    await dialog.getByRole('checkbox', { name: /我了解风险/ }).click()
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect.element(dialog).not.toBeInTheDocument()
    await expect.element(permissionTrigger).toHaveTextContent('只读')

    expect(patches).toEqual([
      { executionMode: 'full_auto' },
      { executionMode: null },
      { executionMode: 'full_auto' },
    ])
  } finally {
    restore()
  }
})

test('deletes a project from ProjectDialog danger zone with confirmation, busy retry, and cache/scope cleanup', async () => {
  let projects: Project[] = [
    {
      id: 'proj-remove',
      name: 'Legacy Pipeline',
      workspaceName: 'legacy-pipeline',
      shortName: 'LP',
      color: 'ochre',
    },
  ]
  let conversations: Conversation[] = [
    {
      id: 'proj-conv-1',
      title: '清理任务 1',
      createdAt: timestamp,
      updatedAt: timestamp,
      pinned: false,
      agent: { projectId: 'proj-remove', workspaceName: 'legacy-pipeline' },
    },
    {
      id: 'proj-conv-2',
      title: '清理任务 2',
      createdAt: timestamp,
      updatedAt: timestamp,
      pinned: false,
      agent: { projectId: 'proj-remove', workspaceName: 'legacy-pipeline' },
    },
    {
      id: 'general-keep',
      title: '保留普通对话',
      createdAt: timestamp,
      updatedAt: timestamp,
      pinned: false,
    },
  ]
  let failBusyOnce = true
  const removing = Promise.withResolvers<void>()
  const deleteCalls: string[] = []
  const restore = patchPlatform({
    pickProjectDirectory: () => Promise.resolve(null),
    confirmProject: () => Promise.reject(new Error('unused')),
    discardProjectSelection: () => Promise.resolve(),
    getProjectDirectory: () => Promise.resolve('E:\\workspace\\legacy-pipeline'),
  })

  try {
    await renderApp({
      viewport: { width: 1280, height: 760 },
      waitForWelcome: false,
      handlers: [
        http.get('/api/v1/meta', () =>
          HttpResponse.json(
            makeMeta({
              engine: 'mock',
              capabilities: { tools: true, editFiles: true, runCommands: true, mcp: false },
            }),
          ),
        ),
        http.get('/api/v1/projects', () => HttpResponse.json(projects)),
        http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
        http.get('/api/v1/conversations/:id', ({ params }) => {
          const conversation = conversations.find((item) => item.id === params.id)
          if (!conversation) {
            return HttpResponse.json(
              { error: { code: 'conversation_not_found', message: '会话不存在' } },
              { status: 404 },
            )
          }
          return HttpResponse.json({
            conversation,
            messages: [],
            run: null,
            sequence: 0,
          })
        }),
        http.delete('/api/v1/projects/:id', async ({ params }) => {
          await removing.promise
          const id = String(params.id)
          deleteCalls.push(id)
          if (failBusyOnce) {
            failBusyOnce = false
            return HttpResponse.json(
              {
                error: {
                  code: 'project_busy',
                  message: '该项目存在进行中的任务，请先停止后再移除项目',
                },
              },
              { status: 409 },
            )
          }
          projects = projects.filter((item) => item.id !== id)
          conversations = conversations.filter((item) => item.agent?.projectId !== id)
          return new HttpResponse(null, { status: 204 })
        }),
      ],
    })

    const sidebar = page.getByRole('complementary', { name: '会话侧栏', exact: true })
    const rail = sidebar.getByRole('navigation', { name: '空间导航', exact: true })
    await rail.getByRole('button', { name: 'Legacy Pipeline', exact: true }).click()
    await sidebar.getByRole('button', { name: '项目菜单「Legacy Pipeline」', exact: true }).click()
    await page
      .getByRole('menu', { name: '项目菜单「Legacy Pipeline」', exact: true })
      .getByRole('menuitem', { name: '编辑项目', exact: true })
      .click()

    const editDialog = page.getByRole('dialog', { name: '编辑项目', exact: true })
    await expect.element(editDialog).toBeVisible()
    const nameInput = editDialog.getByRole('textbox', { name: '项目名称', exact: true })
    await nameInput.fill('Legacy Pipeline Renamed')

    // Clicking Remove opens the confirmation modal on top, autofocuses Cancel, and cancelling preserves unsaved edits.
    await editDialog.getByRole('button', { name: '移除项目', exact: true }).click()
    const confirmDialog = page.getByRole('alertdialog', {
      name: '移除项目「Legacy Pipeline」？',
      exact: true,
    })
    await expect.element(confirmDialog).toBeVisible()
    await expect.element(confirmDialog.getByText(/2 条对话记录及模型上下文/)).toBeVisible()
    await expect.element(confirmDialog.getByText(/本机目录中的文件不会被删除/)).toBeVisible()
    await expect
      .element(confirmDialog.getByRole('button', { name: '取消', exact: true }))
      .toHaveFocus()
    await confirmDialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect.element(confirmDialog).not.toBeInTheDocument()
    await expect.element(editDialog).toBeVisible()
    await expect.element(nameInput).toHaveValue('Legacy Pipeline Renamed')

    // First confirm hits 409 project_busy and surfaces inline alert without closing; retry succeeds and cleans up both dialogs, list, and scope.
    await editDialog.getByRole('button', { name: '移除项目', exact: true }).click()
    await expect.element(confirmDialog).toBeVisible()
    const remove = confirmDialog.getByRole('button', { name: '确认移除', exact: true })
    await Promise.all(
      confirmDialog
        .element()
        .getAnimations()
        .map((animation) => animation.finished),
    )
    const bounds = remove.element().getBoundingClientRect()
    try {
      await remove.click()
      const pending = confirmDialog.getByRole('button', { name: '正在移除…', exact: true })
      await expect.element(pending).toBeDisabled()
      expect(pending.element().getBoundingClientRect().width).toBe(bounds.width)
      expect(pending.element().getBoundingClientRect().left).toBe(bounds.left)
    } finally {
      removing.resolve()
    }
    await expect
      .element(confirmDialog.getByRole('alert'))
      .toHaveTextContent('该项目存在进行中的任务，请先停止后再移除项目')
    await expect.element(confirmDialog).toBeVisible()

    await confirmDialog.getByRole('button', { name: '确认移除', exact: true }).click()
    await expect.element(confirmDialog).not.toBeInTheDocument()
    await expect.element(editDialog).not.toBeInTheDocument()
    expect(deleteCalls).toEqual(['proj-remove', 'proj-remove'])
    await expect
      .element(rail.getByRole('button', { name: 'Legacy Pipeline', exact: true }))
      .not.toBeInTheDocument()
    await expect
      .element(sidebar.getByRole('button', { name: '清理任务 1', exact: true }))
      .not.toBeInTheDocument()
    await expect
      .element(sidebar.getByRole('button', { name: '保留普通对话', exact: true }))
      .toBeVisible()
    await expect
      .element(rail.getByRole('button', { name: '全部对话', exact: true }))
      .toHaveAttribute('aria-current', 'page')
    expect(localStorage.getItem('ashore.sidebar-scope')).toBeNull()
  } finally {
    restore()
  }
})

test('configures and resets project default ACP agent in ProjectDialog and notifies MCP tab', async () => {
  const projects: Project[] = [
    {
      id: 'proj-acp-default',
      name: 'ACP Workspace',
      workspaceName: 'acp-workspace',
      executionMode: 'auto_edit',
    },
  ]
  const agy = makeAcpAgent('acp-agy', {
    name: 'Antigravity (agy)',
    preset: 'agy',
    status: 'connected',
  })
  const patches: Array<Record<string, unknown>> = []
  const restore = patchPlatform({
    pickProjectDirectory: () => Promise.resolve(null),
    confirmProject: () => Promise.reject(new Error('unused')),
    discardProjectSelection: () => Promise.resolve(),
    getProjectDirectory: () => Promise.resolve('E:\\workspace\\acp-workspace'),
  })

  try {
    await renderApp({
      viewport: { width: 1280, height: 760 },
      waitForWelcome: false,
      handlers: [
        http.get('/api/v1/meta', () =>
          HttpResponse.json(
            makeMeta({
              engine: 'pi',
              capabilities: {
                tools: true,
                editFiles: true,
                runCommands: true,
                mcp: true,
                acp: true,
              },
            }),
          ),
        ),
        http.get('/api/v1/projects', () => HttpResponse.json(projects)),
        http.get('/api/v1/conversations', () => HttpResponse.json([])),
        http.get('/api/v1/mcp-servers', () =>
          HttpResponse.json(
            makeMcpServersState({ enabled: true, stdioEnabled: true, servers: [] }),
          ),
        ),
        http.get('/api/v1/acp-agents', () =>
          HttpResponse.json(makeAcpAgentsState({ enabled: true, profiles: [agy] })),
        ),
        http.patch('/api/v1/projects/:id', async ({ params, request }) => {
          const body = (await request.json()) as Record<string, unknown>
          patches.push(body)
          const idx = projects.findIndex((item) => item.id === params.id)
          projects[idx] = { ...projects[idx]!, ...body }
          return HttpResponse.json(projects[idx])
        }),
      ],
    })

    const sidebar = page.getByRole('complementary', { name: '会话侧栏', exact: true })
    await sidebar.getByRole('button', { name: 'ACP Workspace', exact: true }).click()
    await sidebar.getByRole('button', { name: '项目菜单「ACP Workspace」', exact: true }).click()
    await page
      .getByRole('menu', { name: '项目菜单「ACP Workspace」', exact: true })
      .getByRole('menuitem', { name: '编辑项目', exact: true })
      .click()

    const dialog = page.getByRole('dialog', { name: '编辑项目', exact: true })
    await dialog.getByRole('tab', { name: '代理', exact: true }).click()
    await dialog.getByRole('radio', { name: /Antigravity \(agy\)/ }).click()

    // Switching to permissions and MCP tabs surfaces non-blocking ACP scope explanations.
    await dialog.getByRole('tab', { name: '权限', exact: true }).click()
    await expect
      .element(dialog.getByText(/仅「全自动」会自动放行代理请求，其余档位均按代理请求逐次确认/))
      .toBeVisible()

    await dialog.getByRole('tab', { name: 'MCP', exact: true }).click()
    await expect
      .element(
        dialog.getByText(
          /当前项目默认使用外部 ACP 代理：兼容的 MCP 服务器（默认支持 Stdio，是否支持 HTTP 取决于代理能力）将直接透传给外部代理/,
        ),
      )
      .toBeVisible()

    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(patches).toEqual([{ defaultAgentId: 'acp:acp-agy' }])
  } finally {
    restore()
  }
})
