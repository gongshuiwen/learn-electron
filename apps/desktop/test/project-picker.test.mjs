import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { desktopFixture } from './helpers/electron.mjs'

test(
  'The native project picker can cancel or register a project that survives restart',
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
    await group(page)
      .getByRole('button', { name: '在 sample-project 中新建会话', exact: true })
      .click()
    await group(page).locator('.conversation-item').waitFor()

    await desktop.close()
    const reopened = await (await launch()).firstWindow()
    await group(reopened).locator('.conversation-item').waitFor()
  },
)
