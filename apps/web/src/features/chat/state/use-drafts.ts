import { useCallback, useEffect, useRef, useState } from 'react'
import {
  draftStorage,
  freshDraft,
  mergeDraftContents,
  type DraftContents,
  type StoredDraft,
} from '../storage/draft-storage'

interface EditBuffer {
  needsOpen?: boolean
  changes?: Partial<DraftContents> | undefined
  writing?: Partial<DraftContents> | undefined
  task?: Promise<string> | undefined
}

const storageFailure = '草稿无法保存，当前输入仍保留在此页面。'

export function useDrafts(scope: string) {
  const cache = useRef(new Map<string, StoredDraft>())
  const buffers = useRef(new Map<string, EditBuffer>())
  const recoveredIds = useRef(new Map<string, string>())
  const [active, setActive] = useState(() => new Map<string, StoredDraft>())
  const draft = active.get(scope)
  const ready = Boolean(draft)
  const [error, setError] = useState<string | null>(null)

  const publish = useCallback((draft: StoredDraft, previous?: StoredDraft) => {
    const next = new Map(cache.current)
    for (const [scope, entry] of next) {
      if (scope !== draft.scope && (entry.id === draft.id || entry.id === previous?.id))
        next.delete(scope)
    }
    const edits = buffers.current.get(draft.id)
    const merged = { ...draft, ...edits?.writing, ...edits?.changes }
    next.set(draft.scope, merged)
    cache.current = next
    setActive(next)
    return merged
  }, [])

  const forget = useCallback((scope: string, id?: string) => {
    const current = cache.current.get(scope)
    if (!current || (id && current.id !== id)) return
    const next = new Map(cache.current)
    next.delete(scope)
    cache.current = next
    setActive(next)
  }, [])

  const flush = useCallback(
    (draft: StoredDraft): Promise<string> => {
      let id = recoveredIds.current.get(draft.id) ?? draft.id
      const buffer = buffers.current.get(id)
      if (!buffer) return Promise.resolve(id)
      buffer.task ??= (async () => {
        // While a write is in flight, keep only the latest edits to each input field.
        while (buffer.needsOpen || buffer.changes) {
          const change = buffer.changes ?? {}
          buffer.changes = undefined
          buffer.writing = change
          try {
            let saved: StoredDraft | undefined
            if (buffer.needsOpen) {
              const restored = await draftStorage.restore(draft.scope, change)
              saved = restored.saved
              // Later edits and sends can still hold the temporary draft ID.
              recoveredIds.current.set(id, saved.id)
              buffers.current.delete(id)
              id = saved.id
              buffers.current.set(id, buffer)
              buffer.needsOpen = false
              if (buffer.changes) {
                const latest = Object.assign({}, change, buffer.changes)
                buffer.changes = mergeDraftContents(restored.current, latest)
              }
            } else {
              saved = await draftStorage.edit(id, change)
            }
            if (!saved) throw new Error(storageFailure)
            buffer.writing = undefined
            publish(saved)
          } catch (error) {
            buffer.changes = Object.assign({}, change, buffer.changes)
            throw error
          } finally {
            buffer.writing = undefined
          }
        }
        buffers.current.delete(id)
        setError(null)
        return id
      })()
        .catch(() => {
          setError(storageFailure)
          throw new Error(storageFailure)
        })
        .finally(() => {
          buffer.task = undefined
        })
      return buffer.task
    },
    [publish],
  )

  const load = useCallback(
    (scope: string, refresh = false) => {
      const existing = cache.current.get(scope)
      if (existing && !refresh) return Promise.resolve(existing)
      if (existing && buffers.current.get(existing.id)?.needsOpen) {
        const current = () => cache.current.get(scope) ?? existing
        return flush(existing).then(current, current)
      }
      return draftStorage.open(scope).then(publish, () => {
        setError(storageFailure)
        const current = cache.current.get(scope)
        if (current) return current
        const temporary = freshDraft(scope)
        buffers.current.set(temporary.id, { needsOpen: true })
        return publish(temporary)
      })
    },
    [flush, publish],
  )

  useEffect(() => {
    let alive = true
    void draftStorage
      .listNewDrafts()
      .then((entries) => {
        if (!alive || !entries.length) return
        const next = new Map(cache.current)
        let changed = false
        for (const entry of entries) {
          if (!next.has(entry.scope)) {
            next.set(entry.scope, entry)
            changed = true
          }
        }
        if (changed) {
          cache.current = next
          setActive(next)
        }
      })
      .catch(() => {
        // Storage failures for the active scope are surfaced by load(scope).
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    void load(scope)
  }, [scope, load, ready])

  const edit = useCallback(
    (draft: StoredDraft, change: Partial<DraftContents>): void => {
      const id = recoveredIds.current.get(draft.id) ?? draft.id
      const buffer = buffers.current.get(id) ?? {}
      buffer.changes = { ...buffer.changes, ...change }
      buffers.current.set(id, buffer)
      publish(cache.current.get(draft.scope) ?? draft)
      void flush(draft).catch(() => undefined)
    },
    [flush, publish],
  )

  const purge = useCallback(async (targetScopes: readonly string[]): Promise<boolean> => {
    const unique = [...new Set(targetScopes.filter(Boolean))]
    if (!unique.length) return true
    const tasks: Promise<unknown>[] = []
    for (const targetScope of unique) {
      const current = cache.current.get(targetScope)
      if (!current) continue
      const id = recoveredIds.current.get(current.id) ?? current.id
      const buffer = buffers.current.get(id)
      if (buffer) {
        buffer.changes = undefined
        if (buffer.task) tasks.push(buffer.task.catch(() => undefined))
      }
    }
    if (tasks.length) await Promise.all(tasks)
    const next = new Map(cache.current)
    let changed = false
    for (const targetScope of unique) {
      const current = next.get(targetScope)
      if (!current) continue
      const resolvedId = recoveredIds.current.get(current.id) ?? current.id
      buffers.current.delete(current.id)
      buffers.current.delete(resolvedId)
      recoveredIds.current.delete(current.id)
      next.delete(targetScope)
      changed = true
    }
    if (changed) {
      cache.current = next
      setActive(next)
    }
    return draftStorage.removeScopes(unique).then(
      () => true,
      () => false,
    )
  }, [])

  const discard = useCallback(
    async (targetScope: string): Promise<void> => {
      const current = cache.current.get(targetScope)
      if (!current) return
      if (targetScope === scope) {
        edit(current, { text: '', files: [], pendingRequestId: undefined })
        return
      }
      await purge([targetScope])
    },
    [edit, purge, scope],
  )

  return {
    draft,
    all: active,
    error,
    get: (scope: string) => cache.current.get(scope),
    load,
    edit,
    discard,
    purge,
    flush,
    publish,
    forget,
  }
}

export type DraftsController = ReturnType<typeof useDrafts>
