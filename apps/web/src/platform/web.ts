import { isChatGPTUrl } from '@ashore/chatgpt-auth/links'
import {
  isThemePalette,
  isThemeSource,
  type ThemePalette,
  type ThemeSource,
} from '@ashore/native-bridge'
import { defaultAppVersion, type Platform } from './contracts'

const themeKey = 'ashore.theme'
const paletteKey = 'ashore.palette'

function readStoredTheme(): ThemeSource {
  try {
    const stored = localStorage.getItem(themeKey)
    return isThemeSource(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

function readStoredPalette(): ThemePalette {
  try {
    const stored = localStorage.getItem(paletteKey)
    return isThemePalette(stored) ? stored : 'default'
  } catch {
    return 'default'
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
  getInitialPalette: readStoredPalette,
  getTheme: () => Promise.resolve(readStoredTheme()),
  setTheme: (source) => {
    localStorage.setItem(themeKey, source)
    return Promise.resolve(source)
  },
  getPalette: () => Promise.resolve(readStoredPalette()),
  setPalette: (palette) => {
    try {
      if (palette === 'default') localStorage.removeItem(paletteKey)
      else localStorage.setItem(paletteKey, palette)
    } catch {
      // Allow live palette switching even when browser storage is blocked.
    }
    return Promise.resolve(palette)
  },
}
