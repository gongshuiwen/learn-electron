import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { observeDraftSaves } from '../../../test/helpers/draft-saves.mjs'
import { desktopFixture } from './helpers/electron.mjs'

test(
  'Adding and editing projects keeps project metadata and drafts across restarts',
  { timeout: 60_000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'ashore-picker-project-'))
    t.after(async () => {
      assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
      assert.ok(basename(directory).startsWith('ashore-picker-project-'))
      await rm(directory, { recursive: true, force: true })
    })
    const project = join(directory, 'sample-project')
    await mkdir(project)
    const { launch } = await desktopFixture(t, 'project-picker', { APP_ENGINE: 'pi' })
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(8000)

    await desktop.evaluate(({ BrowserWindow, dialog }, path) => {
      const selections = [
        { canceled: true, filePaths: [] },
        { canceled: false, filePaths: [path] },
        { canceled: false, filePaths: [path] },
        { canceled: false, filePaths: [path] },
      ]
      dialog.showOpenDialog = async (parent, options) => {
        if (
          parent !== BrowserWindow.getAllWindows()[0] ||
          !options.properties?.includes('openDirectory')
        ) {
          throw new Error('Expected a directory picker attached to the application window')
        }
        return selections.shift()
      }
    }, project)

    const add = page.getByRole('button', { name: '添加项目', exact: true })
    const confirmation = page.getByRole('dialog', { name: '添加项目', exact: true })
    await add.waitFor()
    assert.equal(await page.evaluate(() => window.electronAPI.pickProjectDirectory()), null)
    async function listProjects() {
      return page.evaluate(async () => {
        const response = await fetch(`${window.electronAPI.apiBaseUrl}/api/v1/projects`)
        return response.json()
      })
    }
    assert.deepEqual(await listProjects(), [])

    await add.click()
    await confirmation.waitFor({ timeout: 12_000 })
    assert.deepEqual(await confirmation.getByRole('alert').allTextContents(), [])
    await confirmation.getByRole('textbox', { name: '项目名称' }).waitFor()
    assert.deepEqual(await listProjects(), [])
    await confirmation.getByRole('button', { name: '取消', exact: true }).click()
    assert.deepEqual(await listProjects(), [])

    await add.click()
    const projectName = confirmation.getByRole('textbox', { name: '项目名称' })
    assert.equal(await projectName.inputValue(), 'sample-project')
    await projectName.fill('项目工作台')
    await confirmation.getByRole('button', { name: '添加项目', exact: true }).click()
    await page.getByRole('heading', { name: '你想在项目里做什么？', exact: true }).waitFor()
    await observeDraftSaves(page)
    const message = '重启后继续编辑的项目草稿'
    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill(message)
    await page.waitForFunction((text) => window.savedChatDraft?.text === text, message)

    const menu = page.getByRole('button', { name: '项目菜单「项目工作台」', exact: true })
    await menu.click()
    await page.getByRole('menuitem', { name: '编辑项目', exact: true }).click()
    const editor = page.getByRole('dialog', { name: '编辑项目', exact: true })
    await editor.getByRole('textbox', { name: '项目名称' }).fill('桌面工作台')
    await editor.getByRole('textbox', { name: '短名（1–2 字符）' }).fill('DT')
    await editor.getByRole('button', { name: '砖红', exact: true }).click()
    await editor.getByRole('button', { name: '保存', exact: true }).click()
    await editor.waitFor({ state: 'hidden' })
    const badge = (window) =>
      window.getByRole('button', { name: '桌面工作台', exact: true }).locator('.project-badge')
    assert.equal(await badge(page).textContent(), 'DT')
    assert.equal(await badge(page).getAttribute('data-hue'), 'rust')
    assert.equal(
      await page.getByRole('textbox', { name: '发送消息', exact: true }).inputValue(),
      message,
    )

    await add.click()
    await confirmation.getByText('此目录已添加为「桌面工作台」。', { exact: true }).waitFor()
    await confirmation.getByRole('button', { name: '打开已有项目', exact: true }).click()
    const [saved] = await listProjects()
    assert.deepEqual(saved, {
      id: saved.id,
      name: '桌面工作台',
      workspaceName: 'sample-project',
      shortName: 'DT',
      color: 'rust',
    })
    assert.equal((await listProjects()).length, 1)

    await desktop.close()
    const reopened = await (await launch()).firstWindow()
    await badge(reopened).waitFor()
    assert.equal(await badge(reopened).textContent(), 'DT')
    assert.equal(await badge(reopened).getAttribute('data-hue'), 'rust')
    await reopened.getByRole('heading', { name: '你想在项目里做什么？', exact: true }).waitFor()
    await reopened.waitForFunction(
      (text) => window.document.querySelector('#message')?.value === text,
      message,
    )

    // Remove the project from Ashore and confirm local folder remains untouched across restarts.
    await reopened.getByRole('button', { name: '桌面工作台', exact: true }).click()
    await reopened.getByRole('button', { name: '项目菜单「桌面工作台」', exact: true }).click()
    await reopened
      .getByRole('menu', { name: '项目菜单「桌面工作台」', exact: true })
      .getByRole('menuitem', { name: '移除项目', exact: true })
      .click()
    const removeConfirm = reopened.getByRole('alertdialog', {
      name: '移除项目「桌面工作台」？',
      exact: true,
    })
    await removeConfirm.waitFor()
    await removeConfirm.getByRole('button', { name: '确认移除', exact: true }).click()
    await removeConfirm.waitFor({ state: 'hidden' })
    const remainingProjects = await reopened.evaluate(async () => {
      const response = await fetch(`${window.electronAPI.apiBaseUrl}/api/v1/projects`)
      return response.json()
    })
    assert.deepEqual(remainingProjects, [])
    assert.ok(
      (await stat(project)).isDirectory(),
      'removing a project must never delete disk files',
    )
  },
)
