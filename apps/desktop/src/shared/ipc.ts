export const IPC_CHANNELS = {
  pickProjectDirectory: 'project:pick-directory',
  confirmProject: 'project:confirm',
  discardProjectSelection: 'project:discard-selection',
  getProjectDirectory: 'project:get-directory',
  getTheme: 'theme:get',
  setTheme: 'theme:set',
  openExternalUrl: 'shell:open-external-url',
  copyText: 'clipboard:write-text',
  getDesktopMenuState: 'menu:get-state',
  runDesktopMenuAction: 'menu:run-action',
  windowStateChanged: 'window:state-changed',
} as const
