import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { openSettingsApp } from './harness'

test('confirms unsaved model selection before search jump or switching provider', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: '放弃未保存的更改？', exact: true })
  const keep = confirm.getByRole('button', { name: '取消', exact: true })
  const discard = confirm.getByRole('button', { name: '放弃更改', exact: true })
  const providerB = page.getByRole('button', { name: '选择 Gateway B', exact: true })
  const alpha = page.getByRole('radio', { name: 'Alpha 2', exact: true })

  await alpha.click()
  await page.getByRole('button', { name: '搜索设置', exact: true }).click()
  const settingSearch = page.getByRole('combobox', { name: '搜索设置项', exact: true })
  await settingSearch.fill('显示模式')
  await userEvent.keyboard('{Enter}')
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(alpha).toBeChecked()

  await providerB.click()
  await keep.click()
  await expect.element(alpha).toBeChecked()
  await providerB.click()
  await discard.click()
  await expect.element(page.getByRole('radio', { name: 'Beta 2', exact: true })).toBeVisible()
})

test('confirms unsaved connection form edits before switching tabs or navigating history', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: '放弃未保存的更改？', exact: true })
  const keep = confirm.getByRole('button', { name: '取消', exact: true })
  const discard = confirm.getByRole('button', { name: '放弃更改', exact: true })
  await page.getByRole('button', { name: '选择 Gateway B', exact: true }).click()

  const connectionTab = page.getByRole('tab', { name: '连接配置', exact: true })
  const modelsTab = page.getByRole('tab', { name: '可用模型', exact: true })
  const name = page.getByRole('textbox', { name: '实例名称', exact: true })
  const canUnload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

  await connectionTab.click()
  await name.fill('待保存名称')
  expect(canUnload()).toBe(false)
  await modelsTab.click()
  await keep.click()
  await expect.element(name).toHaveValue('待保存名称')

  window.history.back()
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(name).toHaveValue('待保存名称')

  window.history.back()
  await discard.click()
  await expect
    .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
    .toBeVisible()

  window.history.forward()
  await connectionTab.click()
  await expect.element(name).toHaveValue('Gateway B')
  await name.fill('临时名称')
  await name.fill('Gateway B')
  expect(canUnload()).toBe(true)
  await modelsTab.click()
  await expect.element(page.getByRole('radio', { name: 'Beta 2', exact: true })).toBeVisible()
})

test('confirms unsaved model selection across section navigation and clears after saving default', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: '放弃未保存的更改？', exact: true })
  const keep = confirm.getByRole('button', { name: '取消', exact: true })
  const discard = confirm.getByRole('button', { name: '放弃更改', exact: true })
  await page.getByRole('button', { name: '选择 Gateway B', exact: true }).click()

  const beta = page.getByRole('radio', { name: 'Beta 2', exact: true })
  const accounts = page.getByRole('link', { name: '账户', exact: true })
  await accounts.click()
  window.history.back()
  await expect.element(beta).toBeVisible()
  await beta.click()
  window.history.forward()
  await keep.click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(beta).toBeChecked()

  await accounts.click()
  await keep.click()
  await expect.element(beta).toBeChecked()
  await accounts.click()
  await discard.click()
  await expect.element(page.getByRole('heading', { name: '账户', exact: true })).toBeVisible()

  window.history.back()
  await expect.element(beta).toBeVisible()
  await expect.element(beta).not.toBeChecked()
  await beta.click()
  await page.getByRole('button', { name: '设为默认', exact: true }).click()
  await expect.element(page.getByText('已设为新对话的默认模型', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '返回对话', exact: true }).click()
  await expect
    .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
    .toBeVisible()
  await expect.element(confirm).not.toBeInTheDocument()
})

test('confirms unsaved settings before leaving via the persistent workspace rail', async () => {
  await openSettingsApp()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: '放弃未保存的更改？', exact: true })
  const alpha = page.getByRole('radio', { name: 'Alpha 2', exact: true })

  await alpha.click()
  await page.getByRole('button', { name: '全部对话', exact: true }).click()
  await confirm.getByRole('button', { name: '取消', exact: true }).click()
  expect(window.location.hash).toBe('#/settings')
  await expect.element(alpha).toBeChecked()

  await page.getByRole('button', { name: '全部对话', exact: true }).click()
  await confirm.getByRole('button', { name: '放弃更改', exact: true }).click()
  await expect
    .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
    .toBeVisible()
  expect(window.location.hash).toBe('#/')
})
