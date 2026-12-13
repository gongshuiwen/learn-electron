import { timingSafeEqual } from 'node:crypto'
import { METHODS, type IncomingMessage } from 'node:http'
import Fastify, { type FastifyInstance } from 'fastify'
import { AcpRuntimeError, ModelError } from '@ashore/agent-runtime'
import { AcpServiceError, type AcpService, type AcpServiceErrorCode } from '../acp/index.ts'
import { ChatError, type ChatErrorCode, type ChatService } from '../chat/index.ts'
import { API_PREFIX, type ApiError } from '../contracts/index.ts'
import { McpServiceError, type McpService, type McpServiceErrorCode } from '../mcp/index.ts'
import {
  ModelServiceError,
  type ModelService,
  type ModelServiceErrorCode,
} from '../models/index.ts'
import type { ChatGPTProvider } from '../providers/chatgpt/index.ts'
import {
  WorkspaceServiceError,
  type WorkspaceService,
  type WorkspaceServiceErrorCode,
} from '../workspace/index.ts'
import { HttpError } from './errors.ts'
import { registerAcpRoutes } from './routes/acp.ts'
import { registerChatRoutes } from './routes/chat.ts'
import { registerChatGPTRoutes } from './routes/chatgpt.ts'
import { registerMcpRoutes } from './routes/mcp.ts'
import { registerModelRoutes } from './routes/models.ts'
import { registerWorkspaceRoutes } from './routes/workspace.ts'

const SERVICE_ERROR_STATUS: Record<
  | ChatErrorCode
  | ModelServiceErrorCode
  | McpServiceErrorCode
  | AcpServiceErrorCode
  | WorkspaceServiceErrorCode,
  number
> = {
  conversation_not_found: 404,
  conversation_deleted: 410,
  submission_not_found: 404,
  project_not_found: 404,
  project_busy: 409,
  run_not_found: 404,
  conversation_busy: 409,
  reply_not_regenerable: 409,
  pin_order_conflict: 409,
  idempotency_conflict: 409,
  engine_not_configured: 503,
  storage_unavailable: 503,
  shutting_down: 503,
  engine_disabled: 409,
  connection_changed: 409,
  workspace_unavailable: 409,
  workspace_path_invalid: 400,
  workspace_file_not_found: 404,
  workspace_file_too_large: 413,
  approval_unavailable: 409,
  attachment_unsupported: 422,
  execution_mode_unsupported: 422,
  execution_mode_changed: 409,
  mcp_selection_changed: 409,
  run_not_active: 409,
  prose_already_streaming: 409,
  invalid_request: 400,
  mcp_server_not_found: 404,
  mcp_server_busy: 409,
  mcp_stdio_disabled: 409,
  mcp_connection_failed: 502,
  acp_profile_not_found: 404,
  acp_profile_busy: 409,
  acp_disabled: 409,
  acp_connection_failed: 502,
  acp_auth_required: 502,
  connection_busy: 409,
  connection_identity_changed: 409,
  provider_not_found: 404,
  connection_not_found: 404,
  model_unavailable: 400,
  authorization_active: 409,
  login_pending: 409,
  login_not_found: 404,
}

