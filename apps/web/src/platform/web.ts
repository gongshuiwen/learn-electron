import { isChatGPTUrl } from '@learn-electron/chatgpt-auth/links'
import { isThemeSource } from '@learn-electron/native-bridge'
import type { Platform } from './contracts'

const themeKey = 'learn-electron.theme'

export const webPlatform: Platform = {
  kind: 'web',
  apiBaseUrl: '',
  copyText: async (text) => navigator.clipboard.writeText(text),
  openExternalUrl: (url) => {
    if (!isChatGPTUrl(url)) return Promise.reject(new Error('不允许的 ChatGPT 地址'))
    window.open(url, '_blank', 'noopener,noreferrer')
    return Promise.resolve()
  },
  getTheme: () => {
    try {
      const stored = localStorage.getItem(themeKey)
      return Promise.resolve(isThemeSource(stored) ? stored : 'system')
    } catch {
      return Promise.resolve('system')
    }
  },
  setTheme: (source) => {
    localStorage.setItem(themeKey, source)
    return Promise.resolve(source)
  },
}
