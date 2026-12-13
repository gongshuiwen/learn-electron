import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { app, BrowserWindow, session } from 'electron'
import log from 'electron-log/main'
import { DESKTOP_ORIGIN } from '../shared/protocol'
import { startBackend, type Backend } from './backend'
import { createTray, registerWakeShortcutCleanup } from './integration'
import { registerIpcHandlers } from './ipc'
import { createApplicationMenu, registerContextMenu } from './menu'
import { resolveDesktopStoragePaths } from './paths'
import { registerDesktopProtocol, registerDesktopScheme } from './protocol'
import { initTheme } from './theme'
import { checkForAppUpdates } from './updater'
import { createWindow, showWindow } from './window'

const devStorage = resolveDesktopStoragePaths({
  isPackaged: app.isPackaged,
  hasCustomUserDataDir: app.commandLine.hasSwitch('user-data-dir'),
  appData: app.getPath('appData'),
  currentUserData: app.getPath('userData'),
  repoRoot: resolve(import.meta.dirname, '../..'),
})
if (devStorage.userData) {
  mkdirSync(devStorage.userData, { recursive: true })
  app.setPath('userData', devStorage.userData)
  app.setPath('sessionData', devStorage.userData)
}

if (!app.requestSingleInstanceLock()) app.exit(0)
registerDesktopScheme()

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

async function openMainWindow(): Promise<void> {
  const window = createWindow(rendererURL)
  registerContextMenu(window)
  createTray(window)
  await window.loadURL(rendererURL)
}

app
  .whenReady()
  .then(async () => {
    log.info(`Starting ${app.getName()} ${app.getVersion()}`)
    if (process.platform === 'win32') {
      // Keep the packaged ID in sync with electron-builder.yml.
      app.setAppUserModelId(app.isPackaged ? 'io.github.gongshuiwen.ashore' : process.execPath)
    }
    initTheme()
    // The template needs no browser permissions; allow specific ones when required.
    session.defaultSession.setPermissionCheckHandler(() => false)
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false)
    })

    registerIpcHandlers(rendererURL, () => backend)
    createApplicationMenu()
    registerWakeShortcutCleanup()
    backend = await startBackend()
    registerDesktopProtocol(
      backend,
      join(import.meta.dirname, '../renderer'),
      !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined,
    )
    await openMainWindow()
    app.on('second-instance', () => {
      const window = BrowserWindow.getAllWindows()[0]
      if (!window) {
        void openMainWindow().catch(handleStartupError)
        return
      }
      showWindow(window)
    })

    void checkForAppUpdates()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void openMainWindow().catch(handleStartupError)
      }
    })
  })
  .catch(handleStartupError)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
