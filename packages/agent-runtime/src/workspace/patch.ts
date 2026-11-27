import { generateUnifiedPatch } from '@earendil-works/pi-coding-agent'

/**
 * The single point in workspace/ that reuses Pi's unified patch formatter.
 * Replace this helper if workspace tools are later decoupled from Pi SDK.
 */
export function createUnifiedPatch(
  path: string,
  before: string,
  after: string,
  mode: 'edit' | 'create' | 'delete' = 'edit',
): string {
  const diff = generateUnifiedPatch(path, before, after)
  if (mode === 'create') return diff.replace(/^--- [^\n]+/, '--- /dev/null')
  if (mode === 'delete') return diff.replace(/^\+\+\+ [^\n]+/m, '+++ /dev/null')
  return diff
}
