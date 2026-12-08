export { ProtectedFile } from './protected-file.ts'
export { acquireDataDirectory, type DataDirectoryLockOptions } from './ownership.ts'
export { waitWithin } from './wait-within.ts'

const HEADER_NAME = /^[!#$%&'*+.^_`|~A-Za-z0-9-]+$/
const FORBIDDEN_HEADER =
  /^(?:host|content-length|connection|transfer-encoding|proxy-authorization|__proto__|constructor|prototype)$/i

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function hasControls(value: string): boolean {
  return [...value].some(
    (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
  )
}

export function parseCustomHeaders(value: unknown, label = '自定义请求头'): Record<string, string> {
  if (!isObject(value)) throw new Error(`${label}无效`)
  const entries = Object.entries(value)
  if (entries.length > 20) throw new Error(`${label}无效`)
  const headers: Record<string, string> = {}
  for (const [name, headerValue] of entries) {
    if (
      !HEADER_NAME.test(name) ||
      FORBIDDEN_HEADER.test(name) ||
      typeof headerValue !== 'string' ||
      headerValue.length > 8192 ||
      hasControls(headerValue)
    ) {
      throw new Error(`${label}无效`)
    }
    headers[name] = headerValue
  }
  return headers
}
