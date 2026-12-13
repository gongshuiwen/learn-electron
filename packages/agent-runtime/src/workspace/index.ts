export {
  authorizeWorkspace,
  FILE_BYTES,
  isWorkspacePath,
  RESULT_BYTES,
  WorkspaceError,
  type FileWriteOutcome,
} from './guard.ts'
export { findFiles, type FindFilesOptions } from './find.ts'
export { listFiles, readFileLines, searchText, type SearchTextOptions } from './read.ts'
export {
  applyWorkspaceEdit,
  EDIT_SEGMENT_BYTES,
  MAX_EDITS_PER_CALL,
  prepareWorkspaceEdit,
  prepareWorkspaceEdits,
  type WorkspaceEditItem,
} from './edit.ts'
export { applyWorkspaceCreate, CREATE_CONFLICT, prepareWorkspaceCreate } from './create.ts'
export { applyWorkspaceDelete, DELETE_CONFLICT, prepareWorkspaceDelete } from './delete.ts'
export {
  inferWorkspaceLanguage,
  readWorkspaceFileContent,
  readWorkspaceTree,
  searchWorkspaceText,
  type WorkspaceFileEol,
  type WorkspaceFileResult,
  type WorkspaceSearchMatch,
  type WorkspaceSearchOptions,
  type WorkspaceSearchResult,
  type WorkspaceTreeEntry,
  type WorkspaceTreeResult,
} from './browse.ts'
export {
  readWorkspaceGitDiff,
  readWorkspaceGitStatus,
  type WorkspaceGitDiffResult,
  type WorkspaceGitDiffScope,
  type WorkspaceGitEntry,
  type WorkspaceGitFileStatus,
  type WorkspaceGitStatusResult,
  type WorkspaceGitUnavailableReason,
} from './git.ts'
export { buildCommandEnv, prepareWorkspaceCommand, runWorkspaceCommand } from './command.ts'
