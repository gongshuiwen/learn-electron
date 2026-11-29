import type { ModelRef, StartRunRequest, ThinkingLevel } from '@/api'
import type { DraftAttachment } from './attachments'

export interface DraftContents {
  text: string
  textVersion: string
  files: readonly DraftAttachment[]
  selection?: ModelRef | undefined
  thinkingLevel?: ThinkingLevel | undefined
}

export interface PendingSend {
  body: StartRunRequest
  textVersion: string
  attachmentIds: string[]
}

export interface SendReceipt {
  requestId: string
  conversationId: string
}

export interface StoredDraft extends DraftContents {
  id: string
  scope: string
  pending: PendingSend[]
  accepted?: SendReceipt | undefined
}

export const emptyDraft: DraftContents = { text: '', textVersion: '', files: [] }

export function mergeDraftContents(
  target: DraftContents,
  incoming: Partial<DraftContents>,
): DraftContents {
  const text = [target.text, incoming.text].filter(Boolean).join('\n\n')
  const textVersion =
    text === target.text
      ? target.textVersion
      : target.text
        ? crypto.randomUUID()
        : (incoming.textVersion ?? crypto.randomUUID())
  const fileIds = new Set(target.files.map(({ id }) => id))
  return {
    text,
    textVersion,
    files: [...target.files, ...(incoming.files ?? []).filter(({ id }) => !fileIds.has(id))],
    selection: incoming.selection ?? target.selection,
    thinkingLevel: incoming.thinkingLevel ?? target.thinkingLevel,
  }
}

export function draftScope(conversationId: string | null, projectId?: string): string {
  if (conversationId) return `conversation:${conversationId}`
  return projectId ? `project:${projectId}` : 'new'
}

export function draftConversation(scope: string): string | undefined {
  return scope.startsWith('conversation:') ? scope.slice('conversation:'.length) : undefined
}

export function freshDraft(scope: string): StoredDraft {
  return { ...emptyDraft, id: crypto.randomUUID(), scope, pending: [] }
}

const name = 'learn-electron.chat-drafts'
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
  const transaction = db.transaction(records, mode, options)
  const done = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('草稿保存已中断'))
  })
  try {
    const [value] = await Promise.all([work(transaction.objectStore(records)), done])
    return value
  } catch (error) {
    try {
      transaction.abort()
    } catch {
      // The browser may have already aborted it.
    }
    throw error
  }
}

async function byId(store: IDBObjectStore, id: string): Promise<StoredDraft | undefined> {
  return (await result(store.get(id))) as StoredDraft | undefined
}

async function byScope(store: IDBObjectStore, scope: string): Promise<StoredDraft | undefined> {
  return (await result(store.index('scope').get(scope))) as StoredDraft | undefined
}

function update(
  id: string,
  change: (current: StoredDraft) => StoredDraft,
  options?: IDBTransactionOptions,
): Promise<StoredDraft | undefined> {
  return transaction(
    'readwrite',
    async (store) => {
      const current = await byId(store, id)
      if (!current) return undefined
      const next = change(current)
      if (next !== current) await result(store.put(next))
      return next
    },
    options,
  )
}

export const draftStorage = {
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
      const saved = { ...current, ...mergeDraftContents(current, incoming) }
      await result(store.put(saved))
      return { current, saved }
    })
  },
  async unresolved(): Promise<StoredDraft[]> {
    return transaction('readonly', async (store) => {
      const drafts = (await result(store.getAll())) as StoredDraft[]
      return drafts.filter(({ pending, accepted }) => pending.length > 0 || accepted)
    })
  },
  edit(id: string, change: Partial<DraftContents>) {
    return update(id, (current) => ({
      ...current,
      ...change,
      ...(draftConversation(current.scope) ? { selection: undefined } : {}),
    }))
  },
  prepare(source: StoredDraft, pending: PendingSend) {
    return update(
      source.id,
      (current) => {
        if (current.scope !== source.scope || current.accepted) return current
        if (current.pending.some(({ body }) => body.requestId === pending.body.requestId))
          return current
        if (draftConversation(current.scope) && current.pending.length) return current
        return { ...current, pending: [...current.pending, pending] }
      },
      { durability: 'strict' },
    )
  },
  reject(source: StoredDraft, requestId: string) {
    return update(source.id, (current) =>
      current.scope !== source.scope || current.accepted?.requestId === requestId
        ? current
        : {
            ...current,
            pending: current.pending.filter(({ body }) => body.requestId !== requestId),
          },
    )
  },
  accept(source: StoredDraft, receipt: SendReceipt) {
    return update(source.id, (current) => {
      if (current.scope !== source.scope || current.accepted) return current
      const conversationId = draftConversation(current.scope)
      if (
        conversationId &&
        (conversationId !== receipt.conversationId ||
          !current.pending.some(({ body }) => body.requestId === receipt.requestId))
      )
        return current
      return { ...current, accepted: receipt }
    })
  },
  finish(source: StoredDraft, receipt: SendReceipt) {
    return transaction('readwrite', async (store) => {
      const current = await byId(store, source.id)
      const scope = draftScope(receipt.conversationId)
      if (current?.scope === scope && source.scope !== scope) return current
      if (!current || current.scope !== source.scope)
        return source.scope === scope ? undefined : byScope(store, scope)
      if (current.accepted?.requestId !== receipt.requestId) return current

      const sent = current.pending.find(({ body }) => body.requestId === receipt.requestId)
      const text = current.textVersion === sent?.textVersion ? '' : current.text
      const files = current.files.filter(({ id }) => !sent?.attachmentIds.includes(id))
      if (scope === source.scope) {
        const next = { ...current, text, files, pending: [], accepted: undefined }
        await result(store.put(next))
        return next
      }

      const destination = await byScope(store, scope)
      const remaining: StoredDraft = {
        ...current,
        scope,
        text,
        files,
        pending: [],
        accepted: undefined,
        selection: undefined,
      }
      // A different window can open this conversation before the first sender confirms.
      const next = destination
        ? { ...destination, ...mergeDraftContents(destination, remaining) }
        : remaining
      if (destination) await result(store.delete(current.id))
      await result(store.put(next))
      return next
    })
  },
  remove(id: string, scope?: string): Promise<void> {
    return transaction('readwrite', async (store) => {
      const current = await byId(store, id)
      if (current && (scope === undefined || current.scope === scope))
        await result(store.delete(id))
    })
  },
  removeConversation(conversationId: string): Promise<void> {
    return transaction('readwrite', async (store) => {
      const draft = await byScope(store, draftScope(conversationId))
      if (draft) await result(store.delete(draft.id))
    })
  },
}
