import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { observeDraftSaves } from '../../../scripts/test/helpers/draft-saves.mjs'
import { desktopFixture } from './helpers/electron.mjs'

test(
  'The native project picker can cancel or open a project draft that survives an app restart',
  { timeout: 60_000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'learn-electron-picker-project-'))
    t.after(async () => {
      assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
      assert.ok(basename(directory).startsWith('learn-electron-picker-project-'))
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

    const group = (window) => window.getByRole('group', { name: 'sample-project', exact: true })
    const createProject = page.getByRole('button', { name: '新建项目', exact: true })
    await createProject.waitFor()
    const canceled = await page.evaluate(async () => {
      const id = await window.electronAPI.createProject()
      const response = await fetch(`${window.electronAPI.apiBaseUrl}/api/v1/projects`)
      return { id, projects: await response.json() }
    })
    assert.deepEqual(canceled, { id: null, projects: [] })

    await createProject.click()
    const newSession = (window) =>
      group(window).getByRole('button', { name: '在「sample-project」中新建对话', exact: true })
    await newSession(page).click()
    await page.getByRole('heading', { name: '你想在项目里做什么？', exact: true }).waitFor()
    await observeDraftSaves(page)
    const message = '重启后继续编辑的项目草稿'
    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill(message)
    await page.waitForFunction((text) => window.savedChatDraft?.text === text, message)

    await desktop.close()
    const reopened = await (await launch()).firstWindow()
    await newSession(reopened).waitFor()
    await reopened.getByRole('heading', { name: '你想在项目里做什么？', exact: true }).waitFor()
    await reopened.waitForFunction(
      (text) => window.document.querySelector('#message')?.value === text,
      message,
    )
  },
)
