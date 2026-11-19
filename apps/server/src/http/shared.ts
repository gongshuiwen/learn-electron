import type { IncomingMessage } from 'node:http'
import { MAX_BODY_BYTES, type HttpPathParameters } from '../contracts/index.ts'
import { HttpError } from './errors.ts'

export type IdParams<K extends keyof HttpPathParameters> = { Params: HttpPathParameters[K] }

function bodyTooLarge(): HttpError {
  return new HttpError(413, 'body_too_large', '请求内容过大')
}

export async function readJson(
  request: IncomingMessage,
  largeBody?: { maxBytes: number; accepts: (value: unknown) => boolean },
): Promise<unknown> {
  if (!request.headers['content-type']?.startsWith('application/json'))
    throw new HttpError(415, 'unsupported_media_type', '请求须使用 application/json')
  const maxBytes = largeBody?.maxBytes ?? MAX_BODY_BYTES
  const data = await new Promise<Buffer>((resolve, reject) => {
    let bytes = 0
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => {
      if (bytes > maxBytes) return
      bytes += chunk.length
      if (bytes > maxBytes) {
        chunks.length = 0
        reject(bodyTooLarge())
      } else chunks.push(chunk)
    })
    request.once('end', () => {
      if (bytes <= maxBytes) resolve(Buffer.concat(chunks, bytes))
    })
    request.once('error', reject)
    request.once('aborted', () => reject(new HttpError(400, 'request_aborted', '请求已中断')))
  })
  const oversized = data.length > MAX_BODY_BYTES
  let body: unknown
  try {
    body = JSON.parse(data.toString('utf8'))
  } catch {
    throw oversized ? bodyTooLarge() : new HttpError(400, 'invalid_json', 'JSON 格式无效')
  }
  if (oversized && !largeBody?.accepts(body)) throw bodyTooLarge()
  return body
}

export function parse<T>(parser: (value: unknown) => T, value: unknown): T {
  try {
    return parser(value)
  } catch (error) {
    throw new HttpError(400, 'invalid_request', error instanceof Error ? error.message : '请求无效')
  }
}

export function methodNotAllowed(): never {
  throw new HttpError(405, 'method_not_allowed', '不支持的请求方法')
}
