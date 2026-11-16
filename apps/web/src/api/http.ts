import { ZodError, type ZodType } from 'zod'
import { API_PREFIX, API_VERSION } from '@learn-electron/contracts/http'
import { ApiError } from './generated/schemas'
import { platform } from '@/platform'

export const apiBase = `${platform.apiBaseUrl}${API_PREFIX}`
export class ProtocolError extends Error {}

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message)
  }
  get retryable(): boolean {
    return this.status === 408 || this.status === 429 || this.status >= 500
  }
}

export async function readRequestError(response: Response): Promise<ApiRequestError> {
  const parsed = await response
    .json()
    .then((value: unknown) => ApiError.safeParse(value))
    .catch(() => null)
  return new ApiRequestError(
    response.status,
    parsed?.success ? parsed.data.error.code : undefined,
    parsed?.success ? parsed.data.error.message : `请求失败（${response.status}）`,
  )
}

export async function httpFetch<T>(
  path: string,
  { schema, ...options }: RequestInit & { schema?: ZodType } = {},
): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, options)
  if (!response.ok) throw await readRequestError(response)
  if (!schema) {
    if (response.status !== 204) throw new ProtocolError('服务端响应格式不兼容，请刷新页面。')
    return undefined as T
  }
  try {
    return schema.parse((await response.json()) as unknown) as T
  } catch (cause) {
    if (options.signal?.aborted) throw cause
    throw new ProtocolError(
      cause instanceof SyntaxError
        ? '服务端响应不是有效 JSON，请刷新页面。'
        : cause instanceof ZodError &&
            cause.issues.some((issue) => issue.path.includes('apiVersion'))
          ? `服务端 API 版本不兼容，需要 v${String(API_VERSION)}，请同步升级前后端。`
          : '服务端响应格式不兼容，请刷新页面。',
      { cause },
    )
  }
}

export type ErrorType<_Body> = ApiRequestError | ProtocolError | TypeError