function authenticates(header: string | undefined, token: string): boolean {
  if (!header?.startsWith('Bearer ')) return false
  const actual = Buffer.from(header.slice(7))
  const expected = Buffer.from(token)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function createHttpServer(options: {
  token: string
  allowedOrigins: string[]
  isClosing: () => boolean
  chat: ChatService
  workspace: WorkspaceService
  models: ModelService | undefined
  chatgpt: ChatGPTProvider | undefined
  mcp?: McpService | undefined
  acp?: AcpService | undefined
}): FastifyInstance {
  const invalidUrls = new WeakMap<IncomingMessage, Error>()
  const encodedPaths = new WeakSet<IncomingMessage>()
  const app = Fastify({
    requestTimeout: 30_000,
    keepAliveTimeout: 5_000,
    maxRequestsPerSocket: 1000,
    forceCloseConnections: true,
    exposeHeadRoutes: false,
    return503OnClosing: false,
    routerOptions: { maxParamLength: 16 * 1024 },
    rewriteUrl(request) {
      try {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1')
        if (url.pathname.includes('%')) {
          try {
            decodeURI(url.pathname)
          } catch {
            // Defer the 404 until after Host, Origin, preflight and Bearer checks.
            invalidUrls.set(request, new HttpError(404, 'not_found', '接口不存在'))
            return '/'
          }
          encodedPaths.add(request)
        }
        return url.pathname + url.search
      } catch {
        invalidUrls.set(request, new Error('Invalid request URL'))
        return '/'
      }
    },
  })
  app.server.headersTimeout = 10_000

  // Keep Node's full method set for resource-specific error precedence. Disable
  // automatic parsing: several routes ignore bodies or reject requests before reading.
  for (const method of METHODS) {
    app.addHttpMethod(method, { hasBody: false, overrideExisting: true })
  }

  const origins = new Set(options.allowedOrigins)
  app.addHook('onRequest', async (request, reply) => {
    reply.raw.setHeader('Cache-Control', 'no-store')
    reply.raw.setHeader('X-Content-Type-Options', 'nosniff')
    const address = app.server.address()
    const expectedHost = address && typeof address !== 'string' ? `127.0.0.1:${address.port}` : ''
    if (request.headers.host !== expectedHost)
      throw new HttpError(403, 'invalid_host', '不允许的 Host')
    const origin = request.headers.origin
    if (origin && origin !== `http://${expectedHost}` && !origins.has(origin))
      throw new HttpError(403, 'invalid_origin', '不允许的 Origin')
    if (origin) {
      reply.raw.setHeader('Access-Control-Allow-Origin', origin)
      reply.raw.setHeader('Vary', 'Origin')
    }
    if (request.method === 'OPTIONS') {
      return reply
        .code(204)
        .headers({
          'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Max-Age': '600',
        })
        .send()
    }
    if (!authenticates(request.headers.authorization, options.token))
      throw new HttpError(401, 'unauthorized', '需要有效的服务访问令牌')
    if (options.isClosing()) throw new HttpError(503, 'shutting_down', '服务正在停止')
    const invalidUrl = invalidUrls.get(request.raw)
    if (invalidUrl) throw invalidUrl
  })

  app.setErrorHandler((error: unknown, _request, reply) => {
    if (reply.raw.headersSent) {
      reply.hijack()
      reply.raw.destroy()
      return
    }
    const failure =
      error instanceof HttpError
        ? error
        : error instanceof ChatError ||
            error instanceof ModelServiceError ||
            error instanceof McpServiceError ||
            error instanceof AcpServiceError ||
            error instanceof WorkspaceServiceError
          ? new HttpError(SERVICE_ERROR_STATUS[error.code], error.code, error.message)
          : error instanceof AcpRuntimeError
            ? new HttpError(502, error.code, error.message)
            : error instanceof ModelError
              ? new HttpError(503, error.code, error.message)
              : new HttpError(500, 'internal_error', '服务处理请求失败')
    const body: ApiError = { error: { code: failure.code, message: failure.message } }
    return reply.code(failure.status).send(body)
  })
  app.setNotFoundHandler(() => {
    throw new HttpError(404, 'not_found', '接口不存在')
  })
  app.register(
    (routes, _settings, done) => {
      // The v1 routes historically match the encoded pathname, without decoding it.
      routes.addHook('onRequest', (request, _reply, done) => {
        done(
          encodedPaths.has(request.raw) ? new HttpError(404, 'not_found', '接口不存在') : undefined,
        )
      })
      registerModelRoutes(routes, options.models)
      registerChatGPTRoutes(routes, options.models, options.chatgpt)
      registerMcpRoutes(routes, options.mcp)
      registerAcpRoutes(routes, options.acp)
      registerWorkspaceRoutes(routes, options.workspace)
      registerChatRoutes(routes, options.chat, Boolean(options.models))
      done()
    },
    { prefix: API_PREFIX },
  )
  return app
}
