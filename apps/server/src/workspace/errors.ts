export type WorkspaceServiceErrorCode =
  | 'workspace_path_invalid'
  | 'workspace_file_not_found'
  | 'workspace_file_too_large'
  | 'workspace_unavailable'

export class WorkspaceServiceError extends Error {
  constructor(
    readonly code: WorkspaceServiceErrorCode,
    message: string,
  ) {
    super(message)
  }
}
