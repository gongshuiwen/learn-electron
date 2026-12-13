import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  getGetWorkspaceFileQueryKey,
  getGetWorkspaceGitDiffQueryKey,
  getGetWorkspaceGitStatusQueryKey,
  getGetWorkspaceTreeQueryKey,
  useGetWorkspaceFile,
  useGetWorkspaceGitDiff,
  useGetWorkspaceGitStatus,
  useGetWorkspaceTree,
  useSearchWorkspace,
  type GetWorkspaceGitDiffParams,
} from '@/api'
import type { SessionArtifact } from './artifacts'

export function useWorkspaceTreeQuery(
  projectId: string | undefined,
  path: string | undefined,
  enabled: boolean,
) {
  return useGetWorkspaceTree(projectId ?? '', path ? { path } : undefined, {
    query: {
      enabled: Boolean(projectId && enabled),
      staleTime: 15_000,
    },
  })
}

export function useWorkspaceFileQuery(
  projectId: string | undefined,
  path: string | null,
  enabled: boolean,
) {
  return useGetWorkspaceFile(
    projectId ?? '',
    { path: path ?? '' },
    {
      query: {
        enabled: Boolean(projectId && path && enabled),
        staleTime: 10_000,
      },
    },
  )
}

export function useWorkspaceSearchQuery(
  projectId: string | undefined,
  query: string,
  caseSensitive: boolean,
  enabled: boolean,
) {
  const trimmed = query.trim()
  return useSearchWorkspace(
    projectId ?? '',
    {
      q: trimmed,
      ...(caseSensitive ? { caseSensitive: true } : {}),
    },
    {
      query: {
        enabled: Boolean(projectId && enabled && trimmed.length >= 2),
        staleTime: 10_000,
      },
    },
  )
}

export function useWorkspaceGitStatusQuery(projectId: string | undefined, enabled: boolean) {
  return useGetWorkspaceGitStatus(projectId ?? '', {
    query: {
      enabled: Boolean(projectId && enabled),
      staleTime: 10_000,
    },
  })
}

export function useWorkspaceGitDiffQuery(
  projectId: string | undefined,
  params: GetWorkspaceGitDiffParams | null,
  enabled: boolean,
) {
  return useGetWorkspaceGitDiff(projectId ?? '', params ?? { path: '' }, {
    query: {
      enabled: Boolean(projectId && params?.path && enabled),
      staleTime: 10_000,
    },
  })
}

/**
 * Invalidate read-only workspace queries whenever agent file edits or commands settle,
 * keeping Git diff, directory trees, and open file buffers fresh without polling.
 */
export function useWorkspaceCacheSync(
  projectId: string | undefined,
  artifacts: readonly SessionArtifact[],
): void {
  const client = useQueryClient()
  const signature = artifacts
    .filter(
      (artifact) =>
        (artifact.presentation === 'file_change' || artifact.kind === 'command') &&
        (artifact.status === 'completed' || artifact.status === 'failed'),
    )
    .map((artifact) => `${artifact.id}:${artifact.status}`)
    .join('|')

  const previous = useRef<{ projectId: string | undefined; signature: string }>({
    projectId,
    signature,
  })

  useEffect(() => {
    const prev = previous.current
    previous.current = { projectId, signature }
    if (!projectId) return
    if (prev.projectId !== projectId || prev.signature === signature) return
    void client.invalidateQueries({ queryKey: getGetWorkspaceGitStatusQueryKey(projectId) })
    void client.invalidateQueries({ queryKey: getGetWorkspaceGitDiffQueryKey(projectId) })
    void client.invalidateQueries({ queryKey: getGetWorkspaceTreeQueryKey(projectId) })
    void client.invalidateQueries({ queryKey: getGetWorkspaceFileQueryKey(projectId) })
  }, [client, projectId, signature])
}
