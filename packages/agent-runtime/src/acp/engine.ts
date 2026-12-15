import { setTimeout as delay } from 'node:timers/promises'
import {
  AcpRuntimeError,
  isObject,
  isToolApproved,
  parseAgentId,
  type AcpAgentCapabilities,
  type AcpProfileResolver,
  type AgentEngine,
  type EngineAttachment,
  type EngineInfo,
  type EngineRunInput,
  type EngineSessionContext,
  type SessionOption,
} from '../contracts/index.ts'
import {
  AcpRunEventMapper,
  overlayConfigOptions,
  parsePermissionRequest,
  parseSessionConfigOptions,
  pickPermissionOptionId,
} from './events.ts'
import { classifyAcpError, type AcpConnectionPool, type PooledAcpConnection } from './manager.ts'
import { type AcpSession, formatAcpMcpServers, mcpServersFingerprint } from './session.ts'

const CANCEL_GRACE_MS = 2_000

function buildPromptBlocks(
  message: string,
  attachments: readonly EngineAttachment[] | undefined,
  capabilities: AcpAgentCapabilities,
): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = []
  const textAttachments: string[] = []

  for (const attachment of attachments ?? []) {
    if (attachment.mimeType === 'text/plain') {
      textAttachments.push(
        `[附件: ${attachment.name}]\n${Buffer.from(attachment.data).toString('utf8')}`,
      )
    } else if (attachment.mimeType.startsWith('image/')) {
      if (!capabilities.supportsImages) {
        throw new AcpRuntimeError(
          'acp_attachment_unsupported',
          '当前 ACP 代理未声明支持图片附件输入',
        )
      }
      blocks.push({
        type: 'image',
        data: Buffer.from(attachment.data).toString('base64'),
        mimeType: attachment.mimeType,
      })
    }
  }

  const combinedText = [message, ...textAttachments].filter((part) => part.length > 0).join('\n\n')
  if (combinedText || !blocks.length) blocks.unshift({ type: 'text', text: combinedText })
  return blocks
}

async function resolveSession(
  connection: PooledAcpConnection,
  cwd: string,
  externalSessionId: string | undefined,
  expectExistingContext: boolean | undefined,
  mcpServers: Array<Record<string, unknown>>,
  timeoutMs: number,
  signal: AbortSignal,
  onSessionBound?: (sessionId: string) => void,
): Promise<{ session: AcpSession; freshlyOpened: boolean }> {
  const fingerprint = mcpServersFingerprint(mcpServers)
  const existing = externalSessionId ? connection.sessions.get(externalSessionId) : undefined
  if (
    existing &&
    (existing.mcpFingerprint === fingerprint || !connection.capabilities.loadSession)
  ) {
    return { session: existing, freshlyOpened: false }
  }

  if (externalSessionId) {
    if (!connection.capabilities.loadSession) {
      throw new AcpRuntimeError(
        'acp_session_unavailable',
        '该 ACP 代理不支持恢复旧会话，请新建会话继续',
      )
    }
    const hadSession = Boolean(existing)
    const session = connection.attachSession(externalSessionId)
    const stopSuppressing = session.suppressUpdates()
    try {
      const loaded = await connection.transport.request(
        'session/load',
        { sessionId: externalSessionId, cwd, mcpServers },
        { signal, timeoutMs },
      )
      session.mcpFingerprint = fingerprint
      const configOptions = parseSessionConfigOptions(loaded)
      if (configOptions?.length) session.updateConfigOptions(configOptions)
      return { session, freshlyOpened: true }
    } catch (error) {
      if (!hadSession) connection.detachSession(externalSessionId)
      if (signal.aborted) throw error
      throw classifyAcpError(error, '无法恢复该 ACP 外部会话，请新建会话')
    } finally {
      stopSuppressing()
    }
  }

  if (expectExistingContext) {
    throw new AcpRuntimeError(
      'acp_session_unavailable',
      '此会话缺少绑定的 ACP 外部会话，请新建会话',
    )
  }

  let created: unknown
  try {
    created = await connection.transport.request(
      'session/new',
      { cwd, mcpServers },
      { signal, timeoutMs },
    )
  } catch (error) {
    if (signal.aborted) throw error
    throw classifyAcpError(error, '无法创建 ACP 会话')
  }

  if (!isObject(created) || typeof created.sessionId !== 'string' || !created.sessionId.trim()) {
    throw new AcpRuntimeError('acp_protocol_error', 'ACP session/new 未返回有效的 sessionId')
  }
  const sessionId = created.sessionId.trim()
  const configOptions = parseSessionConfigOptions(created)
  const session = connection.attachSession(sessionId, {
    mcpFingerprint: fingerprint,
    ...(configOptions?.length ? { initialConfigOptions: configOptions } : {}),
  })
  onSessionBound?.(sessionId)
  return { session, freshlyOpened: true }
}

