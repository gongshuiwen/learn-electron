export const DESKTOP_ORIGIN = 'app://desktop'

export function isRendererURL(url: string, rendererURL: string): boolean {
  // Hash routes belong to the same page. Keep the rest of the URL exact.
  return url.split('#', 1)[0] === rendererURL.split('#', 1)[0]
}
