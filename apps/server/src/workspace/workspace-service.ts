import {
  readWorkspaceFileContent,
  readWorkspaceGitDiff,
  readWorkspaceGitStatus,
  readWorkspaceTree,
  searchWorkspaceText,
  WorkspaceError,
  type WorkspaceGitDiffScope,
  type WorkspaceSearchOptions,
} from '@ashore/agent-runtime'
import type {
  WorkspaceFileResponse,
  WorkspaceGitDiffResponse,
  WorkspaceGitStatusResponse,
  WorkspaceSearchResponse,
  WorkspaceTreeResponse,
} from '../contracts/index.ts'
import { WorkspaceServiceError } from './errors.ts'

export interface ProjectWorkspaceResolver {
  resolveAuthorizedRoot: (projectId: string) => Promise<string>
}

function mapWorkspaceFailure(error: unknown): never {
  if (error instanceof WorkspaceServiceError) throw error
  if (error instanceof Error && error.name === 'AbortError') throw error
  if (error instanceof WorkspaceError) {
    if (error.message.includes('256 KiB')) {
      throw new WorkspaceServiceError('workspace_file_too_large', error.message)
    }
    if (error.message.includes('已失效') || error.message.includes('不是可用的 Git 仓库')) {
      throw new WorkspaceServiceError('workspace_unavailable', error.message)
    }
    throw new WorkspaceServiceError('workspace_path_invalid', error.message)
  }
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    throw new WorkspaceServiceError('workspace_file_not_found', '目标文件或目录不存在')
  }
  if (code === 'EACCES' || code === 'EPERM') {
    throw new WorkspaceServiceError('workspace_unavailable', '没有权限读取目标文件或目录')
  }
  throw error
}

export class WorkspaceService {
  constructor(private readonly resolver: ProjectWorkspaceResolver) {}

  private async run<T>(projectId: string, action: (root: string) => Promise<T>): Promise<T> {
    const root = await this.resolver.resolveAuthorizedRoot(projectId)
    try {
      return await action(root)
    } catch (error) {
      mapWorkspaceFailure(error)
    }
  }

  getTree(
    projectId: string,
    path: string,
    includeIgnored: boolean,
    signal: AbortSignal,
  ): Promise<WorkspaceTreeResponse> {
    return this.run(projectId, (root) => readWorkspaceTree(root, path, signal, { includeIgnored }))
  }

  getFile(projectId: string, path: string, signal: AbortSignal): Promise<WorkspaceFileResponse> {
    return this.run(projectId, (root) => readWorkspaceFileContent(root, path, signal))
  }

  search(
    projectId: string,
    path: string,
    query: string,
    options: WorkspaceSearchOptions,
    signal: AbortSignal,
  ): Promise<WorkspaceSearchResponse> {
    return this.run(projectId, (root) => searchWorkspaceText(root, path, query, signal, options))
  }

  getGitStatus(projectId: string, signal: AbortSignal): Promise<WorkspaceGitStatusResponse> {
    return this.run(projectId, (root) => readWorkspaceGitStatus(root, signal))
  }

  getGitDiff(
    projectId: string,
    path: string,
    scope: WorkspaceGitDiffScope,
    signal: AbortSignal,
  ): Promise<WorkspaceGitDiffResponse> {
    return this.run(projectId, (root) => readWorkspaceGitDiff(root, path, scope, signal))
  }
}
