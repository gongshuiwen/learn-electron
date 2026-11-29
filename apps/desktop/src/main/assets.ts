import icon from '../../resources/icons/icon.png?asset'
import windowsIcon from '../../resources/icons/icon.ico?asset'
import trayBlackIcon from '../../resources/icons/tray-black.ico?asset'
import trayWhiteIcon from '../../resources/icons/tray-white.ico?asset'

export const appIcon = process.platform === 'win32' ? windowsIcon : icon

export function trayIcon(darkSystemUI: boolean): string {
  return darkSystemUI ? trayWhiteIcon : trayBlackIcon
}
