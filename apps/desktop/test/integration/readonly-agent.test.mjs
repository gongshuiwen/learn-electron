import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { modelProvider } from '../../../server/test/helpers/model-provider.mjs'
import { desktopFixture } from '../helpers/electron.mjs'

const windows = process.platform === 'win32'
const agentName = windows ? 'Agent' : '只读 Agent'
const projectName = 'sample-project'

function projectGroup(page) {
  return page.getByRole('group', { name: projectName, exact: true })
}

function newProjectConversation(page) {
  return projectGroup(page).getByRole('button', {
    name: `在 ${projectName} 中新建会话`,
    exact: true,
  })
}

async function configureModel(page, baseUrl, models = ['custom-model']) {
  await page.evaluate(
    async ({ baseUrl, models }) => {
      const base = window.electronAPI.apiBaseUrl + '/api/v1'
      const headers = { 'Content-Type': 'application/json' }
      const response = await fetch(base + '/model-providers', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Local model fixture',
          protocol: 'openai-chat',
          baseUrl,
          authentication: 'none',
          models: models.map((id) => ({ id })),
        }),
      })
      if (!response.ok) throw new Error(await response.text())
      const { instances } = await response.json()
      const selected = await fetch(base + '/model', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ instanceId: instances[0].id, modelId: models[0] }),
      })
      if (!selected.ok) throw new Error(await selected.text())
    },
    { baseUrl, models },
  )
}

async function projectFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'learn-electron-agent-project-'))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('learn-electron-agent-project-'))
    await rm(directory, { recursive: true, force: true })
  })
  const project = join(directory, projectName)
  const config = join(project, 'src', 'config.ts')
  await mkdir(dirname(config), { recursive: true })
  return { directory, project, config }
}

