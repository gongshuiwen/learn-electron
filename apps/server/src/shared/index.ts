export { ApplicationError, type ApplicationErrorCode } from './errors.ts'
export { ProtectedFile } from './protected-file.ts'
export { acquireDataDirectory } from './ownership.ts'
export { waitWithin } from './wait-within.ts'

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
