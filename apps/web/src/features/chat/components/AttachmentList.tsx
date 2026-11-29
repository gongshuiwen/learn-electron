import { File, X } from 'lucide-react'

export function AttachmentList({
  files,
  disabled = false,
  onRemove,
}: {
  files: readonly { name: string }[]
  disabled?: boolean
  onRemove?: (index: number) => void
}) {
  if (!files.length) return null
  return (
    <ul className="attachment-list" aria-label={onRemove ? '待发送附件' : '附件'}>
      {files.map(({ name }, index) => (
        <li key={`${index}:${name}`}>
          <File aria-hidden="true" />
          <span title={name}>{name}</span>
          {onRemove ? (
            <button
              type="button"
              aria-label={`移除 ${name}`}
              disabled={disabled}
              onClick={() => onRemove(index)}
            >
              <X aria-hidden="true" />
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
