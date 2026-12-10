import { isChatGPTUrl } from '@ashore/chatgpt-auth/links'
import { defaultAppVersion, type Platform } from './contracts'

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
}
