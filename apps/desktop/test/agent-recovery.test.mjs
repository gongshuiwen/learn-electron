import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { modelProvider } from '../../server/test/helpers/model-provider.mjs'
import { desktopFixture } from './helpers/electron.mjs'

test(
  'Electron preserves the Agent approval while reconnecting and clears it after a backend interruption',
  { timeout: 60_000, skip: process.platform !== 'win32' },
  async (t) => {
    const file = 'recovery.txt'
    const provider = await modelProvider(t, () => ({
      tool: 'create_file',
      args: { path: file, content: '待审批内容\n' },
    }))
    const project = await mkdtemp(join(tmpdir(), 'learn-electron-recovery-project-'))
    const projectName = basename(project)
    t.after(async () => {
      assert.equal(dirname(resolve(project)), resolve(tmpdir()))
      assert.ok(projectName.startsWith('learn-electron-recovery-project-'))
      await rm(project, { recursive: true, force: true })
    })
    const { profile, launch } = await desktopFixture(t, 'agent-recovery', {
      APP_ENGINE: 'pi',
      NO_PROXY: '127.0.0.1,localhost',
    })
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(8000)
    const createProject = page.getByRole('button', { name: '新建项目', exact: true })
    await createProject.waitFor()

    await page.evaluate(async (baseUrl) => {
      const base = window.electronAPI.apiBaseUrl + '/api/v1'
      const headers = { 'Content-Type': 'application/json' }
      const created = await fetch(base + '/model-providers', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Local recovery model',
          protocol: 'openai-chat',
          baseUrl,
          authentication: 'none',
          models: [{ id: 'custom-model' }],
        }),
      })
      if (!created.ok) throw new Error(await created.text())
      const { instances } = await created.json()
      const selected = await fetch(base + '/model', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ instanceId: instances[0].id, modelId: 'custom-model' }),
      })
      if (!selected.ok) throw new Error(await selected.text())
    }, provider.url + '/v1')
    await desktop.evaluate(({ dialog }, project) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
    }, project)
    await createProject.click()
    await page.getByRole('button', { name: `在 ${projectName} 中新建会话`, exact: true }).click()
    await page.getByText(`Agent · ${projectName}`, { exact: true }).waitFor()

    const input = page.getByRole('textbox', { name: '发送消息', exact: true })
    const send = page.getByRole('button', { name: '发送消息', exact: true })
    await input.fill('创建 recovery.txt')
    await send.click()
    const reply = page.getByRole('article', { name: '助手回复' })
    const approval = reply.getByRole('region', { name: '补丁预览' })
    const approve = approval.getByRole('button', { name: '批准并创建', exact: true })
    await approve.and(page.locator(':enabled')).waitFor()
    const preview = approval.getByLabel('补丁差异')
    const diff = await preview.textContent()
    assert.match(diff, /\+待审批内容/)

    const log = await readFile(join(profile, 'logs/main.log'), 'utf8')
    const pid = Number(log.match(/Local server ready:\s+(\d+)/)?.[1])
    assert.ok(pid > 0)
    process.kill(pid, 'SIGKILL')

    await reply.getByRole('status').filter({ hasText: '审批已暂停' }).waitFor()
    assert.equal(await preview.textContent(), diff)
    assert.ok(await approve.isDisabled())
    assert.ok(await approval.getByRole('button', { name: '拒绝', exact: true }).isDisabled())

    // Backend startup and SSE backoff both contribute to the recovery time.
    await reply.getByText('服务中断，任务已结束', { exact: true }).waitFor({ timeout: 20_000 })
    await approval.waitFor({ state: 'hidden' })
    await reply
      .getByText('工具步骤 · 1 · 创建文件 recovery.txt · 已中断', { exact: true })
      .waitFor()
    assert.equal(await reply.count(), 1)
    await input.fill('服务恢复后继续')
    assert.ok(await send.isEnabled())
    assert.equal(provider.requests.length, 1)
    await assert.rejects(access(join(project, file)), { code: 'ENOENT' })
  },
)
