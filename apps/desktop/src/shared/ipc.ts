export const IPC_CHANNELS = {
  pickProjectDirectory: 'project:pick-directory',
  confirmProject: 'project:confirm',
  discardProjectSelection: 'project:discard-selection',
  getProjectDirectory: 'project:get-directory',
  syncWindowTheme: 'theme:sync-window',
  openExternalUrl: 'shell:open-external-url',
  copyText: 'clipboard:write-text',
  getDesktopMenuState: 'menu:get-state',
  runDesktopMenuAction: 'menu:run-action',
  setDevWindowSize: 'window:set-dev-size',
  windowStateChanged: 'window:state-changed',
} as const
