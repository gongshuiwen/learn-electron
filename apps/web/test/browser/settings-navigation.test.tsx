import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  APPEARANCE_STORAGE_KEY,
  applyThemeToDocument,
  clearDocumentTheme,
  deriveThemeTokens,
  THEME_PRESETS,
  type ThemePresetId,
} from '@/lib'
import { openSettingsApp, renderApp, scrollHalfway } from './harness'

test('settings opens as a floating dialog over chat and preserves drafts across history navigation', async () => {
  await renderApp()
  const input = page.getByRole('textbox', { name: '发送消息', exact: true })
  await input.fill('保留在聊天中的草稿')
  const timeOrigin = performance.timeOrigin

  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await expect.element(settingsDialog).toBeVisible()
  await expect
    .element(settingsDialog.getByRole('heading', { name: '模型', exact: true, level: 1 }))
    .toBeVisible()
  expect(window.location.hash).toBe('#/settings')
  // Chat composer stays mounted behind the modal dialog.
  expect(document.querySelector<HTMLTextAreaElement>('#message')?.value).toBe('保留在聊天中的草稿')

  window.history.back()
  await expect.element(settingsDialog).not.toBeInTheDocument()
  await expect.element(input).toHaveValue('保留在聊天中的草稿')
  expect(performance.timeOrigin).toBe(timeOrigin)

  window.history.forward()
  await expect
    .element(settingsDialog.getByRole('heading', { name: '模型', exact: true, level: 1 }))
    .toBeVisible()

  await settingsDialog.getByRole('button', { name: '关闭设置', exact: true }).click()
  await expect.element(settingsDialog).not.toBeInTheDocument()
  await expect.element(input).toHaveValue('保留在聊天中的草稿')

  // Legacy route aliases still resolve into the new section structure.
  window.location.hash = '#/settings/appearance'
  await expect
    .element(settingsDialog.getByRole('heading', { name: '通用', exact: true, level: 1 }))
    .toBeVisible()
  window.location.hash = '#/settings/accounts'
  await expect
    .element(settingsDialog.getByRole('heading', { name: '模型', exact: true, level: 1 }))
    .toBeVisible()

  await userEvent.keyboard('{Escape}')
  await expect.element(settingsDialog).not.toBeInTheDocument()
  await page.getByRole('button', { name: '新建对话', exact: true }).click()
  await expect.element(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
  expect(window.location.hash).toBe('#/')
})

test('settings search reveals controls, sources, models and advanced fields across wide and narrow viewports', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await expect
    .element(settingsDialog.getByRole('button', { name: '查看 Gateway A', exact: true }))
    .toBeVisible()
  const settingsNav = settingsDialog.getByRole('navigation', { name: '设置分类', exact: true })
  const activeNavLink = settingsNav.getByRole('link', { name: '模型', exact: true })
  const inactiveNavLink = settingsNav.getByRole('link', { name: '通用', exact: true })
  await expect.element(activeNavLink).toHaveAttribute('aria-current', 'page')
  expect(window.getComputedStyle(activeNavLink.element(), '::before').content).toBe('none')
  const activeNavStyle = window.getComputedStyle(activeNavLink.element())
  expect(activeNavStyle.backgroundColor).not.toBe(
    window.getComputedStyle(inactiveNavLink.element()).backgroundColor,
  )
  expect(activeNavStyle.boxShadow).toBe('none')

  const trigger = settingsDialog.getByRole('button', { name: '搜索设置', exact: true })
  const palette = page.getByRole('dialog', { name: '设置搜索', exact: true })
  const search = palette.getByRole('combobox', { name: '搜索设置项', exact: true })
  await trigger.click()
  await expect.element(search).toHaveFocus()
  const paletteEl = palette.element() as HTMLElement
  const paletteBox = paletteEl.getBoundingClientRect()
  expect(paletteEl.offsetWidth).toBe(640)
  expect(paletteEl.offsetHeight).toBeGreaterThanOrEqual(360)
  expect(Math.abs(paletteBox.x + paletteBox.width / 2 - 640)).toBeLessThanOrEqual(2)

  const first = search.element().getAttribute('aria-activedescendant')
  const firstOption = first ? document.getElementById(first) : null
  expect(firstOption).not.toBeNull()
  expect(window.getComputedStyle(firstOption!, '::before').content).toBe('none')
  expect(window.getComputedStyle(firstOption!).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
  await userEvent.keyboard('{ArrowDown}')
  expect(search.element().getAttribute('aria-activedescendant')).not.toBe(first)
  expect(page.getByRole('option', { name: /主题预设|对话字号|消息密度/ }).elements()).toHaveLength(
    0,
  )

  await search.fill('深色')
  expect(paletteEl.offsetHeight).toBeGreaterThanOrEqual(360)
  await userEvent.keyboard('{Enter}')
  await expect.element(palette).not.toBeInTheDocument()
  const modeGroup = page.getByRole('group', { name: '显示模式', exact: true })
  await expect.element(modeGroup).toHaveFocus()
  expect(window.location.hash).toBe('#/settings/general')

  // Switching segmented-control active weight keeps every segment's width and x-position stable.
  await document.fonts.ready
  const segmentButtons = [
    modeGroup.getByRole('button', { name: '跟随系统', exact: true }),
    modeGroup.getByRole('button', { name: '浅色', exact: true }),
    modeGroup.getByRole('button', { name: '深色', exact: true }),
  ] as const
  const readSegmentRects = () =>
    segmentButtons.map((btn) => {
      const { left, width } = btn.element().getBoundingClientRect()
      return { left, width }
    })
  const beforeSegments = readSegmentRects()
  await segmentButtons[2].click()
  await expect.element(segmentButtons[2]).toHaveAttribute('aria-pressed', 'true')
  expect(readSegmentRects()).toEqual(beforeSegments)
  await segmentButtons[0].click()
  await expect.element(segmentButtons[0]).toHaveAttribute('aria-pressed', 'true')
  expect(readSegmentRects()).toEqual(beforeSegments)

  // Web mode exposes cross-platform About in its own section without desktop-only controls.
  await settingsDialog
    .getByRole('navigation', { name: '设置分类', exact: true })
    .getByRole('link', { name: '关于', exact: true })
    .click()
  expect(window.location.hash).toBe('#/settings/about')
  await expect.element(settingsDialog.getByText(/^版本 v\d+\.\d+\.\d+/)).toBeVisible()
  const homepageLink = settingsDialog.getByRole('link', { name: '项目主页', exact: true })
  await expect.element(homepageLink).toHaveAttribute('target', '_blank')
  await expect.element(homepageLink).toHaveAttribute('rel', 'noopener noreferrer')
  await expect
    .element(settingsDialog.getByRole('link', { name: '问题反馈', exact: true }))
    .toBeVisible()
  await expect
    .element(settingsDialog.getByRole('button', { name: '检查更新', exact: true }))
    .not.toBeInTheDocument()
  await expect
    .element(settingsDialog.getByRole('button', { name: '配置目录', exact: true }))
    .not.toBeInTheDocument()

  // SettingsSearch indexes cross-platform About items and hides desktop-only entries on Web.
  await trigger.click()
  await search.fill('反馈')
  await expect.element(palette.getByRole('option', { name: /问题反馈/ })).toBeVisible()
  await search.fill('全局唤起')
  await expect.element(palette.getByText('没有匹配的设置项', { exact: true })).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(palette).not.toBeInTheDocument()

  // Ctrl+K opens SettingsSearch above SettingsDialog and jumps into live model rows.
  await userEvent.keyboard('{Control>}k{/Control}')
  await expect.element(search).toHaveFocus()
  await search.fill('Alpha 2')
  await expect
    .element(palette.getByRole('option', { name: 'Alpha 2 Gateway A', exact: true }))
    .toBeVisible()
  await userEvent.keyboard('{Enter}')
  await expect.element(palette).not.toBeInTheDocument()
  await expect
    .element(settingsDialog.getByRole('heading', { name: 'Gateway A', exact: true }))
    .toBeVisible()
  await expect
    .element(settingsDialog.getByRole('searchbox', { name: '搜索可用模型', exact: true }))
    .toHaveValue('alpha-2')
  expect(window.location.hash).toBe('#/settings')

  // Escape closes SettingsSearch without dismissing SettingsDialog.
  await userEvent.keyboard('{Control>}k{/Control}')
  await expect.element(search).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  await expect.element(palette).not.toBeInTheDocument()
  await expect.element(settingsDialog).toBeVisible()

  const nav = settingsDialog.getByRole('navigation', { name: '设置分类', exact: true })
  await nav.getByRole('link', { name: '快捷键', exact: true }).click()
  const rightEdges = []
  for (const label of ['Ctrl+Shift+O', 'Ctrl+K', 'Ctrl+B', 'Ctrl+,']) {
    const group = settingsDialog.getByRole('group', { name: label, exact: true })
    await expect.element(group).toBeVisible()
    const keys = group.element().querySelectorAll('kbd')
    expect(getComputedStyle(group.element()).columnGap).toBe('4px')
    const main = keys[keys.length - 1]!.getBoundingClientRect()
    expect(main.height).toBe(20)
    expect(main.width).toBe(22)
    rightEdges.push(main.right)
  }
  expect(Math.max(...rightEdges) - Math.min(...rightEdges)).toBeLessThan(0.5)

  // Stacked rows retain their left alignment on phones.
  await page.viewport(390, 560)
  await expect.element(nav.getByRole('link', { name: '快捷键', exact: true })).toBeVisible()
  const leftEdges = Array.from(
    settingsDialog.element().querySelectorAll('[data-slot="kbd-group"]'),
    (group) => group.getBoundingClientRect().left,
  )
  expect(leftEdges.length).toBeGreaterThan(1)
  expect(Math.max(...leftEdges) - Math.min(...leftEdges)).toBeLessThan(0.5)
  await trigger.click()
  await search.fill('自定义 请求头')
  await expect.element(palette.getByRole('option', { name: /自定义请求头/ })).toBeVisible()
  await userEvent.keyboard('{Enter}')
  await expect
    .element(settingsDialog.getByRole('textbox', { name: '自定义请求头', exact: true }))
    .toHaveFocus()
  expect(window.location.hash).toBe('#/settings')

  await trigger.click()
  await search.fill('API 地址')
  await userEvent.keyboard('{Enter}')
  await expect
    .element(settingsDialog.getByRole('textbox', { name: 'API 地址', exact: true }))
    .toHaveFocus()

  await trigger.click()
  await search.fill('接口协议')
  await userEvent.keyboard('{Enter}')
  await expect
    .element(settingsDialog.getByRole('combobox', { name: '接口协议', exact: true }))
    .toBeVisible()
})

test('restores source browsing, per-source model search, and scroll positions across navigation', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  const listEl = () => document.querySelector<HTMLElement>('.models-list-body')!
  const rowsEl = () => document.querySelector<HTMLElement>('#setting-model-catalog')!
  const modelSearch = settingsDialog.getByRole('searchbox', { name: '搜索可用模型', exact: true })
  const backToList = settingsDialog.getByRole('button', { name: '返回模型来源', exact: true })

  const nav = settingsDialog.getByRole('navigation', { name: '设置分类', exact: true })
  await expect
    .element(settingsDialog.getByRole('button', { name: '查看 Gateway A', exact: true }))
    .toBeVisible()
  const listTop = await scrollHalfway(listEl())
  await nav.getByRole('link', { name: '通用', exact: true }).click()
  await expect.element(page.getByRole('group', { name: '显示模式', exact: true })).toBeVisible()
  await nav.getByRole('link', { name: '模型', exact: true }).click()
  await expect.poll(() => listEl().scrollTop).toBe(listTop)

  await settingsDialog.getByRole('button', { name: '查看 Gateway A', exact: true }).click()
  await modelSearch.fill('Alpha')
  const modelTop = await scrollHalfway(rowsEl())

  await page.viewport(1280, 3000)
  expect(settingsDialog.element().getBoundingClientRect().height).toBeLessThanOrEqual(588)
  await expect.poll(() => rowsEl().scrollTop).toBe(modelTop)
  await page.viewport(1280, 720)
  await expect.poll(() => rowsEl().scrollTop).toBe(modelTop)

  await backToList.click()
  await settingsDialog.getByRole('button', { name: '查看 Gateway B', exact: true }).click()
  await modelSearch.fill('Beta 2')
  await backToList.click()
  await settingsDialog.getByRole('button', { name: '查看 Gateway A', exact: true }).click()
  await expect.element(modelSearch).toHaveValue('Alpha')
  await expect.poll(() => rowsEl().scrollTop).toBe(modelTop)

  await settingsDialog.getByRole('button', { name: '配置', exact: true }).click()
  await settingsDialog.getByText('高级设置', { exact: true }).click()
  await expect
    .element(settingsDialog.getByRole('textbox', { name: '自定义请求头', exact: true }))
    .toBeVisible()

  // Closing and reopening the dialog restores the current edit sub-view and expanded advanced section.
  await settingsDialog.getByRole('button', { name: '关闭设置', exact: true }).click()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await expect
    .element(settingsDialog.getByRole('textbox', { name: '实例名称', exact: true }))
    .toHaveValue('Gateway A')
  await expect
    .element(settingsDialog.getByRole('button', { name: '高级设置', exact: true }))
    .toHaveAttribute('aria-expanded', 'true')

  // Stepping back via breadcrumb returns to Gateway A models; switching sections preserves scroll.
  await settingsDialog.getByRole('button', { name: '返回 Gateway A', exact: true }).click()
  await expect.element(modelSearch).toHaveValue('Alpha')
  await expect.poll(() => rowsEl().scrollTop).toBe(modelTop)

  await nav.getByRole('link', { name: '通用', exact: true }).click()
  await expect.element(page.getByRole('group', { name: '显示模式', exact: true })).toBeVisible()
  await nav.getByRole('link', { name: '模型', exact: true }).click()
  await expect.element(modelSearch).toHaveValue('Alpha')
  await expect.poll(() => rowsEl().scrollTop).toBe(modelTop)

  // Clicking the active 模型 nav item resets back to the root source list.
  await nav.getByRole('link', { name: '模型', exact: true }).click()
  await expect
    .element(settingsDialog.getByRole('heading', { name: '模型', exact: true, level: 1 }))
    .toBeVisible()
})

