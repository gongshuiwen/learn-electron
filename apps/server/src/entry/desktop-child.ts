import { ChatError } from '../chat/index.ts'
import { isObject } from '../infra/index.ts'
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
    (value.type === 'inspect-project' ||
      value.type === 'create-project' ||
      value.type === 'project-directory') &&
    typeof value.requestId === 'string'
  ) {
    const reply = { type: 'project-result', requestId: value.requestId }
    void (async () => {
      try {
        if (!running) throw new ChatError('shutting_down', '桌面后端暂不可用')
        let result
        if (value.type === 'inspect-project' && typeof value.path === 'string')
          result = await running.inspectProject(value.path)
        else if (
          value.type === 'create-project' &&
          typeof value.path === 'string' &&
          typeof value.name === 'string'
        )
          result = await running.createProject(value.path, value.name)
        else if (value.type === 'project-directory' && typeof value.id === 'string')
          result = running.projectDirectory(value.id)
        else throw new Error('项目参数无效')
        if (process.connected) process.send?.({ ...reply, result }, () => undefined)
      } catch (error) {
        const message = error instanceof ChatError ? error.message : '无法读取或保存项目'
        if (process.connected) process.send?.({ ...reply, error: message }, () => undefined)
      }
    })()
  }
})
process.once('disconnect', () => void service.shutdown())
