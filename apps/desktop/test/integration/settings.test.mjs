import assert from 'node:assert/strict'
import test from 'node:test'
import { desktopFixture } from '../helpers/electron.mjs'

test(
  'Electron restores settings browsing and protects an edited connection from reload',
  { timeout: 45_000 },
  async (t) => {
    const { launch } = await desktopFixture(t, 'settings-browsing', { APP_ENGINE: 'pi' })
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(8000)
    const probe = await desktop.evaluateHandle(({ dialog }) => {
      const state = { choice: 1, prompts: [] }
      dialog.showMessageBoxSync = (_window, options) => {
        state.prompts.push(options.title)
        return state.choice
      }
      return state
    })
    try {
      await page.getByRole('heading', { name: '今天想聊些什么？' }).waitFor()
      await page.evaluate(async () => {
        const response = await fetch(`${window.electronAPI.apiBaseUrl}/api/v1/model-providers`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Desktop settings fixture',
            protocol: 'openai-chat',
            baseUrl: 'http://127.0.0.1:9/v1',
            authentication: 'none',
            models: [{ id: 'model-a' }, { id: 'model-b' }],
          }),
        })
        if (!response.ok) throw new Error(await response.text())
      })

      const settings = page.getByRole('link', { name: '设置', exact: true })
      const back = page.getByRole('link', { name: '返回聊天', exact: true })
      const connection = page.getByRole('button', { name: '连接配置', exact: true })
      const search = page.getByRole('searchbox', { name: '搜索可用模型', exact: true })
      await settings.click()
      await page.getByRole('button', { name: '选择 Desktop settings fixture', exact: true }).click()
      await search.fill('model-b')
      await connection.click()
      await back.click()
      await settings.click()
      await connection.and(page.locator('[aria-pressed="true"]')).waitFor()
      await page.getByRole('button', { name: '可用模型', exact: true }).click()
      assert.equal(await search.inputValue(), 'model-b')

      const edit = page.getByRole('button', { name: '编辑连接', exact: true })
      const form = page.getByRole('dialog', { name: '编辑供应商实例', exact: true })
      const name = form.getByRole('textbox', { name: '实例名称', exact: true })
      await edit.click()
      await name.fill('待保存的桌面名称')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: '继续编辑', exact: true }).click()
      const title = await desktop.evaluate(({ BrowserWindow }, state) => {
        state.choice = 0
        const contents = BrowserWindow.getAllWindows()[0].webContents
        return new Promise((resolve) => {
          const timeout = setTimeout(() => resolve(null), 5000)
          contents.once('will-prevent-unload', () => {
            clearTimeout(timeout)
            resolve(state.prompts.at(-1))
          })
          contents.reload()
        })
      }, probe)
      assert.equal(title, '未保存修改')
      assert.equal(await name.inputValue(), '待保存的桌面名称')

      await probe.evaluate((state) => {
        state.choice = 1
      })
      async function reloadFromDesktop() {
        await Promise.all([
          page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
          desktop.evaluate(({ BrowserWindow }) => {
            BrowserWindow.getAllWindows()[0].webContents.reload()
          }),
        ])
        await edit.waitFor()
      }
      await reloadFromDesktop()
      await edit.click()
      assert.equal(await name.inputValue(), 'Desktop settings fixture')
      await reloadFromDesktop()
      assert.deepEqual(await probe.evaluate((state) => state.prompts), ['未保存修改', '未保存修改'])
    } finally {
      await probe.evaluate((state) => {
        state.choice = 1
      })
      await probe.dispose()
    }
  },
)
