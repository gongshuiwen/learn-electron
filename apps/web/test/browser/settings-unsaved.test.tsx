import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { openSettingsApp } from './harness'

test('confirms unsaved connection form edits across search jumps, section switches, and Escape', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  const confirm = page.getByRole('alertdialog', { name: '放弃未保存的更改？', exact: true })
  const keep = confirm.getByRole('button', { name: '取消', exact: true })
  const discard = confirm.getByRole('button', { name: '放弃更改', exact: true })
  const nav = settingsDialog.getByRole('navigation', { name: '设置分类', exact: true })

  await settingsDialog.getByRole('button', { name: '查看 Gateway A', exact: true }).click()
  await settingsDialog.getByRole('button', { name: '配置', exact: true }).click()
  const name = settingsDialog.getByRole('textbox', { name: '实例名称', exact: true })
  await name.fill('待保存 Gateway')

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

  // Jumping to another section via search prompts once and stays when cancelled.
  await settingsDialog.getByRole('button', { name: '搜索设置', exact: true }).click()
  await settingSearch.fill('显示模式')
  await userEvent.keyboard('{Enter}')
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(name).toHaveValue('待保存 Gateway')

  // Jumping to another source via search prompts once and discards on confirm.
  await settingsDialog.getByRole('button', { name: '搜索设置', exact: true }).click()
  await settingSearch.fill('Gateway B')
  await userEvent.keyboard('{Enter}')
  await keep.click()
  await expect.element(name).toHaveValue('待保存 Gateway')

  // Clicking the active 模型 nav item or pressing Escape while dirty prompts before leaving edit.
  await nav.getByRole('link', { name: '模型', exact: true }).click()
  await keep.click()
  await expect.element(name).toHaveValue('待保存 Gateway')

  await userEvent.keyboard('{Escape}')
  await keep.click()
  await expect.element(name).toHaveValue('待保存 Gateway')

  await nav.getByRole('link', { name: '通用', exact: true }).click()
  await discard.click()
  await expect.element(page.getByRole('group', { name: '显示模式', exact: true })).toBeVisible()
  expect(window.location.hash).toBe('#/settings/general')
})

test('confirms unsaved connection form edits on breadcrumb back, close button, history navigation, and beforeunload', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  const confirm = page.getByRole('alertdialog', { name: '放弃未保存的更改？', exact: true })
  const keep = confirm.getByRole('button', { name: '取消', exact: true })
  const discard = confirm.getByRole('button', { name: '放弃更改', exact: true })
  await settingsDialog.getByRole('button', { name: '查看 Gateway B', exact: true }).click()
  await settingsDialog.getByRole('button', { name: '配置', exact: true }).click()

  const name = settingsDialog.getByRole('textbox', { name: '实例名称', exact: true })
  const backToDetail = settingsDialog.getByRole('button', { name: '返回 Gateway B', exact: true })
  const canUnload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

  await name.fill('待保存名称')
  expect(canUnload()).toBe(false)

  await backToDetail.click()
  await keep.click()
  await expect.element(name).toHaveValue('待保存名称')

  await settingsDialog.getByRole('button', { name: '关闭设置', exact: true }).click()
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(name).toHaveValue('待保存名称')

  window.history.back()
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(name).toHaveValue('待保存名称')

  window.history.back()
  await discard.click()
  await expect.element(settingsDialog).not.toBeInTheDocument()
  await expect
    .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
    .toBeVisible()

  window.history.forward()
  await expect.element(name).toHaveValue('Gateway B')
  await name.fill('临时名称')
  await name.fill('Gateway B')
  expect(canUnload()).toBe(true)
  await backToDetail.click()
  await expect.element(confirm).not.toBeInTheDocument()
  await expect.element(settingsDialog.getByText('Beta 2', { exact: true })).toBeVisible()
})

test('setting default model saves immediately without leaving unsaved changes behind', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  const confirm = page.getByRole('alertdialog', { name: '放弃未保存的更改？', exact: true })

  await settingsDialog.getByRole('button', { name: '查看 Gateway B', exact: true }).click()
  await settingsDialog.getByRole('button', { name: '将 Beta 2 设为默认', exact: true }).click()
  await expect.element(page.getByText('已设为新对话的默认模型', { exact: true })).toBeVisible()

  await settingsDialog.getByRole('button', { name: '关闭设置', exact: true }).click()
  await expect.element(confirm).not.toBeInTheDocument()
  await expect.element(settingsDialog).not.toBeInTheDocument()
  await expect
    .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
    .toBeVisible()
})
