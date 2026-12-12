import { useState, type ComponentProps } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { AppTopBar } from '@/app/shell/AppTopBar'
import { useWorkbenchLayout } from '@/app/shell/use-workbench-layout'
import { TooltipProvider } from '@/components'
import {
  DevToolbar,
  resetDevToolsState,
  setDevDemoEnabled,
  setDevDemoScenario,
  type DemoScenarioId,
  type DevGitInfo,
} from '@/features/dev'
import type { ThemeContrast, ThemeMode, ThemeSource } from '@/lib'

function DevTopBarHarness({
  gitInfo = {
    branch: 'feat/very-long-dev-toolbar-branch-name-for-ellipsis-check',
    commit: 'a4f92c1',
    detached: false,
    worktree: 'learn-electron',
    isWorktree: false,
  },
  desktopOverride,
  onSetWindowSize,
  onSeedBatch = vi.fn(),
}: {
  gitInfo?: DevGitInfo | null
  desktopOverride?: Partial<ComponentProps<typeof DevToolbar>['desktop']>
  onSetWindowSize?: ((width: number, height: number) => Promise<void>) | undefined
  onSeedBatch?: () => void
}) {
  const [mode, setMode] = useState<ThemeSource>('light')
  const [contrast, setContrast] = useState<ThemeContrast>('default')
  const activeMode: ThemeMode = mode === 'dark' ? 'dark' : 'light'
  const { mode: layoutMode, narrow } = useWorkbenchLayout({ open: false, close: () => {} })

  return (
    <TooltipProvider>
      <div
        className="app-shell flex h-dvh min-w-0 flex-col overflow-clip"
        data-compact={narrow ? '' : undefined}
      >
        <AppTopBar
          leading={
            <>
              <button type="button" className="h-7 w-7 shrink-0 rounded-md">
                侧栏
              </button>
              <DevToolbar
                appearance={{
                  mode,
                  activeMode,
                  contrast,
                  changeMode: setMode,
                  changeContrast: setContrast,
                }}
                desktop={{
                  available: false,
                  zoomPercent: 100,
                  busyAction: null,
                  runAction: vi.fn(async () => {}),
                  ...desktopOverride,
                }}
                engine="pi"
                selectedConversationId={null}
                layoutMode={layoutMode}
                gitInfoOverride={gitInfo}
                onToggleDemo={(enabled) => setDevDemoEnabled(enabled)}
                onSelectScenario={(scenario: DemoScenarioId) => setDevDemoScenario(scenario)}
                onResetDemo={vi.fn()}
                onTriggerStream={vi.fn()}
                onSeedBatch={onSeedBatch}
                onSetWindowSize={onSetWindowSize}
                onClearLocalCache={vi.fn()}
              />
            </>
          }
          center={<span className="truncate text-sm font-medium">测试会话标题</span>}
          trailing={
            <button type="button" className="h-7 w-7 shrink-0 rounded-md">
              审阅
            </button>
          }
        />
        <main data-slot="chat-primary" className="flex-1 p-4">
          主工作区
        </main>
      </div>
    </TooltipProvider>
  )
}

afterEach(() => {
  resetDevToolsState()
})

test('DevToolbar toggles popover, switches DEV/DEMO badge tone and preserves geometry under layout X-ray', async () => {
  const onSeedBatch = vi.fn()
  await page.viewport(1280, 720)
  await render(<DevTopBarHarness onSeedBatch={onSeedBatch} />)

  const trigger = page.getByRole('button', { name: /开发调试工具/ })
  await expect.element(trigger).toBeVisible()
  await expect.element(trigger).toHaveAttribute('data-tone', 'neutral')
  await expect.element(trigger.getByText('DEV', { exact: true })).toBeVisible()
  await expect
    .element(trigger.getByText('feat/very-long-dev-toolbar-branch-name-for-ellipsis-check'))
    .toBeVisible()

  // Click opens popover, Escape closes it, and Ctrl+Shift+D re-opens it.
  await trigger.click()
  const popover = page.getByRole('dialog', { name: '开发者调试面板' })
  await expect.element(popover).toBeVisible()

  await userEvent.keyboard('{Escape}')
  await expect.element(popover).not.toBeInTheDocument()

  await userEvent.keyboard('{Control>}{Shift>}d{/Shift}{/Control}')
  await expect.element(popover).toBeVisible()

  // Toggle demo data updates badge text and semantic tone.
  const seedButton = page.getByRole('button', { name: '生成 30 条对话' })
  await expect.element(seedButton).toBeDisabled()
  const demoSwitch = page.getByRole('switch', { name: '启用演示数据' })
  await demoSwitch.click()
  await expect.element(trigger).toHaveAttribute('data-tone', 'warning')
  await expect.element(trigger.getByText('DEMO', { exact: true })).toBeVisible()
  await expect.element(seedButton).toBeEnabled()
  await seedButton.click()
  expect(onSeedBatch).toHaveBeenCalledTimes(1)

  // Layout X-ray toggles document attribute without shifting topbar or button geometry.
  const topbarEl = document.querySelector<HTMLElement>('[data-slot="app-topbar"]')!
  const triggerEl = document.querySelector<HTMLElement>('[data-slot="dev-badge-trigger"]')!
  const beforeBar = topbarEl.getBoundingClientRect()
  const beforeTrigger = triggerEl.getBoundingClientRect()

  const xrayButton = page.getByRole('button', { name: /布局边界透视/ })
  await xrayButton.click()
  expect(document.documentElement.dataset.devXray).toBe('true')

  const afterBar = topbarEl.getBoundingClientRect()
  const afterTrigger = triggerEl.getBoundingClientRect()
  expect(afterBar.toJSON()).toEqual(beforeBar.toJSON())
  expect(afterTrigger.toJSON()).toEqual(beforeTrigger.toJSON())

  await xrayButton.click()
  expect(document.documentElement.dataset.devXray).toBeUndefined()
})