export function createAcpEngine(
  pool: AcpConnectionPool,
  resolver: AcpProfileResolver,
): AgentEngine {
  const conversationSessions = new Map<string, { profileId: string; sessionId: string }>()

  return {
    meta(): Promise<EngineInfo> {
      return Promise.resolve({
        engine: 'acp',
        capabilities: { tools: true, editFiles: true, runCommands: true, mcp: true, acp: true },
      })
    },

    getSessionOptions(ctx: EngineSessionContext): SessionOption[] | undefined {
      const parsed = parseAgentId(ctx.agentId)
      if (parsed.kind !== 'acp') return undefined
      const liveSession =
        ctx.workspaceRoot && ctx.externalSessionId
          ? pool.findSession(parsed.profileId, ctx.workspaceRoot, ctx.externalSessionId)
          : undefined
      const base =
        liveSession?.configOptions ??
        pool.snapshot(parsed.profileId)?.capabilities?.configOptions ??
        resolver.cachedConfigOptions?.(parsed.profileId)
      return overlayConfigOptions(base, ctx.overrides)
    },

    async setSessionOption(
      ctx: EngineSessionContext,
      optionId: string,
      value: string,
      signal?: AbortSignal,
    ): Promise<SessionOption[] | undefined> {
      const parsed = parseAgentId(ctx.agentId)
      if (parsed.kind !== 'acp') return undefined
      if (!ctx.workspaceRoot || !ctx.externalSessionId) return undefined
      const liveSession = pool.findSession(
        parsed.profileId,
        ctx.workspaceRoot,
        ctx.externalSessionId,
      )
      if (!liveSession) return undefined
      const profile = resolver.resolveProfile(parsed.profileId)
      if (!profile) {
        throw new AcpRuntimeError('acp_profile_unavailable', 'ACP 代理配置不存在')
      }
      try {
        return await liveSession.setOption(optionId, value, {
          timeoutMs: profile.timeoutMs,
          ...(signal ? { signal } : {}),
        })
      } catch (error) {
        if (signal?.aborted) throw error
        throw classifyAcpError(error, '无法更新 ACP 会话配置')
      }
    },

    async run(input: EngineRunInput): Promise<{ text: string; thinking?: string }> {
      const profileId = input.acp?.profileId
      if (!profileId) throw new AcpRuntimeError('acp_profile_unavailable', '缺少 ACP 代理配置标识')
      const workspaceRoot = input.agent?.workspaceRoot
      if (!workspaceRoot) {
        throw new AcpRuntimeError('acp_profile_unavailable', 'ACP 会话必须绑定已授权项目目录')
      }
      const profile = resolver.resolveProfile(profileId)
      if (!profile?.enabled) {
        throw new AcpRuntimeError('acp_profile_unavailable', '所选 ACP 代理不可用或已停用')
      }

      const connection = await pool.acquireConnection(profile, workspaceRoot, input.signal)
      const releaseBusy = connection.markBusy()
      let activeSession: AcpSession | undefined
      const mapper = new AcpRunEventMapper({ id: profile.id, name: profile.name }, input, {
        onConfigOptions: (options) => activeSession?.updateConfigOptions(options),
        onModeUpdate: (modeId) => activeSession?.applyModeUpdate(modeId),
      })
      let unregisterHooks: (() => void) | undefined

      try {
        const cached = conversationSessions.get(input.conversationId)
        const knownSessionId =
          input.acp?.externalSessionId ??
          (cached?.profileId === profile.id ? cached.sessionId : undefined)
        const mcpServers = formatAcpMcpServers(
          input.acp?.mcpServers,
          connection.capabilities.mcpCapabilities,
        )

        const { session, freshlyOpened } = await resolveSession(
          connection,
          workspaceRoot,
          knownSessionId,
          input.expectExistingContext,
          mcpServers,
          profile.timeoutMs,
          input.signal,
          (boundId) => {
            conversationSessions.set(input.conversationId, {
              profileId: profile.id,
              sessionId: boundId,
            })
            input.acp?.onSessionBound?.(boundId)
          },
        )
        activeSession = session
        conversationSessions.set(input.conversationId, {
          profileId: profile.id,
          sessionId: session.sessionId,
        })

        if (freshlyOpened && input.acp?.sessionOptions) {
          await session.applyOverrides(input.acp.sessionOptions, {
            timeoutMs: profile.timeoutMs,
            signal: input.signal,
          })
        }

        const prompt = buildPromptBlocks(input.message, input.attachments, connection.capabilities)

        unregisterHooks = session.registerHooks({
          onUpdate: (update) => mapper.handleUpdate(update),
          onPermissionRequest: async (params) => {
            const parsed = parsePermissionRequest(
              params,
              { id: profile.id, name: profile.name },
              workspaceRoot,
            )
            if (!parsed) return { outcome: { outcome: 'cancelled' } }
            const meta = mapper.ensureToolStarted(
              parsed.toolCallId,
              parsed.meta,
              parsed.diff
                ? { diff: parsed.diff, ...(parsed.diffTruncated ? { truncated: true } : {}) }
                : undefined,
            )
            if (input.signal.aborted) return { outcome: { outcome: 'cancelled' } }
            if (!input.agent?.requestApproval) {
              const optionId = pickPermissionOptionId(parsed.options, 'approve')
              return optionId
                ? { outcome: { outcome: 'selected', optionId } }
                : { outcome: { outcome: 'cancelled' } }
            }
            try {
              const result = await input.agent.requestApproval(
                {
                  callId: parsed.toolCallId,
                  tool: 'acp_tool',
                  acp: meta,
                  ...(parsed.options.length ? { options: parsed.options } : {}),
                  ...(parsed.diff ? { diff: parsed.diff } : {}),
                  ...(parsed.diffTruncated ? { diffTruncated: true } : {}),
                },
                input.signal,
              )
              const approved = isToolApproved(result)
              const requestedOptionId = typeof result === 'object' ? result.optionId : undefined
              const explicitOption = requestedOptionId
                ? parsed.options.find((opt) => opt.optionId === requestedOptionId)
                : undefined
              const rejected = !approved || Boolean(explicitOption?.kind?.startsWith('reject'))
              if (rejected) mapper.markToolRejected(parsed.toolCallId)
              const optionId =
                explicitOption?.optionId ??
                pickPermissionOptionId(parsed.options, approved ? 'approve' : 'reject')
              return optionId
                ? { outcome: { outcome: 'selected', optionId } }
                : { outcome: { outcome: 'cancelled' } }
            } catch {
              return { outcome: { outcome: 'cancelled' } }
            }
          },
        })

        let cancelRequested = false
        const onAbort = () => {
          if (cancelRequested) return
          cancelRequested = true
          session.cancel()
        }
        input.signal.addEventListener('abort', onAbort, { once: true })
        if (input.signal.aborted) onAbort()

        const promptPromise = session.prompt(prompt)
        const settleCancelledPrompt = async () => {
          const settled = await Promise.race([
            promptPromise.then(
              () => true,
              () => true,
            ),
            delay(CANCEL_GRACE_MS, false, { ref: false }),
          ])
          if (!settled) await pool.recycleConnection(connection)
          mapper.settlePendingTools('interrupted')
          return mapper.result()
        }

        let removeAbortRace: (() => void) | undefined
        try {
          if (input.signal.aborted) return await settleCancelledPrompt()

          const abortRace = new Promise<'aborted'>((resolveAbort) => {
            const handle = () => resolveAbort('aborted')
            removeAbortRace = () => input.signal.removeEventListener('abort', handle)
            input.signal.addEventListener('abort', handle, { once: true })
          })
          const outcome = await Promise.race([
            promptPromise.then((value) => ({ kind: 'done' as const, value })),
            abortRace.then(() => ({ kind: 'aborted' as const })),
          ])
          if (outcome.kind === 'aborted') return await settleCancelledPrompt()

          const stopReason =
            isObject(outcome.value) && typeof outcome.value.stopReason === 'string'
              ? outcome.value.stopReason
              : 'end_turn'
          const cancelled = stopReason === 'cancelled'
          mapper.settlePendingTools(cancelled ? 'interrupted' : 'completed')
          if (!cancelled) mapper.commitFinalMessage()
          return mapper.result()
        } finally {
          removeAbortRace?.()
          input.signal.removeEventListener('abort', onAbort)
        }
      } catch (error) {
        mapper.settlePendingTools('interrupted')
        if (input.signal.aborted) return mapper.result()
        throw classifyAcpError(error, 'ACP 代理执行失败')
      } finally {
        unregisterHooks?.()
        releaseBusy()
      }
    },

    deleteConversation(conversationId: string): Promise<void> {
      conversationSessions.delete(conversationId)
      return Promise.resolve()
    },

    async close(): Promise<void> {
      conversationSessions.clear()
      await pool.close()
    },
  }
}
