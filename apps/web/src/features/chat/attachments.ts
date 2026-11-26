import { ATTACHMENT_LIMITS, httpConstraints } from '@/api/generated/metadata'
import { AttachmentMimeType, type RunAttachment } from '@/api/generated/schemas'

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

export function newAttachments(
  current: readonly DraftAttachment[],
  files: FileList,
): DraftAttachment[] {
  const added: DraftAttachment[] = []
  const names = new Set(current.map(({ file }) => file.name))
  let total = current.reduce((bytes, { file }) => bytes + file.size, 0)
  const limit = httpConstraints.StartRunRequest.attachments.maxItems
  for (const file of files) {
    if (names.has(file.name)) continue
    const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
    const type = AttachmentMimeType.safeParse(file.type).data
    const mimeType =
      type && type !== 'text/plain'
        ? type
        : (imageExtensions[extension] ??
          type ??
          (textExtensions.includes(extension) ? 'text/plain' : undefined))
    if (!mimeType) throw new Error('请选择 UTF-8 文本、PNG 或 JPEG 文件。')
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