test('DevToolbar collapses branch text cleanly in narrow topbar without overflow or track overlap', async () => {
  await render(<DevTopBarHarness />)

  for (const width of [640, 390]) {
    await page.viewport(width, 720)
    const branchEl = document.querySelector<HTMLElement>('[data-slot="dev-badge-branch"]')!
    await expect.poll(() => window.getComputedStyle(branchEl).display).toBe('none')

    const bar = document.querySelector<HTMLElement>('[data-slot="app-topbar"]')!
    const leading = document.querySelector<HTMLElement>('[data-slot="app-topbar-leading"]')!
    const center = document.querySelector<HTMLElement>('[data-slot="app-topbar-center"]')!
    const trailing = document.querySelector<HTMLElement>('[data-slot="app-topbar-trailing"]')!

    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
    expect(bar.getBoundingClientRect().height).toBe(40)
    expect(leading.getBoundingClientRect().right).toBeLessThanOrEqual(
      center.getBoundingClientRect().left + 1,
    )
    expect(center.getBoundingClientRect().right).toBeLessThanOrEqual(
      trailing.getBoundingClientRect().left + 1,
    )
  }
})

test('DevToolbar shows live viewport mode in Web and invokes desktop window presets in Electron', async () => {
  await page.viewport(1200, 800)
  const webView = await render(<DevTopBarHarness />)

  await page.getByRole('button', { name: /开发调试工具/ }).click()
  const readViewportStatus = () =>
    document.querySelector<HTMLElement>('[data-slot="dev-viewport-status"]')?.textContent ?? ''
  await expect.poll(readViewportStatus).toBe('1200×800 · 宽屏')
  await expect.element(page.getByText(/浏览器标签页不支持脚本调窗/)).toBeVisible()
  await expect.element(page.getByRole('group', { name: '窗口尺寸预设' })).not.toBeInTheDocument()

  await page.viewport(960, 740)
  await expect.poll(readViewportStatus).toBe('960×740 · 标准')

  await page.viewport(640, 560)
  await expect.poll(readViewportStatus).toBe('640×560 · 紧凑')

  await webView.unmount()
  resetDevToolsState()

  const setDevWindowSize = vi.fn(async () => {})
  await page.viewport(1200, 800)
  await render(
    <DevTopBarHarness desktopOverride={{ available: true }} onSetWindowSize={setDevWindowSize} />,
  )

  await page.getByRole('button', { name: /开发调试工具/ }).click()
  const presetGroup = page.getByRole('group', { name: '窗口尺寸预设' })
  await expect.element(presetGroup).toBeVisible()
  await expect.element(page.getByText(/浏览器标签页不支持脚本调窗/)).not.toBeInTheDocument()

  const defaultPreset = presetGroup.getByRole('button', { name: /默认.*1200×800/ })
  const standardPreset = presetGroup.getByRole('button', { name: /标准.*960×740/ })
  const minPreset = presetGroup.getByRole('button', { name: /最小.*640×560/ })
  await expect.element(defaultPreset).toHaveAttribute('aria-pressed', 'true')
  await expect.element(standardPreset).toHaveAttribute('aria-pressed', 'false')

  await standardPreset.click()
  await minPreset.click()
  expect(setDevWindowSize).toHaveBeenNthCalledWith(1, 960, 740)
  expect(setDevWindowSize).toHaveBeenNthCalledWith(2, 640, 560)
})
