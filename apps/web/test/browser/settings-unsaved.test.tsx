import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { openSettingsApp } from './harness'

test('guards unsaved connection edits across search, navigation, Escape, history, and beforeunload while default model saves immediately', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  const confirm = page.getByRole('alertdialog', { name: '放弃未保存的更改？', exact: true })
  const keep = confirm.getByRole('button', { name: '取消', exact: true })
  const discard = confirm.getByRole('button', { name: '放弃更改', exact: true })
  const nav = settingsDialog.getByRole('navigation', { name: '设置分类', exact: true })

  // Setting default model saves immediately without leaving unsaved changes behind.
  await settingsDialog.getByRole('button', { name: '查看 Gateway B', exact: true }).click()
  await settingsDialog.getByRole('button', { name: '将 Beta 2 设为默认', exact: true }).click()
  await expect.element(page.getByText('已设为新对话的默认模型', { exact: true })).toBeVisible()
  await settingsDialog.getByRole('button', { name: '关闭设置', exact: true }).click()
  await expect.element(confirm).not.toBeInTheDocument()
  await expect.element(settingsDialog).not.toBeInTheDocument()
  await expect
    .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
    .toBeVisible()

  await page.getByRole('link', { name: '设置', exact: true }).click()
  await settingsDialog.getByRole('button', { name: '返回模型来源', exact: true }).click()
  await settingsDialog.getByRole('button', { name: '查看 Gateway A', exact: true }).click()
  const configTab = settingsDialog.getByRole('tab', { name: '连接配置', exact: true })
  const catalogTab = settingsDialog.getByRole('tab', { name: /^模型目录/ })
  await configTab.click()
  const name = settingsDialog.getByRole('textbox', { name: '实例名称', exact: true })
  const backToList = settingsDialog.getByRole('button', { name: '返回模型来源', exact: true })
  const canUnload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

  await name.fill('待保存 Gateway')
  expect(canUnload()).toBe(false)

  // Jumping to an advanced field inside the same open form keeps edits without prompting.
  await settingsDialog.getByRole('button', { name: '搜索设置', exact: true }).click()
  const settingSearch = page.getByRole('combobox', { name: '搜索设置项', exact: true })
  await settingSearch.fill('自定义请求头')
  await userEvent.keyboard('{Enter}')
  await expect.element(confirm).not.toBeInTheDocument()
  await expect
    .element(settingsDialog.getByRole('textbox', { name: '自定义请求头', exact: true }))
    .toHaveFocus()
  await expect.element(name).toHaveValue('待保存 Gateway')

  // Jumping to another section or source via search prompts once and stays when cancelled.
  await settingsDialog.getByRole('button', { name: '搜索设置', exact: true }).click()
  await settingSearch.fill('显示模式')
  await userEvent.keyboard('{Enter}')
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(name).toHaveValue('待保存 Gateway')

  await settingsDialog.getByRole('button', { name: '搜索设置', exact: true }).click()
  await settingSearch.fill('Gateway B')
  await userEvent.keyboard('{Enter}')
  await keep.click()
  await expect.element(name).toHaveValue('待保存 Gateway')

  // Switching detail tab, active nav click, Escape, back button, close button, and history.back all prompt while dirty.
  await catalogTab.click()
  await keep.click()
  await expect.element(name).toHaveValue('待保存 Gateway')

  await nav.getByRole('link', { name: '模型', exact: true }).click()
  await keep.click()
  await expect.element(name).toHaveValue('待保存 Gateway')

  await userEvent.keyboard('{Escape}')
  await keep.click()
  await expect.element(name).toHaveValue('待保存 Gateway')

  await backToList.click()
  await keep.click()
  await expect.element(name).toHaveValue('待保存 Gateway')

  await settingsDialog.getByRole('button', { name: '关闭设置', exact: true }).click()
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(name).toHaveValue('待保存 Gateway')

  window.history.back()
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(name).toHaveValue('待保存 Gateway')

  window.history.back()
  await discard.click()
  await expect.element(settingsDialog).not.toBeInTheDocument()
  await expect
    .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
    .toBeVisible()
})

test('reverts unsaved connection edits via 还原 and discards cleanly on section switch', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  const confirm = page.getByRole('alertdialog', { name: '放弃未保存的更改？', exact: true })
  const discard = confirm.getByRole('button', { name: '放弃更改', exact: true })
  const nav = settingsDialog.getByRole('navigation', { name: '设置分类', exact: true })
  const canUnload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

  await settingsDialog.getByRole('button', { name: '查看 Gateway A', exact: true }).click()
  const configTab = settingsDialog.getByRole('tab', { name: '连接配置', exact: true })
  const catalogTab = settingsDialog.getByRole('tab', { name: /^模型目录/ })
  await configTab.click()

  const name = settingsDialog.getByRole('textbox', { name: '实例名称', exact: true })
  await expect.element(name).toHaveValue('Gateway A')
  await name.fill('临时名称')
  expect(canUnload()).toBe(false)
  await settingsDialog.getByRole('button', { name: '还原', exact: true }).click()
  await expect.element(name).toHaveValue('Gateway A')
  expect(canUnload()).toBe(true)
  await catalogTab.click()
  await expect.element(confirm).not.toBeInTheDocument()
  await expect.element(settingsDialog.getByText('Alpha 2', { exact: true })).toBeVisible()

  // Confirming discard on section switch navigates cleanly.
  await configTab.click()
  await name.fill('改名后切分类')
  await nav.getByRole('link', { name: '通用', exact: true }).click()
  await discard.click()
  await expect.element(page.getByRole('group', { name: '显示模式', exact: true })).toBeVisible()
  expect(window.location.hash).toBe('#/settings/general')
})
