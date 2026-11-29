export const IPC_CHANNELS = {
  createProject: 'project:create',
  getTheme: 'theme:get',
  setTheme: 'theme:set',
  openExternalUrl: 'shell:open-external-url',
  copyText: 'clipboard:write-text',
  getDesktopMenuState: 'menu:get-state',
  runDesktopMenuAction: 'menu:run-action',
  setLaunchAtLogin: 'menu:set-launch-at-login',
  setWakeShortcut: 'menu:set-wake-shortcut',
} as const
