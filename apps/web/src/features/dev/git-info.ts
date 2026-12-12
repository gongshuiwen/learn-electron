import { useSyncExternalStore } from 'react'
import { initialGitInfo } from 'virtual:ashore-dev-git-info'

export interface DevGitInfo {
  readonly branch: string
  readonly commit: string | null
  readonly detached: boolean
  readonly worktree: string
  readonly isWorktree: boolean
}

const DEV_GIT_HMR_EVENT = 'ashore:dev-git-info'

let currentGitInfo: DevGitInfo | null = initialGitInfo
const listeners = new Set<() => void>()

if (import.meta.hot) {
  import.meta.hot.on(DEV_GIT_HMR_EVENT, (next: DevGitInfo | null) => {
    currentGitInfo = next
    for (const listener of listeners) listener()
  })
}

function getSnapshot(): DevGitInfo | null {
  return currentGitInfo
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useDevGitInfo(): DevGitInfo | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function getDevGitInfo(): DevGitInfo | null {
  return currentGitInfo
}
