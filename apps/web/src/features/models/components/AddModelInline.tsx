import { useEffect, useRef, useState } from 'react'
import { httpConstraints } from '@/api'
import { Button, InlineStatus, Input } from '@/components'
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
    try {
      await onAdd(value.trim())
      setValue('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '添加模型失败，请重试。')
    }
  }

  return (
    <form
      className="grid gap-1.5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void submit()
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
          disabled={busy}
          value={value}
          aria-invalid={Boolean(error)}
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
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? '添加中…' : '添加'}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
          取消
        </Button>
      </div>
      {error ? <InlineStatus kind="error">{error}</InlineStatus> : null}
    </form>
  )
}
