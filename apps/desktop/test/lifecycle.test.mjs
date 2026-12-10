import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import electronPath from 'electron'
import { desktopFixture, environment, manifest, root } from './helpers/electron.mjs'

test(
  'Renderer recovery, native reload confirmation and quit suppression share a desktop lifecycle',
  { timeout: 75_000 },
  async (t) => {
    const { profile, launch } = await desktopFixture(t, 'lifecycle')
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(8000)
    await page.locator('textarea#message:enabled').waitFor()

    await t.test(
      'Renderer recovery reloads the real page or leaves it intact and preserves the backend',
      async () => {
        const probe = await desktop.evaluateHandle(({ BrowserWindow, dialog }) => {
          const window = BrowserWindow.getAllWindows()[0]
          const state = { prompts: [], response: 0, loads: 0, original: dialog.showMessageBox }
          dialog.showMessageBox = async (parent, options) => {
            state.prompts.push({ correctParent: parent === window, ...options })
            return { response: state.response, checkboxChecked: false }
          }
          state.onLoad = () => {
            state.loads++
          }
          window.webContents.on('did-finish-load', state.onLoad)
          return state
        })
        try {
          // Drive the application's recovery boundary, independently of OS crash-report
          // delivery. The resulting reload, fresh renderer state and API calls are real.
          await desktop.evaluate(({ BrowserWindow }) => {
            BrowserWindow.getAllWindows()[0].webContents.emit(
              'render-process-gone',
              {},
              { reason: 'clean-exit', exitCode: 0 },
            )
          })
          assert.equal(await desktop.evaluate((_, state) => state.prompts.length, probe), 0)
          const reloaded = page.waitForEvent('load')
          await desktop.evaluate(({ BrowserWindow }) => {
            BrowserWindow.getAllWindows()[0].webContents.emit(
              'render-process-gone',
              {},
              { reason: 'crashed', exitCode: 1 },
            )
          })
          await reloaded
          await page.locator('textarea#message:enabled').waitFor()
          const prompts = await desktop.evaluate((_, state) => state.prompts, probe)
          assert.equal(prompts.length, 1)
          assert.equal(prompts[0].correctParent, true)
          assert.deepEqual(prompts[0].buttons, ['重新加载', '暂不处理'])
          assert.equal(prompts[0].cancelId, 1)
          assert.match(prompts[0].detail, /未保存/)
          assert.equal(
            await page.evaluate(() => typeof window.electronAPI.syncWindowTheme),
            'function',
          )
          await page.evaluate(() => {
            window.recoveryValue = 'preserved'
          })
          await desktop.evaluate(({ BrowserWindow }, state) => {
            state.response = 1
            BrowserWindow.getAllWindows()[0].webContents.emit(
              'render-process-gone',
              {},
              { reason: 'crashed', exitCode: 1 },
            )
          }, probe)
          assert.equal(await desktop.evaluate((_, state) => state.prompts.length, probe), 2)
          assert.equal(await page.evaluate(() => window.recoveryValue), 'preserved')
          assert.equal(await desktop.evaluate((_, state) => state.loads, probe), 1)
          assert.equal(
            await page.evaluate(async () => {
              const response = await fetch(`${window.electronAPI.apiBaseUrl}/api/v1/meta`)
              return response.status
            }),
            200,
          )
          const log = await readFile(join(profile, 'logs/main.log'), 'utf8')
          assert.match(log, /Renderer process exited:/)
          assert.match(log, /reason:/)
          assert.match(log, /exitCode:/)
        } finally {
          await desktop.evaluate(({ BrowserWindow, dialog }, state) => {
            dialog.showMessageBox = state.original
            BrowserWindow.getAllWindows()[0]?.webContents.off('did-finish-load', state.onLoad)
          }, probe)
          await probe.dispose()
        }
      },
    )

    await t.test(
      'Electron confirms native reload when the renderer has unsaved changes',
      async () => {
        const probe = await desktop.evaluateHandle(({ dialog }) => {
          const state = { choice: 0, prompts: [], original: dialog.showMessageBoxSync }
          dialog.showMessageBoxSync = (_window, options) => {
            state.prompts.push(options.title)
            return state.choice
          }
          return state
        })
        try {
          await page.getByRole('textbox', { name: '发送消息', exact: true }).click()
          await page.evaluate(() => {
            window.reloadProbe = true
            window.reloadBeforeUnload = (event) => event.preventDefault()
            window.addEventListener('beforeunload', window.reloadBeforeUnload)
          })
          const title = await desktop.evaluate(({ BrowserWindow }, state) => {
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
          assert.equal(await page.evaluate(() => window.reloadProbe), true)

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
            await page.waitForLoadState('load')
          }
          await reloadFromDesktop()
          assert.equal(await page.evaluate(() => window.reloadProbe), undefined)
          await reloadFromDesktop()
          assert.deepEqual(await probe.evaluate((state) => state.prompts), [
            '未保存修改',
            '未保存修改',
          ])
        } finally {
          await page
            .evaluate(() => {
              if (window.reloadBeforeUnload) {
                window.removeEventListener('beforeunload', window.reloadBeforeUnload)
                delete window.reloadBeforeUnload
              }
            })
            .catch(() => {})
          await desktop.evaluate(({ dialog }, state) => {
            dialog.showMessageBoxSync = state.original
          }, probe)
          await probe.dispose()
        }
      },
    )

    await t.test('Quitting suppresses backend recovery', async () => {
      const logFile = join(profile, 'logs/main.log')
      const initialLog = await readFile(logFile, 'utf8')
      assert.equal([...initialLog.matchAll(/Starting local server:/g)].length, 1)
      const pid = Number(/Local server ready:\s+(\d+)/.exec(initialLog)?.[1])
      assert.ok(pid > 0)
      // Kill and quit in the same main-process turn so shutdown must suppress recovery.
      const closed = desktop.waitForEvent('close')
      await desktop.evaluate(({ app }, pid) => {
        process.kill(pid, 'SIGKILL')
        app.quit()
      }, pid)
      await closed
      const log = await readFile(logFile, 'utf8')
      assert.equal([...log.matchAll(/Starting local server:/g)].length, 1)
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
    })
  },
)

test(
  'Electron reconnects chat SSE without reloading and enforces the backend restart limit',
  { timeout: 90000 },
  async (t) => {
    // Startup and both failure phases share one deadline, leaving 15 seconds for cleanup.
    const deadline = Date.now() + 75000
    const { profile, launch } = await desktopFixture(t, 'backend-recovery')
    const desktop = await launch()
    const page = await desktop.firstWindow()
    const logFile = join(profile, 'logs/main.log')
    const readyPids = (log) =>
      Array.from(log.matchAll(/Local server ready:\s+(\d+)/g), ([, pid]) => Number(pid))
    let log = await readFile(logFile, 'utf8')
    const [firstPid] = readyPids(log)
    assert.ok(firstPid > 0)
    await page.waitForLoadState('load')
    await page.evaluate(() => {
      window.backendRecoveryValue = true
    })

    const streams = []
    page.on('response', (response) => {
      if (response.ok() && /^app:\/\/desktop\/api\/v1\/runs\/[^/]+\/events$/.test(response.url())) {
        streams.push(response.url())
      }
    })
    // A long mock reply keeps the stream open after the first text arrives.
    await page
      .getByRole('textbox', { name: '发送消息', exact: true })
      .fill('桌面生命周期恢复。'.repeat(400))
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    const reply = page.getByRole('article', { name: '助手回复' })
    await reply.getByText(/^演示回复：/).waitFor({ timeout: 10_000 })
    assert.equal(streams.length, 1)

    process.kill(firstPid, 'SIGKILL')
    await reply.getByText('服务中断，已保留部分回复', { exact: true }).waitFor({ timeout: 25_000 })
    assert.deepEqual(streams, [streams[0], streams[0]])
    assert.equal(await page.evaluate(() => window.backendRecoveryValue), true)

    log = await readFile(logFile, 'utf8')
    const pids = readyPids(log)
    assert.equal(pids.length, 2, `Backend did not restart as expected:\n${log}`)
    const recoveredPid = pids[1]
    assert.notEqual(recoveredPid, firstPid)

    // The healthy restart consumed one attempt; later startup failures share the remaining budget.
    await desktop.evaluate(() => {
      process.env.APP_ENGINE = 'invalid-engine'
    })
    process.kill(recoveredPid, 'SIGKILL')
    while (Date.now() < deadline) {
      log = await readFile(logFile, 'utf8')
      if (log.includes('Local server restart limit reached')) break
      await delay(100)
    }
    assert.match(log, /Local server restart limit reached/)
    assert.equal([...log.matchAll(/Restarting local server:/g)].length, 3)
    assert.equal([...log.matchAll(/Starting local server:/g)].length, 4)
    // The exit events identify the supervised children even if Windows reuses their PIDs.
    assert.equal([...log.matchAll(/Local server exited:/g)].length, 4)
    assert.equal(
      await page.evaluate(
        async () => (await fetch(`${window.electronAPI.apiBaseUrl}/api/v1/meta`)).status,
      ),
      503,
    )
  },
)

test('A second instance restores the existing window and exits', { timeout: 30000 }, async (t) => {
  const { profile, launch: launchDesktop } = await desktopFixture(t, 'single-instance')
  let desktop
  desktop = await launchDesktop()
  await desktop.firstWindow()
  const pid = await desktop.evaluate(async ({ app, BrowserWindow }) => {
    if (!app.hasSingleInstanceLock()) throw new Error('Missing single-instance lock')
    const window = BrowserWindow.getAllWindows()[0]
    if (!window.isVisible()) await new Promise((resolve) => window.once('show', resolve))
    // Xvfb has no window manager to minimize a window.
    if (process.platform === 'linux') window.hide()
    else {
      await new Promise((resolve) => {
        window.once('minimize', resolve)
        window.minimize()
      })
    }
    return process.pid
  })

  // execFile rejects if the second process fails or stays running past the timeout.
  await promisify(execFile)(electronPath, [root, `--user-data-dir=${profile}`], {
    env: environment,
    timeout: 10000,
  })
  assert.deepEqual(
    await desktop.evaluate(async ({ BrowserWindow }) => {
      const windows = BrowserWindow.getAllWindows()
      const window = windows[0]
      if (window.isMinimized()) await new Promise((resolve) => window.once('restore', resolve))
      return { pid: process.pid, windows: windows.length, visible: window.isVisible() }
    }),
    { pid, windows: 1, visible: true },
  )
})

test('Startup failure is logged and exits with status 1', { timeout: 15000 }, async (t) => {
  const { profile } = await desktopFixture(t, 'failure')
  await assert.rejects(
    promisify(execFile)(electronPath, [root, `--user-data-dir=${profile}`], {
      env: {
        ...environment,
        ELECTRON_RENDERER_URL: pathToFileURL(join(profile, 'missing.html')).href,
      },
      signal: t.signal,
    }),
    (error) => {
      assert.equal(error.code, 1)
      assert.match(error.stderr, /Failed to start Electron/)
      return true
    },
  )
  const log = await readFile(join(profile, 'logs', 'main.log'), 'utf8')
  assert.ok(log.includes(`Starting ${manifest.name} ${manifest.version}`))
  assert.match(log, /Failed to start Electron: Error:.*ERR_FILE_NOT_FOUND/)
})
