import icon from '../../resources/icons/icon.png?asset'
import windowsIcon from '../../resources/icons/icon.ico?asset'

export const appIcon = process.platform === 'win32' ? windowsIcon : icon
export const trayIcon = windowsIcon
