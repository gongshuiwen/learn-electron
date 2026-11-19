import { isObject } from '@learn-electron/model-connections'
import { ChatError } from './chat/index.ts'
import { createServerProcess } from './lifecycle.ts'

if (!process.send) throw new Error('桌面后端需要 IPC 通道')

// The supervisor supplies the environment; never read the launch folder's .env.
const service = createServerProcess(
  (message) =>
    new Promise<void>((done) => {
      if (process.connected) process.send?.({ type: 'error', message }, () => done())
      else done()
    }),
)
let running: Awaited<ReturnType<typeof service.start>>

process.on('message', (value: unknown) => {
  if (!isObject(value)) return
  if (value.type === 'shutdown') {
    void service.shutdown()
  } else if (
    value.type === 'start' &&
    typeof value.token === 'string' &&
    typeof value.dataDir === 'string'
  ) {
    void service
      .start({ token: value.token, dataDir: value.dataDir, port: 0, desktop: true })
      .then((server) => {
        running = server
        if (server && process.connected)
          process.send?.({ type: 'ready', url: server.url }, () => undefined)
      }, service.shutdown)
  } else if (
    value.type === 'create-agent' &&
    typeof value.requestId === 'string' &&
    typeof value.path === 'string'
  ) {
    const { requestId, path } = value
    const result = { type: 'agent-created', requestId }
    void (async () => {
      try {
        if (!running) throw new ChatError('shutting_down', '桌面后端暂不可用')
        const conversationId = await running.createAgentConversation(path)
        if (process.connected) process.send?.({ ...result, conversationId }, () => undefined)
      } catch (error) {
        const message = error instanceof ChatError ? error.message : '无法创建只读 Agent 会话'
        if (process.connected) process.send?.({ ...result, error: message }, () => undefined)
      }
    })()
  }
})
process.once('disconnect', () => void service.shutdown())
