export const IPC_CHANNELS = {
  createReadOnlyAgent: 'agent:create-read-only',
  getTheme: 'theme:get',
  setTheme: 'theme:set',
  openExternalUrl: 'shell:open-external-url',
  copyText: 'clipboard:write-text',
} as const
