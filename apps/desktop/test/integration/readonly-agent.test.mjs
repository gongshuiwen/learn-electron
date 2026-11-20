import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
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
        ...(windows ? ['create_file', 'edit_file'] : []),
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

test(
  'Windows desktop verifies an approved edit and restores its patch and command result',
  { skip: !windows, timeout: 45_000 },
  async (t) => {
    const { project, config } = await projectFixture(t)
    const oldText = 'mode = "old"'
    const newText = 'mode = "new"'
    const original = `// configuration\nexport const ${oldText};\n`
    const updated = original.replace(oldText, newText)
    await writeFile(config, original)
    const marker = join(dirname(config), 'executions.jsonl')
    const script = [
      'const fs = require("node:fs");',
      `require("node:assert/strict").equal(fs.readFileSync("config.ts", "utf8"), ${JSON.stringify(updated)});`,
      'fs.appendFileSync("executions.jsonl", JSON.stringify([process.cwd(), process.argv[1]]) + "\\n");',
      'console.log("fixture verified the edit");',
    ].join(' ')
    const params = (arg) => ({ program: 'node.exe', cwd: 'src', args: ['-e', script, '--', arg] })
    const approved = params('中文 & 空格 "引号"')
    const remote = await modelProvider(t, (input) => {
      const results = input.messages.filter(({ role }) => role === 'tool')
      if (!results.length) return { tool: 'search_text', args: { query: oldText } }
      if (results.length === 1) {
        assert.match(results[0].content, /src\/config\.ts:2: export const mode = "old";/)
        return { tool: 'edit_file', args: { path: 'src/config.ts', oldText, newText } }
      }
      if (results.length === 2) {
        assert.equal(results[1].content, '已写入 src/config.ts')
        return { tool: 'run_command', args: params('被拒的参数') }
      }
      if (results.length === 3) {
        assert.match(results[2].content, /用户拒绝/)
        return { tool: 'run_command', args: approved }
      }
      assert.match(results[3].content, /退出码 0[\s\S]*fixture verified the edit/)
      return { text: '配置修改验证通过' }
    })

    const { launch } = await desktopFixture(t, 'agent-command', {
      APP_ENGINE: 'pi',
      NO_PROXY: '127.0.0.1,localhost',
    })
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(8000)
    const create = page.getByRole('button', { name: '新建项目', exact: true })
    await create.waitFor()
    await configureModel(page, remote.url + '/v1')
    await desktop.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, project)
    await create.click()
    await newProjectConversation(page).click()
    await page.getByText(/Agent · sample-project/).waitFor()
    await page
      .getByRole('textbox', { name: '发送消息', exact: true })
      .fill('定位并修改配置，再运行测试')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()

    const patch = page.getByRole('region', { name: '补丁预览' })
    const diff = await patch.getByLabel('补丁差异').textContent()
    assert.equal(await readFile(config, 'utf8'), original)
    await patch.getByRole('button', { name: '批准并写入', exact: true }).click()

    const preview = page.getByRole('region', { name: '命令预览' })
    await preview.getByText(/被拒的参数/).waitFor()
    assert.equal(await readFile(config, 'utf8'), updated)
    await assert.rejects(readFile(marker), { code: 'ENOENT' })
    await preview.getByRole('button', { name: '拒绝', exact: true }).click()
    await preview.getByText(/中文 & 空格/).waitFor()
    await assert.rejects(readFile(marker), { code: 'ENOENT' })

    await page.reload()
    await preview.getByText(/node\.exe$/i).waitFor()
    await preview.getByText('工作目录', { exact: true }).waitFor()
    await preview.locator('dd').getByText('src', { exact: true }).waitFor()
    assert.deepEqual(JSON.parse(await preview.locator('pre').textContent()), approved.args)
    const pending = await page.evaluate(async () => {
      const base = window.electronAPI.apiBaseUrl + '/api/v1'
      const [{ id }] = await (await fetch(base + '/conversations')).json()
      const { run, messages } = await (await fetch(base + '/conversations/' + id)).json()
      return {
        url: base + '/runs/' + run.id + '/approval',
        approvalId: messages.at(-1).toolSteps.at(-1).approval.id,
      }
    })
    await preview.getByRole('button', { name: '批准并执行', exact: true }).click()
    await page.getByText('配置修改验证通过', { exact: true }).waitFor()
    assert.equal(
      await page.evaluate(async ({ url, approvalId }) => {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ approvalId, decision: 'approve' }),
        })
        return response.status
      }, pending),
      409,
    )
    assert.deepEqual(JSON.parse(await readFile(marker, 'utf8')), [
      await realpath(dirname(config)),
      approved.args.at(-1),
    ])
    await page.reload()
    await page.getByText('工具步骤 · 4 · 执行命令 src · 已完成', { exact: true }).click()
    await page.getByText('查看补丁', { exact: true }).click()
    assert.equal(await page.getByLabel('已写入补丁').textContent(), diff)
    await page.getByText('执行命令 src · 已完成 · 退出码 0', { exact: true }).waitFor()
    assert.equal(await patch.count(), 0)
    assert.equal(await preview.count(), 0)
    assert.equal(remote.requests.length, 5)
  },
)

