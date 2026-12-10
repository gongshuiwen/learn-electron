import { useEffect, useState } from 'react'
import { Image as ImageIcon, X } from 'lucide-react'
import type { AttachmentMimeType } from '@/api'
import { cn } from '@/lib'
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
  if (!src) return <ImageIcon className="size-4 text-muted-foreground" aria-hidden="true" />
  return (
    <img
      src={src}
      alt=""
      className="block size-full object-cover"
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
      className={
        isDraft
          ? 'attachment-list thin-scroll scroll-fade-x flex min-w-0 flex-1 snap-x snap-proximity flex-nowrap gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain px-(--composer-text-inset) py-0.5'
          : 'attachment-list flex min-w-0 flex-wrap gap-1.5'
      }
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
            className={cn(
              'attachment-chip group inline-flex shrink-0 snap-start items-center border border-border text-foreground transition-[border-color,background-color] duration-100 hover:border-input',
              isDraft
                ? 'h-9 max-w-[224px] gap-2 rounded-full bg-muted py-[3px] ps-1 pe-2 data-[incompatible=true]:border-destructive-border data-[incompatible=true]:bg-destructive-soft'
                : 'h-auto min-h-8 max-w-[240px] gap-1.5 rounded-md bg-card py-0.5 ps-1 pe-2',
            )}
            data-incompatible={incompatible || undefined}
          >
            <span
              data-slot="attachment-thumb"
              className={cn(
                'grid shrink-0 place-items-center overflow-hidden border border-border',
                isDraft ? 'size-7 rounded-full bg-accent' : 'size-6 rounded-md bg-muted',
              )}
              data-kind={isImage ? 'image' : 'file'}
              aria-hidden="true"
            >
              {isDraft && isImage && item.file ? (
                <DraftImageThumb file={item.file} />
              ) : !isDraft && isImage ? (
                <ImageIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
              ) : (
                <span className="font-mono text-[10px] leading-none font-semibold tracking-[0.02em] text-muted-foreground select-none">
                  {attachmentExtensionBadge(item.name, item.mimeType)}
                </span>
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-px leading-[1.2]">
              <span
                data-slot="attachment-name"
                className={cn(
                  'min-w-0 truncate text-xs font-medium text-foreground',
                  !isDraft && 'leading-[1.25]',
                )}
                title={item.name}
              >
                {item.name}
              </span>
              {subText ? (
                <span
                  className={cn(
                    'text-xs whitespace-nowrap text-muted-foreground tabular-nums group-data-[incompatible=true]:font-medium group-data-[incompatible=true]:text-destructive-text',
                    !isDraft && 'leading-[1.25]',
                  )}
                >
                  {subText}
                </span>
              ) : null}
            </span>
            {onRemove ? (
              <button
                type="button"
                className="grid size-[22px] shrink-0 place-items-center rounded-full text-muted-foreground opacity-65 transition-[opacity,background-color,color] duration-100 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-accent hover:text-foreground focus-visible:outline-offset-[-2px] disabled:opacity-40 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:transform-none [@media(hover:none)]:opacity-100 [&_svg]:size-3.5 [&_svg]:shrink-0"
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
