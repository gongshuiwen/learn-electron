import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { createInterface, type Interface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { AcpRuntimeError, isObject } from '../contracts/index.ts'
import {
  buildIsolatedEnv,
  resolveExecutableForSpawn,
  terminateProcessTree,
} from '../process/index.ts'

const MAX_DIAGNOSTIC_CHARS = 4_000
const GRACEFUL_CLOSE_MS = 1_500

type JsonRpcId = string | number

export class JsonRpcRemoteError extends Error {
  readonly rpcCode: number

  constructor(rpcCode: number, message: string) {
    super(message)
    this.name = 'JsonRpcRemoteError'
    this.rpcCode = rpcCode
  }
}

interface PendingRpc {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  cleanup: () => void
}

export interface AcpTransportHandlers {
  onNotification?: (method: string, params: unknown) => void
  onRequest?: (method: string, params: unknown) => Promise<unknown>
  onClose?: (reason: Error) => void
}

export interface AcpSpawnConfig {
  command: string
  args: readonly string[]
  cwd: string
  env?: Readonly<Record<string, string>>
  signal?: AbortSignal
}

function appendTail(current: string, chunk: string): string {
  const next = current + chunk
  return next.length > MAX_DIAGNOSTIC_CHARS ? next.slice(-MAX_DIAGNOSTIC_CHARS) : next
}

export class AcpStdioTransport {
  private readonly child: ChildProcessByStdio<Writable, Readable, Readable>
  private readonly lines: Interface
  private readonly exited: Promise<boolean>
  private readonly pending = new Map<JsonRpcId, PendingRpc>()
  private readonly handlers: AcpTransportHandlers
  private stderrTail = ''
  private stdoutNoise = ''
  private nextId = 1
  private closed = false
  private closePromise: Promise<void> | undefined
  private closeReason: Error | undefined

  private constructor(
    child: ChildProcessByStdio<Writable, Readable, Readable>,
    handlers: AcpTransportHandlers,
  ) {
    this.child = child
    this.handlers = handlers

    child.stdin.on('error', () => {
      // Ignore EPIPE when the child exits before a write flushes.
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      this.stderrTail = appendTail(this.stderrTail, chunk)
    })

    this.lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    this.lines.on('line', (line) => this.handleLine(line))

    this.exited = new Promise((resolve) => {
      child.once('close', (code, signal) => {
        const detail = this.diagnosticSummary()
        const suffix = detail ? `（${detail}）` : ''
        const message = signal
          ? `ACP 代理进程已中止（信号 ${signal}）${suffix}`
          : `ACP 代理进程已退出（退出码 ${code ?? 'unknown'}）${suffix}`
        this.markClosed(new AcpRuntimeError('acp_process_exited', message))
        resolve(true)
      })
    })

    child.once('error', (error) => {
      this.markClosed(
        new AcpRuntimeError('acp_spawn_failed', `无法启动 ACP 代理进程：${error.message}`, {
          cause: error,
        }),
      )
    })
  }

  static async spawn(
    config: AcpSpawnConfig,
    handlers: AcpTransportHandlers = {},
  ): Promise<AcpStdioTransport> {
    config.signal?.throwIfAborted()
    const baseEnv = buildIsolatedEnv({
      baseEnv: process.env,
      includeProxyAndCerts: true,
      ...(config.env ? { extraEnv: config.env } : {}),
    })

    let resolved: Awaited<ReturnType<typeof resolveExecutableForSpawn>>
    try {
      resolved = await resolveExecutableForSpawn(config.command, config.args, {
        env: baseEnv,
        ...(config.signal ? { signal: config.signal } : {}),
      })
    } catch (error) {
      if (config.signal?.aborted) throw error
      throw new AcpRuntimeError(
        'acp_spawn_failed',
        error instanceof Error ? error.message : '无法解析 ACP 启动命令',
        { cause: error },
      )
    }

    const env = resolved.extraNodePath
      ? {
          ...baseEnv,
          NODE_PATH: baseEnv.NODE_PATH
            ? `${resolved.extraNodePath};${baseEnv.NODE_PATH}`
            : resolved.extraNodePath,
        }
      : baseEnv

    try {
      const child = spawn(resolved.command, resolved.args, {
        cwd: config.cwd,
        env,
        shell: false,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      return new AcpStdioTransport(child, handlers)
    } catch (error) {
      throw new AcpRuntimeError(
        'acp_spawn_failed',
        `无法启动 ACP 代理进程：${error instanceof Error ? error.message : '未知错误'}`,
        { cause: error },
      )
    }
  }

  isAlive(): boolean {
    return !this.closed && this.child.exitCode === null && this.child.signalCode === null
  }

  private diagnosticSummary(): string {
    const err = this.stderrTail.trim()
    if (err) return err.slice(-500)
    const out = this.stdoutNoise.trim()
    return out ? out.slice(-300) : ''
  }

  request(
    method: string,
    params: unknown,
    options: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<unknown> {
    if (this.closed) {
      return Promise.reject(
        this.closeReason ?? new AcpRuntimeError('acp_process_exited', 'ACP 代理连接已关闭'),
      )
    }
    if (options.signal?.aborted) {
      return Promise.reject(new Error('ACP 请求已取消', { cause: options.signal.reason }))
    }

    const id = this.nextId++
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const failPending = (error: Error) => {
        const entry = this.pending.get(id)
        if (!entry) return
        this.pending.delete(id)
        entry.cleanup()
        reject(error)
      }
      const onAbort = () =>
        failPending(new Error('ACP 请求已取消', { cause: options.signal?.reason }))
      const cleanup = () => {
        if (timer) clearTimeout(timer)
        options.signal?.removeEventListener('abort', onAbort)
      }
      if (options.timeoutMs && options.timeoutMs > 0) {
        timer = setTimeout(() => {
          const detail = this.diagnosticSummary()
          failPending(
            new AcpRuntimeError(
              'acp_timeout',
              `ACP 请求 ${method} 超时${detail ? `（${detail}）` : ''}`,
            ),
          )
        }, options.timeoutMs)
        timer.unref()
      }
      options.signal?.addEventListener('abort', onAbort, { once: true })

      this.pending.set(id, { resolve, reject, cleanup })
      try {
        this.writeFrame({ jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) })
      } catch (error) {
        failPending(
          error instanceof Error
            ? error
            : new AcpRuntimeError('acp_process_exited', '写入 ACP 请求失败'),
        )
      }
    })
  }

  notify(method: string, params?: unknown): void {
    if (this.closed) return
    try {
      this.writeFrame({ jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) })
    } catch {
      // Best-effort notification: ignore write errors on closing pipes.
    }
  }

  close(): Promise<void> {
    this.closePromise ??= this.performClose()
    return this.closePromise
  }

  private async performClose(): Promise<void> {
    this.markClosed(new AcpRuntimeError('acp_process_exited', 'ACP 代理连接已关闭'))
    if (this.child.exitCode === null && this.child.signalCode === null) {
      try {
        this.child.stdin.end()
      } catch {
        // Ignore already-ended stdin.
      }
      const graceful = await Promise.race([
        this.exited,
        delay(GRACEFUL_CLOSE_MS, false, { ref: false }),
      ])
      if (!graceful) {
        if (this.child.pid) await terminateProcessTree(this.child.pid)
        await Promise.race([this.exited, delay(GRACEFUL_CLOSE_MS, false, { ref: false })])
      }
    }
    this.lines.close()
    this.child.stdout.destroy()
    this.child.stderr.destroy()
    this.child.stdin.destroy()
    this.child.unref()
  }

  private writeFrame(payload: Record<string, unknown>): void {
    if (this.closed || this.child.stdin.destroyed) {
      throw new AcpRuntimeError('acp_process_exited', 'ACP 代理标准输入已关闭')
    }
    this.child.stdin.write(`${JSON.stringify(payload)}\n`)
  }

  private markClosed(reason: Error): void {
    if (this.closed) return
    this.closed = true
    this.closeReason = reason
    this.lines.close()
    const entries = [...this.pending.values()]
    this.pending.clear()
    for (const entry of entries) {
      entry.cleanup()
      entry.reject(reason)
    }
    this.handlers.onClose?.(reason)
  }

  private handleLine(rawLine: string): void {
    const trimmed = rawLine.trim()
    if (!trimmed) return

    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      // Some CLI wrappers (such as npx first-run logs) emit plain text lines; keep for diagnostics.
      this.stdoutNoise = appendTail(this.stdoutNoise, `${trimmed}\n`)
      return
    }
    if (!isObject(parsed)) return

    const hasId = typeof parsed.id === 'string' || typeof parsed.id === 'number'
    const hasMethod = typeof parsed.method === 'string'

    if (hasId && !hasMethod) {
      const entry = this.pending.get(parsed.id as JsonRpcId)
      if (!entry) return
      this.pending.delete(parsed.id as JsonRpcId)
      entry.cleanup()
      if (isObject(parsed.error)) {
        const rpcCode = typeof parsed.error.code === 'number' ? parsed.error.code : -32000
        const message =
          typeof parsed.error.message === 'string' && parsed.error.message.trim()
            ? parsed.error.message.trim()
            : 'ACP 代理返回错误'
        entry.reject(new JsonRpcRemoteError(rpcCode, message))
      } else {
        entry.resolve(parsed.result)
      }
      return
    }

    if (hasMethod && !hasId) {
      this.handlers.onNotification?.(parsed.method as string, parsed.params)
    } else if (hasMethod && hasId) {
      void this.handleIncomingRequest(
        parsed.id as JsonRpcId,
        parsed.method as string,
        parsed.params,
      )
    }
  }

  private async handleIncomingRequest(
    id: JsonRpcId,
    method: string,
    params: unknown,
  ): Promise<void> {
    if (!this.handlers.onRequest) {
      this.sendErrorResponse(id, -32601, `Method not found: ${method}`)
      return
    }
    try {
      const result = await this.handlers.onRequest(method, params)
      if (!this.closed) this.writeFrame({ jsonrpc: '2.0', id, result: result ?? null })
    } catch (error) {
      const rpcCode = error instanceof JsonRpcRemoteError ? error.rpcCode : -32603
      this.sendErrorResponse(
        id,
        rpcCode,
        error instanceof Error ? error.message : '客户端处理请求失败',
      )
    }
  }

  private sendErrorResponse(id: JsonRpcId, code: number, message: string): void {
    if (this.closed) return
    try {
      this.writeFrame({ jsonrpc: '2.0', id, error: { code, message } })
    } catch {
      // Ignore write failure on closed transport.
    }
  }
}
