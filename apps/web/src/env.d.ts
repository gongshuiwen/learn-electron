declare const __APP_VERSION__: string

interface Window {
  electronAPI?: import('@ashore/native-bridge').NativeBridge
}

declare module 'virtual:ashore-dev-git-info' {
  export const initialGitInfo: {
    readonly branch: string
    readonly commit: string | null
    readonly detached: boolean
    readonly worktree: string
    readonly isWorktree: boolean
  } | null
}
