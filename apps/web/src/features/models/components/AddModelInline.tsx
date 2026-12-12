import { useEffect, useRef, useState } from 'react'
import { httpConstraints } from '@/api'
import { BusyLabel, Button, InlineStatus, Input } from '@/components'
import { validateModelId } from '../connection-form'

export function AddModelInline({
  existingModels,
  busy,
  onAdd,
  onCancel,
}: {
  existingModels: readonly { id: string }[]
  busy: boolean
  onAdd: (modelId: string) => Promise<void>
  onCancel: () => void
}) {
  const [value, setValue] = useState('')
  const [adding, setAdding] = useState(false)
  const disabled = busy || adding
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  async function submit(): Promise<void> {
    const validation = validateModelId(value, existingModels)
    if (validation) {
      setError(validation)
      inputRef.current?.focus({ preventScroll: true })
      return
    }
    setError('')
    setAdding(true)
    try {
      await onAdd(value.trim())
      setValue('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '添加模型失败，请重试。')
    } finally {
      setAdding(false)
    }
  }

  return (
    <form
      className="grid gap-1.5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (!disabled) void submit()
      }}
    >
      <div className="flex items-center gap-1.5">
        <Input
          ref={inputRef}
          type="text"
          className="flex-1 font-mono"
          aria-label="新模型 ID"
          placeholder="输入模型 ID，如 gpt-4.1-2025-04-14"
          maxLength={httpConstraints.ModelRef.modelId['x-utf16-maxLength']}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={value}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'add-model-error' : undefined}
          onChange={(event) => {
            setValue(event.currentTarget.value)
            if (error) setError('')
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.stopPropagation()
              onCancel()
            }
          }}
        />
        <Button type="submit" size="sm" disabled={disabled} aria-busy={adding}>
          <BusyLabel busy={adding} idle="添加" pending="添加中…" />
        </Button>
        <Button variant="ghost" size="sm" disabled={disabled} onClick={onCancel}>
          取消
        </Button>
      </div>
      <div className="min-h-5">
        {error ? (
          <InlineStatus
            id="add-model-error"
            kind="error"
            className="text-xs leading-5 wrap-anywhere"
          >
            {error}
          </InlineStatus>
        ) : null}
      </div>
    </form>
  )
}