test(
  'Windows desktop creates one UTF-8 file only after approval and restores its patch',
  { skip: !windows, timeout: 45_000 },
  async (t) => {
    const { project, config } = await projectFixture(t)
    const path = 'src/config.ts'
    const content = '// 新配置\r\nexport const mode = "new";'
    const remote = await modelProvider(t, (input) => {
      const lastUser = input.messages.findLastIndex(({ role }) => role === 'user')
      const result = input.messages.slice(lastUser + 1).find(({ role }) => role === 'tool')
      return result
        ? { text: result.content.trim() }
        : { tool: 'create_file', args: { path, content } }
    })
    const { launch } = await desktopFixture(t, 'agent-create-file', {
      APP_ENGINE: 'pi',
      NO_PROXY: '127.0.0.1,localhost',
    })
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(8000)
    const create = page.getByRole('button', { name: '新建项目', exact: true })
    await create.waitFor()
    await configureModel(page, remote.url + '/v1')
    await desktop.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, project)
    await create.click()
    await newProjectConversation(page).click()
    await page.getByText(/Agent · sample-project/).waitFor()

    const composer = page.getByRole('textbox', { name: '发送消息', exact: true })
    const send = page.getByRole('button', { name: '发送消息', exact: true })
    const preview = page.getByRole('region', { name: '补丁预览' })
    await composer.fill('创建配置文件')
    await send.click()
    await preview.getByRole('heading', { name: '审批创建文件' }).waitFor()
    await assert.rejects(readFile(config), { code: 'ENOENT' })
    await preview.getByRole('button', { name: '拒绝', exact: true }).click()
    await page.getByText('用户拒绝了创建文件。', { exact: true }).waitFor()
    await assert.rejects(readFile(config), { code: 'ENOENT' })

    await composer.fill('重新提议创建配置文件')
    await send.click()
    const diff = await preview.getByLabel('补丁差异').textContent()
    assert.match(diff, /^--- \/dev\/null\n\+\+\+ src\/config\.ts\n@@ /)
    assert.ok(diff.includes('+// 新配置\r\n+export const mode = "new";'))
    await page.reload()
    assert.equal(await preview.getByLabel('补丁差异').textContent(), diff)
    await assert.rejects(readFile(config), { code: 'ENOENT' })
    await preview.getByRole('button', { name: '批准并创建', exact: true }).click()
    await page.getByText('已创建 src/config.ts', { exact: true }).waitFor()
    assert.deepEqual(await readFile(config), Buffer.from(content))

    await page.reload()
    await page.getByText('工具步骤 · 1 · 创建文件 src/config.ts · 已完成', { exact: true }).click()
    await page.getByText('查看补丁', { exact: true }).click()
    assert.equal(await page.getByLabel('已写入补丁').textContent(), diff)
  },
)