test('appearance controls update presets, contrast, and custom seeds live, persist, and reset', async () => {
  await renderApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await settingsDialog
    .getByRole('navigation', { name: '设置分类', exact: true })
    .getByRole('link', { name: '通用', exact: true })
    .click()

  const contrastGroup = settingsDialog.getByRole('group', { name: '对比度', exact: true })
  const lightPresetSelect = settingsDialog.getByRole('combobox', {
    name: '浅色主题预设',
    exact: true,
  })
  const lightAccentInput = settingsDialog.getByRole('textbox', {
    name: '浅色主题强调色',
    exact: true,
  })
  const resetBtn = settingsDialog.getByRole('button', { name: '恢复默认外观', exact: true })
  const aaBadge = settingsDialog.getByRole('status')

  const navFooter = settingsDialog.element().querySelector('[data-slot="settings-nav-footer"]')!
  const paneFooter = settingsDialog.element().querySelector('[data-slot="pane-footer"]')!
  expect(
    Math.abs(navFooter.getBoundingClientRect().top - paneFooter.getBoundingClientRect().top),
  ).toBeLessThan(1)

  await expect.element(lightPresetSelect).toHaveTextContent('默认极简')
  await expect.element(resetBtn).toBeDisabled()
  await expect.element(aaBadge).toHaveAttribute('data-status', 'pass')
  expect(document.documentElement.dataset.contrast).toBeUndefined()

  await lightPresetSelect.click()
  await page.getByRole('option', { name: '矿石海松青', exact: true }).click()
  await expect.element(lightPresetSelect).toHaveTextContent('矿石海松青')
  await expect.element(resetBtn).toBeEnabled()
  expect(document.documentElement.style.getPropertyValue('--seed-accent')).toBe('#136264')
  const savedAppearance = window.localStorage.getItem(APPEARANCE_STORAGE_KEY)
  expect(savedAppearance).toContain('#136264')
  expect(savedAppearance).toContain('"boot"')

  await contrastGroup.getByRole('button', { name: '增强', exact: true }).click()
  expect(document.documentElement.dataset.contrast).toBe('strong')
  await expect.element(aaBadge).toHaveAttribute('data-status', 'pass')

  await lightAccentInput.fill('#7c3aed')
  await expect.element(lightPresetSelect).toHaveTextContent('自定义')
  expect(document.documentElement.style.getPropertyValue('--seed-accent')).toBe('#7c3aed')
  await expect.element(aaBadge).toHaveAttribute('data-status', 'pass')

  // Invalid hex marks aria-invalid and Escape cancels draft without closing SettingsDialog.
  await lightAccentInput.fill('#zzzzzz')
  await expect.element(lightAccentInput).toHaveAttribute('aria-invalid', 'true')
  await userEvent.keyboard('{Escape}')
  await expect.element(settingsDialog).toBeVisible()
  await expect.element(lightAccentInput).toHaveValue('#7C3AED')
  await expect.element(lightAccentInput).not.toHaveAttribute('aria-invalid', 'true')

  await resetBtn.click()
  await expect.element(lightPresetSelect).toHaveTextContent('默认极简')
  await expect.element(resetBtn).toBeDisabled()
  expect(document.documentElement.dataset.contrast).toBeUndefined()
  expect(document.documentElement.style.getPropertyValue('--seed-accent')).toBe('#171717')
  expect(window.localStorage.getItem(APPEARANCE_STORAGE_KEY)).toBeNull()

  // SettingsSearch jumping to 深色主题 switches the single-card theme tab and focuses it.
  await settingsDialog.getByRole('button', { name: '搜索设置', exact: true }).click()
  const searchPalette = page.getByRole('dialog', { name: '设置搜索', exact: true })
  await searchPalette.getByRole('combobox', { name: '搜索设置项', exact: true }).fill('深色主题')
  await userEvent.keyboard('{Enter}')
  await expect.element(searchPalette).not.toBeInTheDocument()
  await expect
    .element(settingsDialog.getByRole('combobox', { name: '深色主题预设', exact: true }))
    .toBeVisible()
  await expect.poll(() => document.activeElement?.id).toBe('setting-dark-theme')
})

