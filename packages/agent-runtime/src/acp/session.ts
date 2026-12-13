import { createHash } from 'node:crypto'
import type { AcpConfigOption, AcpMcpCapabilities, AcpMcpServerSpec } from '../contracts/index.ts'
import {
  applyConfigOptionValue,
  applyCurrentModeUpdate,
  cloneConfigOptions,
  parseSessionConfigOptions,
} from './events.ts'
import { type AcpStdioTransport, JsonRpcRemoteError } from './transport.ts'

export interface AcpSessionHooks {
  onUpdate: (update: unknown) => void
  onPermissionRequest: (params: unknown) => Promise<unknown>
}

export function formatAcpMcpServers(
  specs: readonly AcpMcpServerSpec[] | undefined,
  capabilities: AcpMcpCapabilities | undefined,
): Array<Record<string, unknown>> {
  if (!specs?.length) return []
  const allowStdio = capabilities?.stdio !== false
  const allowHttp = Boolean(capabilities?.http)
  const servers: Array<Record<string, unknown>> = []
  for (const spec of specs) {
    if (spec.transport.type === 'stdio') {
      if (!allowStdio) continue
      servers.push({
        name: spec.name,
        command: spec.transport.command,
        args: [...spec.transport.args],
        env: Object.entries(spec.transport.env ?? {}).map(([name, value]) => ({ name, value })),
      })
    } else if (spec.transport.type === 'http') {
      if (!allowHttp) continue
      servers.push({
        type: 'http',
        name: spec.name,
        url: spec.transport.url,
        headers: Object.entries(spec.transport.headers ?? {}).map(([name, value]) => ({
          name,
          value,
        })),
      })
    }
  }
  return servers
}

export function mcpServersFingerprint(servers: readonly Record<string, unknown>[]): string {
  if (!servers.length) return ''
  return createHash('sha256').update(JSON.stringify(servers)).digest('hex')
}

async function requestSetSessionConfigOption(
  transport: AcpStdioTransport,
  sessionId: string,
  configId: string,
  value: string,
  options: { timeoutMs: number; signal?: AbortSignal },
): Promise<AcpConfigOption[] | undefined> {
  try {
    const res = await transport.request(
      'session/set_config_option',
      { sessionId, configId, value },
      options,
    )
    return parseSessionConfigOptions(res)
  } catch (error) {
    if (!(error instanceof JsonRpcRemoteError) || error.rpcCode !== -32601) throw error
    if (configId === 'mode') {
      const res = await transport.request('session/set_mode', { sessionId, modeId: value }, options)
      return parseSessionConfigOptions(res)
    }
    if (configId === 'model') {
      const res = await transport.request(
        'session/set_model',
        { sessionId, modelId: value },
        options,
      )
      return parseSessionConfigOptions(res)
    }
    throw error
  }
}

export class AcpSession {
  readonly sessionId: string
  mcpFingerprint: string
  private readonly transport: AcpStdioTransport
  private readonly onConfigOptions: ((options: AcpConfigOption[]) => void) | undefined
  private _configOptions: AcpConfigOption[] | undefined
  private hooks: AcpSessionHooks | undefined
  private suppressCount = 0

  constructor(
    sessionId: string,
    transport: AcpStdioTransport,
    options?: {
      mcpFingerprint?: string
      initialConfigOptions?: AcpConfigOption[]
      onConfigOptions?: (options: AcpConfigOption[]) => void
    },
  ) {
    this.sessionId = sessionId
    this.transport = transport
    this.mcpFingerprint = options?.mcpFingerprint ?? ''
    this.onConfigOptions = options?.onConfigOptions
    if (options?.initialConfigOptions?.length) {
      this._configOptions = cloneConfigOptions(options.initialConfigOptions)
    }
  }

  get configOptions(): AcpConfigOption[] | undefined {
    return cloneConfigOptions(this._configOptions)
  }

  updateConfigOptions(options: AcpConfigOption[]): void {
    const cloned = cloneConfigOptions(options)
    if (!cloned?.length) return
    this._configOptions = cloned
    this.onConfigOptions?.(cloned)
  }

  applyModeUpdate(modeId: string): void {
    const next = applyCurrentModeUpdate(this._configOptions, modeId)
    if (next) this.updateConfigOptions(next)
  }

  suppressUpdates(): () => void {
    this.suppressCount++
    let released = false
    return () => {
      if (released) return
      released = true
      this.suppressCount = Math.max(0, this.suppressCount - 1)
    }
  }

  registerHooks(hooks: AcpSessionHooks): () => void {
    this.hooks = hooks
    return () => {
      if (this.hooks === hooks) this.hooks = undefined
    }
  }

  dispatchUpdate(update: unknown): void {
    if (this.suppressCount > 0) return
    this.hooks?.onUpdate(update)
  }

  dispatchPermissionRequest(params: unknown): Promise<unknown> {
    return this.hooks
      ? this.hooks.onPermissionRequest(params)
      : Promise.resolve({ outcome: { outcome: 'cancelled' } })
  }

  async setOption(
    optionId: string,
    value: string,
    options: { timeoutMs: number; signal?: AbortSignal },
  ): Promise<AcpConfigOption[] | undefined> {
    const updated =
      (await requestSetSessionConfigOption(
        this.transport,
        this.sessionId,
        optionId,
        value,
        options,
      )) ?? applyConfigOptionValue(this._configOptions, optionId, value)
    if (updated?.length) this.updateConfigOptions(updated)
    return this.configOptions
  }

  async applyOverrides(
    overrides: Record<string, string>,
    options: { timeoutMs: number; signal?: AbortSignal },
  ): Promise<void> {
    for (const [optionId, value] of Object.entries(overrides)) {
      const matched = this._configOptions?.find((opt) => opt.id === optionId)
      if (matched && matched.currentValue === value) continue
      try {
        await this.setOption(optionId, value, options)
      } catch (error) {
        if (options.signal?.aborted) throw error
        // Ignore stale overrides (e.g. a previously chosen model removed by the agent).
      }
    }
  }

  prompt(prompt: Array<Record<string, unknown>>): Promise<unknown> {
    return this.transport.request('session/prompt', { sessionId: this.sessionId, prompt })
  }

  cancel(): void {
    this.transport.notify('session/cancel', { sessionId: this.sessionId })
  }

  dispose(): void {
    this.hooks = undefined
  }
}
