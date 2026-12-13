import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  configureRuntimeNetwork,
  createPiEngine,
  getOpenAIModels,
  isLoopbackHost,
  type AgentEngine,
  type ProxyResolver,
} from '@ashore/agent-runtime'
import type { ChatGPTOAuth } from '@ashore/chatgpt-auth'
import { AcpService } from '../acp/index.ts'
import { ChatService, EngineRegistry, Store } from '../chat/index.ts'
import { createHttpServer } from '../http/index.ts'
import { acquireDataDirectory, waitWithin, type DataDirectoryLockOptions } from '../infra/index.ts'
import { McpService } from '../mcp/index.ts'
import { ModelService } from '../models/index.ts'
import { ChatGPTProvider } from '../providers/chatgpt/index.ts'
import { WorkspaceService } from '../workspace/index.ts'

function isSelfServerUrl(url: URL, listeningPort: number | undefined): boolean {
  if (!listeningPort || !isLoopbackHost(url.hostname)) return false
  const effectivePort = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80
  return effectivePort === listeningPort
}

async function closeEnginesAndRelease(
  registry: EngineRegistry,
  releaseOwnership: () => Promise<void>,
): Promise<void> {
  const closing = registry.closeAll()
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
  profileDir?: string
  engine?: AgentEngine
  allowedOrigins?: string[]
  chatgptOAuth?: ChatGPTOAuth
  desktop?: boolean
  allowMcpStdio?: boolean
  allowAcp?: boolean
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
  let mcp: McpService | undefined
  let acp: AcpService | undefined
  let isChatBusy = (_instanceId?: string) => false
  let isMcpBusy = (_serverId: string) => false
  let isAcpBusy = (_profileId: string) => false
  let removeMcpReferences = (_serverId: string) => {}
  let removeAcpReferences = (_profileId: string) => {}
  let listeningPort: number | undefined
  let cancelChatRuns = (_instanceId?: string) => Promise.resolve()
  let registry: EngineRegistry | undefined
  const allowAcp = options.allowAcp ?? Boolean(options.desktop)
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
        () => {
          const probeEngine = registry?.get('pi') ?? registry?.defaultEngine()
          return probeEngine?.testConnection?.bind(probeEngine)
        },
      )
      mcp = await McpService.create({
        dataDir: directory,
        allowStdio: options.allowMcpStdio ?? true,
        isBusy: (id) => isMcpBusy(id),
        isForbiddenUrl: (url) => isSelfServerUrl(url, listeningPort),
        onServerRemoved: (id) => removeMcpReferences(id),
      })
      acp = await AcpService.create({
        dataDir: directory,
        allowAcp,
        isBusy: (id) => isAcpBusy(id),
        onProfileRemoved: (id) => removeAcpReferences(id),
      })
    }
    const primaryEngine =
      options.engine ??
      (await createPiEngine({
        dataDir: join(directory, 'pi'),
        ...(models ? { credentials: models } : {}),
      }))
    registry = new EngineRegistry(options.engine ? 'custom' : 'pi', primaryEngine)
    if (acp && allowAcp) {
      registry.register('acp', acp.createEngine())
    }
  } catch (error) {
    try {
      await Promise.allSettled([acp?.close(), mcp?.close(), (models ?? chatgpt)?.close()])
    } finally {
      await releaseOwnership()
    }
    throw error
  }
  const activeRegistry = registry
  let store: Store
  try {
    store = new Store(join(directory, 'app.sqlite'))
  } catch (error) {
    try {
      await Promise.allSettled([acp?.close(), mcp?.close(), (models ?? chatgpt)?.close()])
    } finally {
      await closeEnginesAndRelease(activeRegistry, releaseOwnership)
    }
    throw error
  }
  const workspaceProtected =
    options.desktop && models
      ? [...new Set([directory, ...(options.profileDir ? [resolve(options.profileDir)] : [])])]
      : undefined
  const chat = new ChatService(
    store,
    activeRegistry,
    models,
    workspaceProtected,
    mcp || acp
      ? {
          ...(mcp ? { mcp } : {}),
          ...(acp ? { acp } : {}),
        }
      : undefined,
  )
  isChatBusy = (id) => chat.isBusy(id)
  isMcpBusy = (id) => chat.isMcpBusy(id)
  isAcpBusy = (id) => chat.isAcpBusy(id)
  removeMcpReferences = (id) => chat.removeMcpServerReferences(id)
  removeAcpReferences = (id) => chat.removeAcpProfileReferences(id)
  cancelChatRuns = (id) => chat.cancelAll(id)
  const workspace = new WorkspaceService({
    resolveAuthorizedRoot: (projectId) => chat.resolveProjectWorkspace(projectId),
  })
  let closing = false
  let http: ReturnType<typeof createHttpServer> | undefined
  try {
    const server = createHttpServer({
      token: options.token,
      allowedOrigins: options.allowedOrigins ?? [],
      isClosing: () => closing,
      chat,
      workspace,
      models,
      chatgpt,
      mcp,
      acp,
    })
    http = server
    const url = await server.listen({ port: options.port ?? 0, host: '127.0.0.1' })
    const parsedUrl = new URL(url)
    listeningPort = Number(parsedUrl.port) || undefined
    let closePromise: Promise<void> | undefined

    function close(): Promise<void> {
      closePromise ??= (async () => {
        closing = true
        try {
          // Stop callback admission immediately, then drain queued refresh persistence and active runs.
          const results = await Promise.allSettled([models?.close(), chat.close()])
          for (const result of results) if (result.status === 'rejected') throw result.reason
        } finally {
          try {
            await Promise.allSettled([acp?.close(), mcp?.close()])
          } finally {
            try {
              await server.close()
            } finally {
              try {
                store.close()
              } finally {
                await closeEnginesAndRelease(activeRegistry, releaseOwnership)
              }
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
        await Promise.allSettled([acp?.close(), mcp?.close()])
      } finally {
        try {
          store.close()
        } finally {
          await (models ?? chatgpt)?.close()
        }
      }
    } finally {
      await closeEnginesAndRelease(activeRegistry, releaseOwnership)
    }
    throw error
  }
}
