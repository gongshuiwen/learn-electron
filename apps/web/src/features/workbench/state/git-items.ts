import type { WorkspaceGitDiffScope, WorkspaceGitEntry } from '@/api'

export const GIT_STATUS_BADGE: Record<WorkspaceGitEntry['status'], { tag: string; tone: string }> =
  {
    modified: { tag: 'M', tone: 'text-info' },
    added: { tag: 'A', tone: 'text-success' },
    deleted: { tag: 'D', tone: 'text-destructive-text' },
    renamed: { tag: 'R', tone: 'text-warning-text' },
    untracked: { tag: '?', tone: 'text-success' },
  }

export interface GitReviewItem {
  key: string
  path: string
  status: WorkspaceGitEntry['status']
  scope: WorkspaceGitDiffScope
  originalPath?: string | undefined
}

export interface GitReviewGroups {
  staged: GitReviewItem[]
  unstaged: GitReviewItem[]
  all: GitReviewItem[]
}

/**
 * Expand git status entries into staged/unstaged review items so files with both
 * staged and unstaged changes (git MM state) can be inspected independently.
 */
export function expandGitReviewItems(entries: readonly WorkspaceGitEntry[]): GitReviewGroups {
  const staged: GitReviewItem[] = []
  const unstaged: GitReviewItem[] = []
  for (const entry of entries) {
    if (entry.staged) {
      staged.push({
        key: `staged:${entry.path}`,
        path: entry.path,
        status: entry.status,
        scope: 'staged',
        ...(entry.originalPath ? { originalPath: entry.originalPath } : {}),
      })
    }
    if (entry.unstaged || !entry.staged) {
      unstaged.push({
        key: `unstaged:${entry.path}`,
        path: entry.path,
        status: entry.status,
        scope: 'unstaged',
        ...(entry.originalPath ? { originalPath: entry.originalPath } : {}),
      })
    }
  }
  return { staged, unstaged, all: [...staged, ...unstaged] }
}
