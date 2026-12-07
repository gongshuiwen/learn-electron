import { ATTACHMENT_LIMITS, AttachmentMimeType, httpConstraints, type RunAttachment } from '@/api'

const textExtensions = ['.txt', '.md', '.markdown', '.csv', '.json', '.log']
const imageExtensions: Record<string, AttachmentMimeType | undefined> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
}
export const attachmentAccept = [
  ...textExtensions,
  ...Object.keys(imageExtensions),
  ...AttachmentMimeType.options,
].join(',')

export interface DraftAttachment {
  id: string
  file: File
  mimeType: AttachmentMimeType
}

export interface NewAttachmentOptions {
  deduplicate?: 'skip' | 'rename' | undefined
}

const genericImageName = /^(?:image|blob)(?:\.(?:png|jpe?g))?$/i

function defaultExtension(mimeType: AttachmentMimeType): string {
  if (mimeType === 'image/jpeg') return '.jpg'
  if (mimeType === 'image/png') return '.png'
  return '.txt'
}

function splitName(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return { base: name, ext: '' }
  return { base: name.slice(0, dot), ext: name.slice(dot) }
}

function clampAttachmentName(base: string, suffix: string, ext: string): string {
  const maxLength = httpConstraints.RunAttachment.name['x-utf16-maxLength']
  const budget = Math.max(1, maxLength - suffix.length - ext.length)
  return `${base.slice(0, budget)}${suffix}${ext}`
}

function uniqueAttachmentName(
  rawName: string,
  mimeType: AttachmentMimeType,
  existing: ReadonlySet<string>,
): string {
  const trimmed = rawName.trim()
  const genericImage = mimeType !== 'text/plain' && (!trimmed || genericImageName.test(trimmed))
  const candidate = genericImage
    ? `截图${defaultExtension(mimeType)}`
    : trimmed || `附件${defaultExtension(mimeType)}`
  if (!genericImage && !existing.has(candidate)) return candidate
  const { base, ext } = splitName(candidate)
  let index = genericImage ? 1 : 2
  let next = clampAttachmentName(base, `-${index}`, ext)
  while (existing.has(next)) {
    index += 1
    next = clampAttachmentName(base, `-${index}`, ext)
  }
  return next
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function attachmentExtensionBadge(name: string, mimeType?: AttachmentMimeType): string {
  const dot = name.lastIndexOf('.')
  if (dot > 0 && dot < name.length - 1) {
    const raw = name
      .slice(dot + 1)
      .replace(/[^a-z0-9]/giu, '')
      .toUpperCase()
    if (raw === 'MARKDOWN') return 'MD'
    if (raw) return raw.slice(0, 4)
  }
  if (mimeType === 'image/png') return 'PNG'
  if (mimeType === 'image/jpeg') return 'JPG'
  return 'TXT'
}

export function newAttachments(
  current: readonly DraftAttachment[],
  files: Iterable<File> | ArrayLike<File>,
  options?: NewAttachmentOptions,
): DraftAttachment[] {
  const added: DraftAttachment[] = []
  const names = new Set(current.map(({ file }) => file.name))
  let total = current.reduce((bytes, { file }) => bytes + file.size, 0)
  const limit = httpConstraints.StartRunRequest.attachments.maxItems
  const deduplicate = options?.deduplicate ?? 'skip'

  for (const incoming of Array.from(files)) {
    const extension = incoming.name.includes('.')
      ? incoming.name.slice(incoming.name.lastIndexOf('.')).toLowerCase()
      : ''
    const type = AttachmentMimeType.safeParse(incoming.type).data
    const mimeType =
      type && type !== 'text/plain'
        ? type
        : (imageExtensions[extension] ??
          type ??
          (textExtensions.includes(extension) ? 'text/plain' : undefined))
    if (!mimeType) throw new Error('请选择 UTF-8 文本、PNG 或 JPEG 文件。')

    let file = incoming
    if (deduplicate === 'rename') {
      const targetName = uniqueAttachmentName(incoming.name, mimeType, names)
      if (targetName !== incoming.name) {
        file = new File([incoming], targetName, {
          type: incoming.type || mimeType,
          lastModified: incoming.lastModified,
        })
      }
    } else if (names.has(incoming.name)) {
      continue
    }

    if (current.length + added.length >= limit) throw new Error(`最多添加 ${limit} 个附件。`)
    if (!file.size) throw new Error(`附件 ${file.name} 为空。`)
    if (mimeType === 'text/plain' && file.size > ATTACHMENT_LIMITS.textBytes)
      throw new Error(`单个文本附件不能超过 ${ATTACHMENT_LIMITS.textBytes / 1024} KiB。`)
    total += file.size
    if (total > ATTACHMENT_LIMITS.totalBytes)
      throw new Error(`附件总大小不能超过 ${ATTACHMENT_LIMITS.totalBytes / 1024 ** 2} MiB。`)
    names.add(file.name)
    added.push({ id: crypto.randomUUID(), file, mimeType })
  }
  return added
}

export function encodeAttachment({ file, mimeType }: DraftAttachment): Promise<RunAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    const fail = () => reject(new Error(`无法读取附件 ${file.name}，请移除后重新添加。`))
    reader.onerror = fail
    reader.onabort = fail
    reader.onload = () => {
      const result = reader.result
      if (typeof result !== 'string') return fail()
      resolve({ name: file.name, mimeType, data: result.slice(result.indexOf(',') + 1) })
    }
    reader.readAsDataURL(file)
  })
}
