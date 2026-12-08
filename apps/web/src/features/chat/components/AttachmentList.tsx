import { useEffect, useState } from 'react'
import { Image as ImageIcon, X } from 'lucide-react'
import type { AttachmentMimeType } from '@/api'
import { attachmentExtensionBadge, formatAttachmentSize } from '../storage/attachments'

export interface AttachmentListItem {
  id?: string | undefined
  name: string
  size?: number | undefined
  mimeType?: AttachmentMimeType | undefined
  file?: File | undefined
}

function DraftImageThumb({ file }: { file: File }) {
  const [preview, setPreview] = useState<{ file: File; src: string | null } | null>(null)

  useEffect(() => {
    let active = true
    const reader = new FileReader()
    reader.onload = () => {
      if (active)
        setPreview({ file, src: typeof reader.result === 'string' ? reader.result : null })
    }
    reader.onerror = () => {
      if (active) setPreview({ file, src: null })
    }
    // Use data: URI instead of blob: URL to stay within strict `img-src 'self' data:` CSP.
    reader.readAsDataURL(file)
    return () => {
      active = false
      if (reader.readyState === FileReader.LOADING) reader.abort()
    }
  }, [file])

  const src = preview?.file === file ? preview.src : null
  if (!src) return <ImageIcon className="attachment-thumb-icon" aria-hidden="true" />
  return (
    <img
      src={src}
      alt=""
      className="attachment-thumb-img"
      onError={() => setPreview({ file, src: null })}
    />
  )
}

export function AttachmentList({
  files,
  disabled = false,
  imagesUnsupported = false,
  onRemove,
}: {
  files: readonly AttachmentListItem[]
  disabled?: boolean
  imagesUnsupported?: boolean
  onRemove?: (index: number) => void
}) {
  if (!files.length) return null

  const isDraft = Boolean(onRemove)

  return (
    <ul
      className={isDraft ? 'attachment-list scroll-fade-x' : 'attachment-list'}
      data-variant={isDraft ? 'draft' : 'sent'}
      aria-label={isDraft ? '待发送附件' : '附件'}
    >
      {files.map((item, index) => {
        const isImage = Boolean(item.mimeType && item.mimeType !== 'text/plain')
        const incompatible = isDraft && imagesUnsupported && isImage
        const subText = incompatible
          ? '不支持图片'
          : typeof item.size === 'number'
            ? formatAttachmentSize(item.size)
            : isDraft
              ? attachmentExtensionBadge(item.name, item.mimeType)
              : undefined

        return (
          <li
            key={item.id ?? `${index}:${item.name}`}
            className="attachment-chip"
            data-incompatible={incompatible || undefined}
          >
            <span
              className="attachment-thumb"
              data-kind={isImage ? 'image' : 'file'}
              aria-hidden="true"
            >
              {isDraft && isImage && item.file ? (
                <DraftImageThumb file={item.file} />
              ) : !isDraft && isImage ? (
                <ImageIcon className="attachment-thumb-icon" aria-hidden="true" />
              ) : (
                <span className="attachment-thumb-ext">
                  {attachmentExtensionBadge(item.name, item.mimeType)}
                </span>
              )}
            </span>
            <span className="attachment-meta">
              <span className="attachment-name" title={item.name}>
                {item.name}
              </span>
              {subText ? <span className="attachment-sub">{subText}</span> : null}
            </span>
            {onRemove ? (
              <button
                type="button"
                aria-label={`移除 ${item.name}`}
                disabled={disabled}
                onClick={() => onRemove(index)}
              >
                <X aria-hidden="true" />
              </button>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