test('theme tokens meet WCAG 2.1 AA contrast across all 6 presets in light/dark and default/strong contrasts', () => {
  const probe = document.createElement('div')
  document.body.append(probe)
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!

  const resolve = (token: string) => {
    probe.style.color = `var(${token})`
    return window.getComputedStyle(probe).color
  }
  const sample = (layers: readonly string[]) => {
    ctx.clearRect(0, 0, 1, 1)
    for (const token of layers) {
      ctx.fillStyle = resolve(token)
      ctx.fillRect(0, 0, 1, 1)
    }
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    const lin = [r!, g!, b!].map((v) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!
  }

  const pairs: ReadonlyArray<readonly [string, string, string?]> = [
    ['--foreground', '--background'],
    ['--foreground', '--card'],
    ['--foreground', '--selected', '--sidebar'],
    ['--foreground', '--selected', '--card'],
    ['--md-body', '--background'],
    ['--md-body', '--info-soft', '--card'],
    ['--muted-foreground', '--background'],
    ['--muted-foreground', '--card'],
    ['--muted-foreground', '--sidebar'],
    ['--muted-foreground', '--accent'],
    ['--muted-foreground', '--accent', '--card'],
    ['--muted-foreground', '--selected', '--sidebar'],
    ['--muted-foreground', '--selected', '--card'],
    ['--primary-text', '--background'],
    ['--primary-text', '--card'],
    ['--primary-text', '--primary-soft', '--card'],
    ['--primary-text', '--selected', '--card'],
    ['--primary-foreground', '--primary'],
    ['--primary-foreground', '--primary-hover'],
    ['--warning-foreground', '--warning-text'],
    ['--info', '--info-soft', '--card'],
    ['--success', '--success-soft', '--card'],
    ['--important', '--card'],
    ['--warning-foreground', '--warning'],
    ['--warning-text', '--card'],
    ['--warning-text', '--sidebar'],
    ['--warning-text', '--warning-soft', '--card'],
    ['--destructive-foreground', '--destructive'],
    ['--destructive-text', '--destructive-soft', '--card'],
    ['--badge-pine-fg', '--badge-pine-bg', '--sidebar'],
    ['--badge-slate-fg', '--badge-slate-bg', '--sidebar'],
    ['--badge-ochre-fg', '--badge-ochre-bg', '--sidebar'],
    ['--badge-plum-fg', '--badge-plum-bg', '--sidebar'],
    ['--badge-rust-fg', '--badge-rust-bg', '--sidebar'],
    ['--badge-moss-fg', '--badge-moss-bg', '--sidebar'],
    ['--syn-comment', '--muted'],
    ['--syn-keyword', '--muted'],
    ['--syn-string', '--muted'],
    ['--syn-number', '--muted'],
    ['--syn-type', '--muted'],
    ['--syn-function', '--muted'],
    ['--syn-property', '--muted'],
  ]

  try {
    for (const presetId of Object.keys(THEME_PRESETS) as ThemePresetId[]) {
      const preset = THEME_PRESETS[presetId]
      for (const contrast of ['default', 'strong'] as const) {
        for (const mode of ['light', 'dark'] as const) {
          const derived = deriveThemeTokens(preset[mode], mode, contrast)
          applyThemeToDocument(
            mode === 'dark',
            { mode, contrast, light: preset.light, dark: preset.dark },
            derived,
          )
          for (const [fg, bg, under] of pairs) {
            const bgLayers = under ? [under, bg] : ['--background', bg]
            const l1 = sample([...bgLayers, fg])
            const l2 = sample(bgLayers)
            const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
            expect(ratio, `${presetId}/${mode}/${contrast}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(
              bg === '--warning-text' ? 3 : 4.5,
            )
          }
        }
      }
    }
  } finally {
    probe.remove()
    clearDocumentTheme()
  }
})
