import type { FastifyInstance, FastifyReply } from 'fastify'
import { httpOperations as operations } from '../../contracts/index.ts'
import type { WorkspaceService } from '../../workspace/index.ts'
import { methodNotAllowed, parse, type IdParams } from '../shared.ts'
import {
  parseWorkspaceFileQuery,
  parseWorkspaceGitDiffQuery,
  parseWorkspaceSearchQuery,
  parseWorkspaceTreeQuery,
} from './workspace-parsers.ts'

async function withReplyAbort<T>(
  reply: FastifyReply,
  action: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  const onClose = () => {
    if (!reply.raw.writableEnded) controller.abort()
  }
  reply.raw.once('close', onClose)
  try {
    return await action(controller.signal)
  } finally {
    reply.raw.off('close', onClose)
  }
}

export function registerWorkspaceRoutes(app: FastifyInstance, workspace: WorkspaceService): void {
  app.all<IdParams<'getWorkspaceTree'>>(operations.getWorkspaceTree.url, async (request, reply) => {
    if (request.method !== operations.getWorkspaceTree.method) return methodNotAllowed()
    const { path, includeIgnored } = parse(parseWorkspaceTreeQuery, request.query)
    return withReplyAbort(reply, (signal) =>
      workspace.getTree(request.params.id, path, includeIgnored, signal),
    )
  })

  app.all<IdParams<'getWorkspaceFile'>>(operations.getWorkspaceFile.url, async (request, reply) => {
    if (request.method !== operations.getWorkspaceFile.method) return methodNotAllowed()
    const { path } = parse(parseWorkspaceFileQuery, request.query)
    return withReplyAbort(reply, (signal) => workspace.getFile(request.params.id, path, signal))
  })

  app.all<IdParams<'searchWorkspace'>>(operations.searchWorkspace.url, async (request, reply) => {
    if (request.method !== operations.searchWorkspace.method) return methodNotAllowed()
    const { q, path, caseSensitive, regex, include, maxMatches } = parse(
      parseWorkspaceSearchQuery,
      request.query,
    )
    return withReplyAbort(reply, (signal) =>
      workspace.search(
        request.params.id,
        path,
        q,
        {
          ...(caseSensitive !== undefined ? { caseSensitive } : {}),
          ...(regex !== undefined ? { regex } : {}),
          ...(include !== undefined ? { include } : {}),
          ...(maxMatches !== undefined ? { maxMatches } : {}),
        },
        signal,
      ),
    )
  })

  app.all<IdParams<'getWorkspaceGitStatus'>>(
    operations.getWorkspaceGitStatus.url,
    async (request, reply) => {
      if (request.method !== operations.getWorkspaceGitStatus.method) return methodNotAllowed()
      return withReplyAbort(reply, (signal) => workspace.getGitStatus(request.params.id, signal))
    },
  )

  app.all<IdParams<'getWorkspaceGitDiff'>>(
    operations.getWorkspaceGitDiff.url,
    async (request, reply) => {
      if (request.method !== operations.getWorkspaceGitDiff.method) return methodNotAllowed()
      const { path, scope } = parse(parseWorkspaceGitDiffQuery, request.query)
      return withReplyAbort(reply, (signal) =>
        workspace.getGitDiff(request.params.id, path, scope, signal),
      )
    },
  )
}
