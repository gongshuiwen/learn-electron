import type { ExecutionMode, ModelRef, ThinkingLevel } from '@/api'
import { BUILTIN_PI_AGENT_ID, isValidAgentId, type AgentId } from '@/lib'
import { isExecutionMode } from '../state/execution-mode'
import type { DraftAttachment } from './attachments'

export interface DraftContents {
  text: string
  files: readonly DraftAttachment[]
  selection?: ModelRef | undefined
  thinkingLevel?: ThinkingLevel | undefined
  executionMode?: ExecutionMode | undefined
  mcpServerIds?: string[] | undefined
  /** undefined = 继承项目默认代理，builtin:pi / acp:<id> = 显式覆盖本草稿代理 */
  agentId?: AgentId | undefined
  sessionOptions?: Record<string, string> | undefined
  pendingRequestId?: string | undefined
}

export interface StoredDraft extends DraftContents {
  id: string
  scope: string
}

export const emptyDraft: DraftContents = { text: '', files: [] }

export function mergeDraftContents(
  target: DraftContents,
  incoming: Partial<DraftContents>,
): DraftContents {
  const text = [target.text, incoming.text].filter(Boolean).join('\n\n')
  const fileIds = new Set(target.files.map(({ id }) => id))
  return {
    text,
    files: [...target.files, ...(incoming.files ?? []).filter(({ id }) => !fileIds.has(id))],
    selection: incoming.selection ?? target.selection,
    thinkingLevel: incoming.thinkingLevel ?? target.thinkingLevel,
    executionMode: incoming.executionMode ?? target.executionMode,
    mcpServerIds:
      incoming.mcpServerIds !== undefined ? [...incoming.mcpServerIds] : target.mcpServerIds,
    agentId: 'agentId' in incoming ? incoming.agentId : target.agentId,
    sessionOptions: 'sessionOptions' in incoming ? incoming.sessionOptions : target.sessionOptions,
    pendingRequestId: undefined,
  }
}

export function draftScope(conversationId: string | null, projectId?: string): string {
  if (conversationId) return `conversation:${conversationId}`
  return projectId ? `project:${projectId}` : 'new'
}

export function draftConversation(scope: string): string | undefined {
  return scope.startsWith('conversation:') ? scope.slice('conversation:'.length) : undefined
}

export function draftProjectId(scope: string): string | undefined {
  return scope.startsWith('project:') ? scope.slice('project:'.length) : undefined
}

export function isNewDraftScope(scope: string): boolean {
  return scope === 'new' || scope.startsWith('project:')
}

export function hasDraftContent(draft: Pick<DraftContents, 'text' | 'files'>): boolean {
  return Boolean(draft.text.trim() || draft.files.length)
}

export function freshDraft(scope: string): StoredDraft {
  return { ...emptyDraft, id: crypto.randomUUID(), scope }
}

function normalizeIdList(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const unique: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue
    seen.add(item)
    unique.push(item)
  }
  return unique
}

function normalizeSessionOptions(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const entries: Array<[string, string]> = []
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (
      entries.length >= 16 ||
      !/^[A-Za-z0-9_.:-]{1,128}$/.test(key) ||
      /^(?:__proto__|constructor|prototype)$/i.test(key) ||
      typeof value !== 'string' ||
      !value.trim() ||
      value.length > 256
    ) {
      continue
    }
    entries.push([key, value])
  }
  return entries.length ? Object.fromEntries(entries) : undefined
}

function normalizeDraft(draft: StoredDraft): StoredDraft {
  const mcpServerIds = normalizeIdList(draft.mcpServerIds)
  const isProjectDraft = Boolean(draftProjectId(draft.scope))
  const agentId = isProjectDraft && isValidAgentId(draft.agentId) ? draft.agentId : undefined
  const sessionOptions =
    isProjectDraft && agentId !== BUILTIN_PI_AGENT_ID
      ? normalizeSessionOptions(draft.sessionOptions)
      : undefined
  return {
    id: draft.id,
    scope: draft.scope,
    text: draft.text ?? '',
    files: draft.files ?? [],
    ...(draft.selection ? { selection: draft.selection } : {}),
    ...(draft.thinkingLevel ? { thinkingLevel: draft.thinkingLevel } : {}),
    ...(isExecutionMode(draft.executionMode) ? { executionMode: draft.executionMode } : {}),
    ...(mcpServerIds !== undefined ? { mcpServerIds } : {}),
    ...(agentId !== undefined ? { agentId } : {}),
    ...(sessionOptions ? { sessionOptions } : {}),
    ...(draft.pendingRequestId ? { pendingRequestId: draft.pendingRequestId } : {}),
  }
}