test(
  'Windows desktop restores an approval after refresh and writes only the approved patch',
  { skip: !windows, timeout: 45_000 },
  async (t) => {
    const { project, config } = await projectFixture(t)
    const original = '\ufeff// configuration\r\nexport const mode = "old";\r\n'
    await writeFile(config, original)
    const remote = await modelProvider(t, (input) => {
      const lastUser = input.messages.findLastIndex(({ role }) => role === 'user')
      const result = input.messages.slice(lastUser + 1).find(({ role }) => role === 'tool')
      return result
        ? { text: result.content.trim() }
        : {
            tool: 'edit_file',
            args: { path: 'src/config.ts', oldText: 'mode = "old"', newText: 'mode = "new"' },
          }
    })
    const { launch } = await desktopFixture(t, 'agent-approval', {
      APP_ENGINE: 'pi',
      NO_PROXY: '127.0.0.1,localhost',
    })
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(8000)
    const create = page.getByRole('button', { name: '新建项目', exact: true })
    await create.waitFor()
    await configureModel(page, remote.url + '/v1')
    await desktop.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, project)
    await create.click()
    await newProjectConversation(page).click()
    await page.getByText(/Agent · sample-project/).waitFor()

    const composer = page.getByRole('textbox', { name: '发送消息', exact: true })
    const send = page.getByRole('button', { name: '发送消息', exact: true })
    const preview = page.getByRole('region', { name: '补丁预览' })
    await composer.fill('修改配置')
    await send.click()
    await preview.waitFor()
    assert.equal(await readFile(config, 'utf8'), original)
    // Let SSE deliver the decision and the next preview before the first POST resolves.
    await page.evaluate(() => {
      const fetch = window.fetch.bind(window)
      const ack = Promise.withResolvers()
      let reads = 0
      let countReads = false
      window.releaseApproval = () => {
        countReads = true
        ack.resolve()
      }
      window.approvalSnapshotReads = () => reads
      window.fetch = async (url, options) => {
        const { pathname } = new URL(String(url))
        if (countReads && /^\/api\/v1\/conversations\/[^/]+$/.test(pathname)) reads++
        const response = await fetch(url, options)
        if (pathname.endsWith('/approval')) await ack.promise
        return response
      }
    })
    await preview.getByRole('button', { name: '拒绝', exact: true }).click()
    await page.getByText('用户拒绝了此补丁。', { exact: true }).waitFor()
    assert.equal(await readFile(config, 'utf8'), original)
    assert.equal(await preview.count(), 0)

    await composer.fill('再提议一次修改配置')
    await send.click()
    await preview.waitFor()
    const diff = await preview.locator('pre').textContent()
    assert.match(diff, /^--- src\/config\.ts\n\+\+\+ src\/config\.ts\n@@ /)
    assert.match(diff, /-export const mode = "old";\n\+export const mode = "new";/)
    const approve = preview.getByRole('button', { name: '批准并写入', exact: true })
    assert.equal(await approve.isDisabled(), true)
    await page.evaluate(() => window.releaseApproval())
    await approve.and(page.locator(':enabled')).waitFor()
    assert.equal(await page.evaluate(() => window.approvalSnapshotReads()), 0)

    // With the stream delayed, the approval must use the snapshot to clear the preview.
    await page.addInitScript(() => {
      const fetch = window.fetch.bind(window)
      const events = Promise.withResolvers()
      window.resumeRunEvents = events.resolve
      window.fetch = async (url, options) => {
        if (String(url).endsWith('/events')) await events.promise
        return fetch(url, options)
      }
    })
    await page.reload()
    await preview.waitFor()
    assert.equal(await preview.locator('pre').textContent(), diff)
    assert.equal(await readFile(config, 'utf8'), original)
    await approve.click()
    await preview.waitFor({ state: 'hidden' })
    await page.evaluate(() => window.resumeRunEvents())
    await page.getByText('已写入 src/config.ts', { exact: true }).waitFor()
    assert.deepEqual(await readFile(config), Buffer.from(original.replace('old', 'new')))
    await page.reload()
    await page
      .getByText('工具步骤 · 1 · 修改文件 src/config.ts · 已完成', { exact: true })
      .waitFor()
    assert.equal(await preview.count(), 0)
    assert.equal(remote.requests.length, 4)
  },
)
