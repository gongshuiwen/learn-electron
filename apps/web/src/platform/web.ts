import { isChatGPTUrl } from '@ashore/chatgpt-auth/links'
import { isThemeSource, type ThemeSource } from '@ashore/native-bridge'
import { defaultAppVersion, type Platform } from './contracts'

const themeKey = 'ashore.theme'

function readStoredTheme(): ThemeSource {
  try {
    const stored = localStorage.getItem(themeKey)
    return isThemeSource(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

export const webPlatform: Platform = {
  kind: 'web',
  appVersion: defaultAppVersion,
  apiBaseUrl: '',
  copyText: async (text) => navigator.clipboard.writeText(text),
  openExternalUrl: (url) => {
    if (!isChatGPTUrl(url)) return Promise.reject(new Error('不允许的 ChatGPT 地址'))
    window.open(url, '_blank', 'noopener,noreferrer')
    return Promise.resolve()
  },
  getInitialTheme: readStoredTheme,
  getTheme: () => Promise.resolve(readStoredTheme()),
  setTheme: (source) => {
    localStorage.setItem(themeKey, source)
    return Promise.resolve(source)
  },
}
