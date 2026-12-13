import { useState } from 'react'
import { Check, Pencil, Play, Trash2, X } from 'lucide-react'
import type { PendingSteer } from '@/api'
import { Button } from '@/components'
import { ProcessSteerIcon } from './ProcessPrimitives'

export function ProcessPendingSteer({
  steers,
  onEdit,
  onWithdraw,
  onCommit,
}: {
  steers: readonly PendingSteer[]
  onEdit?: ((steerId: string, nextText: string) => Promise<boolean>) | undefined
  onWithdraw?: ((steerId: string) => Promise<boolean>) | undefined
  onCommit?: ((steerId?: string) => Promise<boolean>) | undefined
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  if (!steers.length) return null

  const startEdit = (item: PendingSteer) => {
    setEditingId(item.id)
    setEditingText(item.text)
  }

  const cancelEdit = () => {
    setEditingId(null)
    setEditingText('')
  }

  const saveEdit = async (steerId: string) => {
    const trimmed = editingText.trim()
    if (!trimmed || !onEdit) return
    setBusyId(steerId)
    try {
      const ok = await onEdit(steerId, trimmed)
      if (ok) cancelEdit()
    } finally {
      setBusyId(null)
    }
  }

  const handleWithdraw = async (steerId: string) => {
    if (!onWithdraw) return
    setBusyId(steerId)
    try {
      await onWithdraw(steerId)
      if (editingId === steerId) cancelEdit()
    } finally {
      setBusyId(null)
    }
  }

  const handleCommit = async (steerId?: string) => {
    if (!onCommit) return
    setBusyId(steerId ?? 'all')
    try {
      await onCommit(steerId)
      if (!steerId || editingId === steerId) cancelEdit()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <li
      data-slot="process-pending-steer"
      data-kind="steer"
      data-tone="active"
      className="process-node group/node relative grid min-w-0 grid-cols-[20px_minmax(0,1fr)] gap-x-2.5 py-[3px]"
    >
      <span
        className="relative z-(--z-base) mt-1 grid h-[18px] w-5 place-items-center rounded-full bg-primary-soft text-primary-text"
        aria-hidden="true"
      >
        <ProcessSteerIcon className="size-[13px] shrink-0" />
      </span>

      <div
        role="region"
        aria-label="待切入插话队列"
        className="mt-0.5 grid min-w-0 gap-1.5 rounded-lg border border-primary-text/28 bg-primary-soft/65 px-2.5 py-2 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-primary-text tabular-nums">
            <span>待切入插话{steers.length > 1 ? `（${steers.length} 条）` : ''}</span>
            <span className="font-normal text-muted-foreground">· 当前步骤完成后自动切入</span>
          </span>
          {onCommit ? (
            <Button
              variant="ghost"
              size="xs"
              className="h-6 shrink-0 rounded-md px-2 text-primary-text hover:bg-primary-soft hover:text-primary-text"
              disabled={busyId !== null}
              onClick={() => void handleCommit()}
            >
              <Play className="size-3 shrink-0" aria-hidden="true" />
              <span>{steers.length > 1 ? '全部立即切入' : '立即切入'}</span>
            </Button>
          ) : null}
        </div>

        <ul className="m-0 grid min-w-0 list-none gap-1 ps-0">
          {steers.map((item) => {
            const isEditing = editingId === item.id
            const itemBusy = busyId === item.id || busyId === 'all'
            return (
              <li
                key={item.id}
                data-slot="process-pending-steer-item"
                className="flex min-w-0 items-start justify-between gap-2 rounded-md border border-border/80 bg-card px-2 py-1.5"
              >
                {isEditing ? (
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="编辑待切入插话"
                      className="min-w-[140px] flex-1 rounded-sm border border-input bg-background px-2 py-1 text-xs text-foreground outline-none focus-visible:border-ring"
                      value={editingText}
                      disabled={itemBusy}
                      onChange={(event) => setEditingText(event.currentTarget.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          void saveEdit(item.id)
                        } else if (event.key === 'Escape') {
                          event.preventDefault()
                          cancelEdit()
                        }
                      }}
                    />
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label="保存插话编辑"
                        disabled={itemBusy || !editingText.trim()}
                        onClick={() => void saveEdit(item.id)}
                      >
                        <Check className="size-3.5 text-success" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label="取消编辑"
                        disabled={itemBusy}
                        onClick={cancelEdit}
                      >
                        <X className="size-3.5 text-muted-foreground" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 text-xs leading-[1.5] text-foreground wrap-anywhere">
                      {item.text}
                    </span>
                    <div className="flex shrink-0 items-center gap-0.5">
                      {steers.length > 1 && onCommit ? (
                        <Button
                          variant="ghost"
                          size="xs"
                          className="h-6 px-1.5 text-primary-text hover:text-primary-text"
                          disabled={busyId !== null}
                          onClick={() => void handleCommit(item.id)}
                        >
                          切入
                        </Button>
                      ) : null}
                      {onEdit ? (
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label="编辑排队插话"
                          title="编辑"
                          disabled={busyId !== null}
                          onClick={() => startEdit(item)}
                        >
                          <Pencil className="size-3 text-muted-foreground" aria-hidden="true" />
                        </Button>
                      ) : null}
                      {onWithdraw ? (
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label="撤回排队插话"
                          title="撤回"
                          disabled={busyId !== null}
                          onClick={() => void handleWithdraw(item.id)}
                        >
                          <Trash2
                            className="size-3 text-muted-foreground hover:text-destructive-text"
                            aria-hidden="true"
                          />
                        </Button>
                      ) : null}
                    </div>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </li>
  )
}
