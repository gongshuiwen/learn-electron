import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import {
  BUILTIN_PI_AGENT_ID,
  isAgentId,
  isExecutionMode,
  toAcpAgentId,
} from '@ashore/agent-runtime'
import {
  schemaValidators,
  type ExecutionMode,
  type Project,
  type UpdateProjectRequest,
} from '../../contracts/index.ts'
import { ChatError } from '../errors.ts'
import { parseStoredIdList, serializeIdList, type Row } from './mappers.ts'

const columns =
  'id, workspace_root, display_name, short_name, color, mcp_server_ids, execution_mode, default_agent_id'

function mapProject(row: Row): Project {
  const workspaceName = basename(String(row.workspace_root))
  const mcpServerIds = parseStoredIdList(row.mcp_server_ids)
  return {
    id: String(row.id),
    name: typeof row.display_name === 'string' ? row.display_name : workspaceName,
    workspaceName,
    ...(schemaValidators.ProjectShortName(row.short_name) ? { shortName: row.short_name } : {}),
    ...(schemaValidators.ProjectColor(row.color) ? { color: row.color } : {}),
    ...(typeof row.execution_mode === 'string' && isExecutionMode(row.execution_mode)
      ? { executionMode: row.execution_mode }
      : {}),
    ...(mcpServerIds ? { mcpServerIds } : {}),
    ...(isAgentId(row.default_agent_id) && row.default_agent_id !== BUILTIN_PI_AGENT_ID
      ? { defaultAgentId: row.default_agent_id }
      : {}),
  }
}

export function listProjects(db: DatabaseSync): Project[] {
  return db.prepare(`SELECT ${columns} FROM projects ORDER BY rowid DESC`).all().map(mapProject)
}

export function projectAtRoot(db: DatabaseSync, workspaceRoot: string): Project | undefined {
  const row = db
    .prepare(`SELECT ${columns} FROM projects WHERE workspace_root = ?`)
    .get(workspaceRoot)
  return row ? mapProject(row) : undefined
}

export function createProject(db: DatabaseSync, workspaceRoot: string, name?: string) {
  const inserted = db
    .prepare(
      `INSERT INTO projects (id, workspace_root, display_name) VALUES (?, ?, ?)
       ON CONFLICT(workspace_root) DO NOTHING RETURNING ${columns}`,
    )
    .get(randomUUID(), workspaceRoot, name ?? null)
  if (inserted) return { project: mapProject(inserted), created: true }
  return { project: projectAtRoot(db, workspaceRoot)!, created: false }
}

export function projectRoot(db: DatabaseSync, id: string): string {
  const row = db.prepare('SELECT workspace_root FROM projects WHERE id = ?').get(id)
  if (!row) throw new ChatError('project_not_found', '项目不存在')
  return String(row.workspace_root)
}

export function projectDefaultMcpServerIds(db: DatabaseSync, id: string): string[] {
  const row = db.prepare('SELECT mcp_server_ids FROM projects WHERE id = ?').get(id)
  if (!row) throw new ChatError('project_not_found', '项目不存在')
  return parseStoredIdList(row.mcp_server_ids) ?? []
}

export function projectDefaultExecutionMode(
  db: DatabaseSync,
  id: string,
): ExecutionMode | undefined {
  const row = db.prepare('SELECT execution_mode FROM projects WHERE id = ?').get(id)
  if (!row) throw new ChatError('project_not_found', '项目不存在')
  return typeof row.execution_mode === 'string' && isExecutionMode(row.execution_mode)
    ? row.execution_mode
    : undefined
}

export function updateProject(
  db: DatabaseSync,
  id: string,
  { name, shortName, color, executionMode, mcpServerIds, defaultAgentId }: UpdateProjectRequest,
): Project {
  const normalizedDefaultAgent =
    defaultAgentId === undefined
      ? undefined
      : defaultAgentId === null || defaultAgentId === BUILTIN_PI_AGENT_ID
        ? null
        : defaultAgentId
  const row = db
    .prepare(
      `UPDATE projects SET display_name = COALESCE(?, display_name),
       short_name = CASE WHEN ? THEN ? ELSE short_name END,
       color = CASE WHEN ? THEN ? ELSE color END,
       execution_mode = CASE WHEN ? THEN ? ELSE execution_mode END,
       mcp_server_ids = CASE WHEN ? THEN ? ELSE mcp_server_ids END,
       default_agent_id = CASE WHEN ? THEN ? ELSE default_agent_id END
       WHERE id = ? RETURNING ${columns}`,
    )
    .get(
      name ?? null,
      Number(shortName !== undefined),
      shortName ?? null,
      Number(color !== undefined),
      color ?? null,
      Number(executionMode !== undefined),
      executionMode ?? null,
      Number(mcpServerIds !== undefined),
      mcpServerIds !== undefined ? serializeIdList(mcpServerIds) : null,
      Number(normalizedDefaultAgent !== undefined),
      normalizedDefaultAgent ?? null,
      id,
    )
  if (!row) throw new ChatError('project_not_found', '项目不存在')
  return mapProject(row)
}

export function removeAcpProfileFromProjects(db: DatabaseSync, profileId: string): void {
  db.prepare('UPDATE projects SET default_agent_id = NULL WHERE default_agent_id = ?').run(
    toAcpAgentId(profileId),
  )
}

export function projectConversationIds(db: DatabaseSync, id: string): string[] {
  const row = db.prepare('SELECT 1 FROM projects WHERE id = ?').get(id)
  if (!row) throw new ChatError('project_not_found', '项目不存在')
  return db
    .prepare('SELECT id FROM conversations WHERE project_id = ? ORDER BY rowid')
    .all(id)
    .map((entry) => String(entry.id))
}

export function projectHasActiveRun(db: DatabaseSync, id: string): boolean {
  return Boolean(
    db
      .prepare(
        `SELECT 1 FROM runs
         JOIN conversations ON conversations.id = runs.conversation_id
         WHERE conversations.project_id = ? AND runs.status IN ('running', 'cancelling')
         LIMIT 1`,
      )
      .get(id),
  )
}

export function deleteProject(db: DatabaseSync, id: string): void {
  const { changes } = db.prepare('DELETE FROM projects WHERE id = ?').run(id)
  if (!changes) throw new ChatError('project_not_found', '项目不存在')
}
