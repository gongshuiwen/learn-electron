import { mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import {
  configureRuntimeNetwork,
  createPiEngine,
  getOpenAIModels,
  type AgentEngine,
  type ProxyResolver,
} from '@ashore/agent-runtime'
import type { ChatGPTOAuth } from '@ashore/chatgpt-auth'
import { ChatService, Store } from '../chat/index.ts'
import { createHttpServer } from '../http/index.ts'
import { acquireDataDirectory, waitWithin, type DataDirectoryLockOptions } from '../infra/index.ts'
import { ModelService } from '../models/index.ts'
import { ChatGPTProvider } from '../providers/chatgpt/index.ts'

async function closeEngineAndRelease(
  engine: AgentEngine,
  releaseOwnership: () => Promise<void>,
): Promise<void> {
  const closing = engine.close()
  if (await waitWithin(closing, 3000)) await releaseOwnership()
  else {
    // A slow engine may still write its native context after the caller returns.
    void closing
      .then(() => releaseOwnership())
      .catch(() => console.error('模型引擎延迟关闭或数据目录锁释放失败'))
  }
}

export interface ServerOptions {
  port?: number
  host?: string
  token: string
  dataDir: string
  engine?: AgentEngine
  allowedOrigins?: string[]
  chatgptOAuth?: ChatGPTOAuth
  desktop?: boolean
  resolveProxy?: ProxyResolver
  lock?: DataDirectoryLockOptions
}

export async function startServer(options: ServerOptions) {
  if (!options.token.trim()) throw new Error('APP_API_TOKEN 必填，请提供随机生成的服务访问令牌')
  if (options.host && options.host !== '127.0.0.1') throw new Error('本服务仅支持绑定 127.0.0.1')
  const directory = resolve(options.dataDir)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const releaseOwnership = await acquireDataDirectory(directory, options.lock)
  let chatgpt: ChatGPTProvider | undefined
  let models: ModelService | undefined
  let isChatBusy = (_instanceId?: string) => false
  let cancelChatRuns = (_instanceId?: string) => Promise.resolve()
  let activeEngine: AgentEngine | undefined
  let engine: AgentEngine
  try {
    if (!options.engine) {
      await configureRuntimeNetwork(
        options.resolveProxy ? { resolveProxy: options.resolveProxy } : undefined,
      )
      chatgpt = await ChatGPTProvider.create({
        dataDir: directory,
        models: await getOpenAIModels(),
        isBusy: (id) => isChatBusy(id),
        isUpdating: (id) => models?.isChanging(id) ?? false,
        cancelRuns: (id) => cancelChatRuns(id),
        oauth: options.chatgptOAuth,
      })
      // Successful creation transfers ChatGPT shutdown ownership to ModelService.
      models = await ModelService.create(
        directory,
        chatgpt,
        (id) => isChatBusy(id),
        () => activeEngine?.testConnection?.bind(activeEngine),
      )
    }
    engine =
      options.engine ??
      (await createPiEngine({
        dataDir: join(directory, 'pi'),
        ...(models ? { credentials: models } : {}),
      }))
    activeEngine = engine
  } catch (error) {
    try {
      await (models ?? chatgpt)?.close()
    } finally {
      await releaseOwnership()
    }
    throw error
  }
  let store: Store
  try {
    store = new Store(join(directory, 'app.sqlite'))
  } catch (error) {
    try {
      await (models ?? chatgpt)?.close()
    } finally {
      await closeEngineAndRelease(engine, releaseOwnership)
    }
    throw error
  }
  const chat = new ChatService(
    store,
    engine,
    models,
    options.desktop && models ? dirname(directory) : undefined,
  )
  isChatBusy = (id) => chat.isBusy(id)
  cancelChatRuns = (id) => chat.cancelAll(id)
  let closing = false
  let http: ReturnType<typeof createHttpServer> | undefined
  try {
    const server = createHttpServer({
      token: options.token,
      allowedOrigins: options.allowedOrigins ?? [],
      isClosing: () => closing,
      chat,
      models,
      chatgpt,
    })
    http = server
    const url = await server.listen({ port: options.port ?? 0, host: '127.0.0.1' })
    let closePromise: Promise<void> | undefined

    function close(): Promise<void> {
      closePromise ??= (async () => {
        closing = true
        try {
          // Stop callback admission immediately, then drain queued refresh persistence.
          const results = await Promise.allSettled([models?.close(), chat.close()])
          for (const result of results) if (result.status === 'rejected') throw result.reason
        } finally {
          try {
            await server.close()
          } finally {
            try {
              store.close()
            } finally {
              await closeEngineAndRelease(engine, releaseOwnership)
            }
          }
        }
      })()
      return closePromise
    }

    return {
      url,
      close,
      inspectProject: (path: string) => chat.inspectProject(path),
      createProject: (path: string, name?: string) => chat.createProject(path, name),
      projectDirectory: (id: string) => chat.projectDirectory(id),
    }
  } catch (error) {
    await http?.close().catch(() => {})
    try {
      try {
        store.close()
      } finally {
        await (models ?? chatgpt)?.close()
      }
    } finally {
      await closeEngineAndRelease(engine, releaseOwnership)
    }
    throw error
  }
}
