import { join } from 'node:path'
import { app, BrowserWindow, nativeTheme, session } from 'electron'
import log from 'electron-log/main'
import { startBackend, type Backend } from './backend'
import { registerIpcHandlers } from './ipc-handlers'
import { createApplicationMenu } from './menu'
import { DESKTOP_ORIGIN, registerDesktopProtocol } from './protocol'
import { getSettingsStore } from './settings'
import { windowBackground } from './theme'
import { checkForAppUpdates } from './updater'
import { createWindow } from './window'

if (!app.requestSingleInstanceLock()) app.exit(0)

log.transports.file.resolvePathFn = () => join(app.getPath('userData'), 'logs', 'main.log')
log.transports.ipc.level = false

const rendererURL =
  !app.isPackaged && process.env.ELECTRON_RENDERER_URL
    ? new URL(process.env.ELECTRON_RENDERER_URL).href
    : `${DESKTOP_ORIGIN}/index.html`

let backend: Backend | undefined
let quitting = false

app.on('will-quit', (event) => {
  if (!backend || quitting) return
  event.preventDefault()
  quitting = true
  void backend.close().finally(() => {
    // A dead backend may close immediately; retry outside the current quit event.
    setImmediate(() => app.quit())
  })
})

function handleStartupError(error: unknown): void {
  log.error('Failed to start Electron:', error)
  void (backend?.close() ?? Promise.resolve()).finally(() => app.exit(1))
}

app
  .whenReady()
  .then(async () => {
    log.info(`Starting ${app.getName()} ${app.getVersion()}`)
    if (process.platform === 'win32') {
      // Keep the packaged ID in sync with electron-builder.yml.
      app.setAppUserModelId(app.isPackaged ? 'com.example.learn-electron' : process.execPath)
    }
    nativeTheme.themeSource = getSettingsStore().get('theme')
    nativeTheme.on('updated', () => {
      for (const window of BrowserWindow.getAllWindows()) {
        window.setBackgroundColor(windowBackground())
      }
    })
    // The template needs no browser permissions; allow specific ones when required.
    session.defaultSession.setPermissionCheckHandler(() => false)
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false)
    })

    registerIpcHandlers(rendererURL, (path) => {
      if (!backend) throw new Error('桌面后端暂不可用')
      return backend.createProject(path)
    })
    createApplicationMenu()
    backend = await startBackend()
    registerDesktopProtocol(
      backend,
      join(import.meta.dirname, '../renderer'),
      !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined,
    )
    await createWindow(rendererURL)
    app.on('second-instance', () => {
      const window = BrowserWindow.getAllWindows()[0]
      if (!window) {
        void createWindow(rendererURL).catch(handleStartupError)
        return
      }
      if (window.isMinimized()) window.restore()
      window.show()
    })

    void checkForAppUpdates()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void createWindow(rendererURL).catch(handleStartupError)
      }
    })
  })
  .catch(handleStartupError)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