test(
  'desktop registers a project, restores grouped sessions on restart and reads its live workspace',
  { timeout: 60_000 },
  async (t) => {
    const { directory, project, config } = await projectFixture(t)
    await writeFile(config, '// configuration\nexport const readConfig = "alpha";\n')

    const finalRequest = Promise.withResolvers()
    const remote = await modelProvider(t, (input) => {
      assert.deepEqual(input.tools.map(({ function: tool }) => tool.name).sort(), [
        ...(windows ? ['create_file', 'delete_file', 'edit_file'] : []),
        'list_files',
        'read_file',
        ...(windows ? ['run_command'] : []),
        'search_text',
      ])
      const lastUser = input.messages.findLastIndex(({ role }) => role === 'user')
      const results = input.messages.slice(lastUser + 1).filter(({ role }) => role === 'tool')
      if (!results.length) return { tool: 'search_text', args: { query: 'readConfig' } }
      if (results.length === 1) {
        assert.match(results[0].content, /src\/config\.ts:2: .*readConfig/)
        return { tool: 'read_file', args: { path: 'src/config.ts', startLine: 2, lineCount: 1 } }
      }
      finalRequest.resolve()
      return { text: results.at(-1).content.trim() }
    })
    remote.hold = true

    const { launch } = await desktopFixture(t, 'agent-desktop', {
      APP_ENGINE: 'pi',
      NO_PROXY: '127.0.0.1,localhost',
    })
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(8000)
    const createProject = page.getByRole('button', { name: '新建项目', exact: true })
    await createProject.waitFor()
    await configureModel(page, remote.url + '/v1', ['custom-model', 'quick-model'])
    await desktop.evaluate(({ dialog }, path) => {
      const firstSelection = Promise.withResolvers()
      dialog.cancelTestSelection = () => firstSelection.resolve({ canceled: true, filePaths: [] })
      let first = true
      dialog.showOpenDialog = async () => {
        if (!first) return { canceled: false, filePaths: [path] }
        first = false
        return firstSelection.promise
      }
    }, project)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.waitForURL(/#\/settings$/)
    await page.getByRole('radio', { name: 'custom-model', exact: true, checked: true }).waitFor()
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    const composer = page.getByRole('textbox', { name: '发送消息', exact: true })
    const send = page.getByRole('button', { name: '发送消息', exact: true })
    const history = page.getByRole('navigation', { name: '对话列表' }).locator('.conversation-item')
    await composer.fill('选择项目时保留的草稿')
    await createProject.click()
    await createProject.and(page.locator(':disabled')).waitFor()
    await desktop.evaluate(({ dialog }) => dialog.cancelTestSelection())
    await createProject.and(page.locator(':enabled')).waitFor()
    assert.equal(new URL(page.url()).hash, '#/')
    assert.equal(await history.count(), 0)
    assert.equal(await composer.inputValue(), '选择项目时保留的草稿')

    await createProject.click()
    await newProjectConversation(page).waitFor()
    assert.equal(await history.count(), 0)
    assert.equal(await composer.inputValue(), '选择项目时保留的草稿')
    await newProjectConversation(page).click()
    await page.getByText(new RegExp(agentName + ' · sample-project')).waitFor()
    assert.equal(await history.count(), 1)
    await page.getByText(/项目片段.*可能发送/).waitFor()
    assert.equal(await page.getByRole('button', { name: '添加附件', exact: true }).count(), 0)

    const picker = page.getByRole('button', { name: '选择聊天模型', exact: true })
    const search = page.getByRole('combobox', { name: '搜索聊天模型或供应商' })
    const choices = page.getByRole('listbox', { name: '聊天模型列表' })
    const quickModel = choices.getByRole('option', { name: /quick-model/ })
    await picker.click()
    await page
      .getByRole('combobox', { name: '供应商实例', exact: true })
      .selectOption({ label: 'Local model fixture' })
    await quickModel.waitFor()
    await search.press('ArrowDown')
    assert.equal(
      await search.getAttribute('aria-activedescendant'),
      await quickModel.getAttribute('id'),
    )
    await search.press('Enter')
    await page.getByTitle('Local model fixture / quick-model', { exact: true }).waitFor()
    await picker.click()
    await search.fill('custom-model')
    await choices.getByRole('option', { name: /custom-model/ }).waitFor()
    await search.press('Enter')
    await page.getByTitle('Local model fixture / custom-model', { exact: true }).waitFor()
    await picker.click()
    await choices
      .getByRole('group', { name: '最近使用' })
      .getByRole('option', { name: /quick-model/ })
      .waitFor()
    await search.press('Escape')
    await choices.waitFor({ state: 'hidden' })
    assert.equal(
      await picker.evaluate((trigger) => trigger.ownerDocument.activeElement === trigger),
      true,
    )

    await composer.fill('配置项在哪里读取')
    await send.click()
    await finalRequest.promise
    const title = page.getByRole('heading', { name: '配置项在哪里读取', exact: true })
    await title.waitFor()
    const trace = page.getByText('工具步骤 · 2 · 读文件 src/config.ts · 已完成', { exact: true })
    await trace.waitFor()
    assert.equal(await page.getByText(/src\/config\.ts:2:.*alpha/).count(), 0)
    await page.reload()
    await title.waitFor()
    await trace.waitFor()
    await trace.click()
    await page.getByText(/搜索文本 \. · 已完成/).waitFor()
    remote.gate.resolve()
    remote.hold = false
    await page.getByText(/src\/config\.ts:2:.*alpha/).waitFor()

    await writeFile(config, '// configuration\nexport const readConfig = "beta";\n')
    await composer.fill('现在的配置是什么')
    await send.click()
    await page.getByText(/src\/config\.ts:2:.*beta/).waitFor()
    await send.waitFor()
    assert.equal(await page.getByRole('button', { name: '重新生成', exact: true }).count(), 0)

    await createProject.click()
    await createProject.and(page.locator(':enabled')).waitFor()
    assert.equal(await projectGroup(page).count(), 1)
    await newProjectConversation(page).click()
    await page.getByText('向此项目提问', { exact: true }).waitFor()
    assert.equal(await composer.inputValue(), '')
    assert.equal(await history.count(), 2)
    await projectGroup(page).getByRole('button', { name: '配置项在哪里读取', exact: true }).click()
    await title.waitFor()
    await rename(project, join(directory, 'moved-project'))
    await composer.fill('再查一次')
    await send.click()
    await page.getByText('项目目录不可用，请检查本机目录', { exact: true }).waitFor()

    await desktop.close()
    const reopened = await (await launch()).firstWindow()
    await projectGroup(reopened).locator('.conversation-item').nth(1).waitFor()
    assert.equal(await projectGroup(reopened).locator('.conversation-item').count(), 2)
    await reopened.getByRole('heading', { name: '配置项在哪里读取', exact: true }).waitFor()
    await reopened.getByText(/src\/config\.ts:2:.*beta/).waitFor()
  },
)