const name = 'ashore.chat-drafts'
const records = 'drafts'
let database: Promise<IDBDatabase> | undefined

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('草稿存储无法访问'))
  })
}

function openDatabase(): Promise<IDBDatabase> {
  database ??= (async () => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(records, { keyPath: 'id' }).createIndex('scope', 'scope', {
        unique: true,
      })
    }
    const db = await result(request)
    db.onversionchange = () => {
      db.close()
      database = undefined
    }
    return db
  })().catch((error: unknown) => {
    database = undefined
    throw error
  })
  return database
}

async function transaction<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => Promise<T>,
  options?: IDBTransactionOptions,
): Promise<T> {
  const db = await openDatabase()
  const tx = db.transaction(records, mode, options)
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('草稿保存已中断'))
  })
  try {
    const [value] = await Promise.all([work(tx.objectStore(records)), done])
    return value
  } catch (error) {
    try {
      tx.abort()
    } catch {
      // The browser may have already aborted it.
    }
    throw error
  }
}

async function byId(store: IDBObjectStore, id: string): Promise<StoredDraft | undefined> {
  const found = (await result(store.get(id))) as StoredDraft | undefined
  return found ? normalizeDraft(found) : undefined
}

async function byScope(store: IDBObjectStore, scope: string): Promise<StoredDraft | undefined> {
  const found = (await result(store.index('scope').get(scope))) as StoredDraft | undefined
  return found ? normalizeDraft(found) : undefined
}

export const draftStorage = {
  listNewDrafts(): Promise<StoredDraft[]> {
    return transaction('readonly', async (store) => {
      const all = (await result(store.getAll())) as StoredDraft[]
      return all
        .filter((entry) => isNewDraftScope(entry.scope))
        .map(normalizeDraft)
        .filter(hasDraftContent)
    })
  },
  open(scope: string): Promise<StoredDraft> {
    return transaction('readwrite', async (store) => {
      const existing = await byScope(store, scope)
      if (existing) return existing
      const draft = freshDraft(scope)
      await result(store.add(draft))
      return draft
    })
  },
  restore(scope: string, incoming: Partial<DraftContents>) {
    return transaction('readwrite', async (store) => {
      const current = (await byScope(store, scope)) ?? freshDraft(scope)
      const saved = normalizeDraft({ ...current, ...mergeDraftContents(current, incoming) })
      await result(store.put(saved))
      return { current, saved }
    })
  },
  edit(
    id: string,
    change: Partial<DraftContents>,
    options?: IDBTransactionOptions,
  ): Promise<StoredDraft | undefined> {
    return transaction(
      'readwrite',
      async (store) => {
        const current = await byId(store, id)
        if (!current) return undefined
        const next = normalizeDraft({
          ...current,
          ...change,
          ...(draftConversation(current.scope)
            ? {
                selection: undefined,
                executionMode: undefined,
                mcpServerIds: undefined,
                agentId: undefined,
                sessionOptions: undefined,
              }
            : {}),
        })
        await result(store.put(next))
        return next
      },
      options,
    )
  },
  remove(id: string, scope?: string): Promise<void> {
    return transaction('readwrite', async (store) => {
      const current = await byId(store, id)
      if (current && (scope === undefined || current.scope === scope))
        await result(store.delete(id))
    })
  },
  removeConversation(conversationId: string): Promise<void> {
    return draftStorage.removeScopes([draftScope(conversationId)])
  },
  removeScopes(scopes: readonly string[]): Promise<void> {
    const unique = [...new Set(scopes.filter(Boolean))]
    if (!unique.length) return Promise.resolve()
    return transaction('readwrite', async (store) => {
      for (const scope of unique) {
        const draft = await byScope(store, scope)
        if (draft) await result(store.delete(draft.id))
      }
    })
  },
}
