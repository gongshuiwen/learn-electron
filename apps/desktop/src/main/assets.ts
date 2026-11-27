import icon from '../../../../build/icon.png?asset'
import windowsIcon from '../../../../build/icon.ico?asset'

export const appIcon = process.platform === 'win32' ? windowsIcon : icon
export const trayIcon = windowsIcon
