import { FileIcon, FolderIcon } from '@react-symbols/icons/utils'
import { cn } from '@/lib'

function extractBaseName(path: string): string {
  const trimmed = path.replace(/[/\\]+$/u, '')
  if (!trimmed || trimmed === '.') return ''
  const parts = trimmed.split(/[/\\]/u).filter(Boolean)
  return parts.at(-1) ?? trimmed
}

export function FileTypeIcon({
  path,
  isFolder = false,
  className,
}: {
  path?: string | undefined
  isFolder?: boolean | undefined
  className?: string | undefined
}) {
  const raw = path ?? ''
  const treatAsFolder = isFolder || raw === '.' || /[/\\]$/u.test(raw)
  const name = extractBaseName(raw)

  if (treatAsFolder) {
    return (
      <FolderIcon
        folderName={name.toLowerCase()}
        className={cn('size-[15px] shrink-0', className)}
        aria-hidden="true"
        focusable="false"
      />
    )
  }

  return (
    <FileIcon
      fileName={name || 'file'}
      autoAssign
      className={cn('size-[15px] shrink-0', className)}
      aria-hidden="true"
      focusable="false"
    />
  )
}
