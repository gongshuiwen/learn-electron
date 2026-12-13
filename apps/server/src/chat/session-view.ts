import {
  BUILTIN_PI_AGENT_ID,
  parseAgentId,
  type AgentId,
  type EngineInfo,
  type EngineSessionContext,
} from '@ashore/agent-runtime'
import type { Conversation, ModelStatus, SessionView } from '../contracts/index.ts'
import type { ModelService } from '../models/index.ts'
import type { AcpAgentProvider } from './acp-port.ts'
import type { EngineResolver } from './engine-registry.ts'
import { ChatError } from './errors.ts'
import type { McpToolProvider } from './mcp-port.ts'

export interface SessionViewDeps {
  engines: EngineResolver
  models?: ModelService | undefined
  mcp?: McpToolProvider | undefined
  acp?: AcpAgentProvider | undefined
  projectRoot: (projectId: string) => string
}

export function engineFallbackStatus(info: EngineInfo): ModelStatus {
  return info.model
    ? { model: info.model, configured: true, selection: null, target: null }
    : {
        model: { provider: 'unconfigured', id: 'unconfigured' },
        configured: false,
        selection: null,
        target: null,
      }
}

async function resolvePiModelStatus(
  conversation: Conversation,
  deps: Pick<SessionViewDeps, 'engines' | 'models'>,
): Promise<ModelStatus> {
  if (!deps.models) return engineFallbackStatus(await deps.engines.defaultEngine().meta())
  const selection = conversation.selection ?? deps.models.defaultSelection()
  if (!conversation.binding) return deps.models.statusFor(selection)
  const binding = conversation.binding
  const unavailable = (reason: string): ModelStatus => ({
    selection,
    target: null,
    model: { provider: 'unavailable', id: binding.modelId ?? 'unknown' },
    configured: false,
    reason,
  })
  if (binding.instanceId === 'env' || !binding.modelId) return unavailable('context_unavailable')
  const target = { instanceId: binding.instanceId, modelId: binding.modelId }
  return deps.models.statusFor(conversation.selection ?? target, target)
}

function tryProjectRoot(
  conversation: Conversation,
  projectRoot: (projectId: string) => string,
): string | undefined {
  if (!conversation.agent?.projectId) return undefined
  try {
    return projectRoot(conversation.agent.projectId)
  } catch {
    return undefined
  }
}

export async function buildSessionView(
  conversation: Conversation,
  deps: SessionViewDeps,
): Promise<{ session: SessionView; model?: ModelStatus }> {
  const agentId = (conversation.agentId ?? BUILTIN_PI_AGENT_ID) as AgentId
  const parsed = parseAgentId(agentId)

  if (parsed.kind === 'acp') {
    const acpEngine = deps.engines.get('acp')
    const summary = deps.acp?.profileSummary(parsed.profileId)
    const caps = deps.acp?.cachedCapabilities(parsed.profileId)
    const acpEnabled = Boolean(deps.acp?.isEnabled() && acpEngine)
    const ready = Boolean(acpEnabled && summary?.enabled)
    const workspaceRoot = tryProjectRoot(conversation, deps.projectRoot)
    const options = acpEnabled
      ? acpEngine?.getSessionOptions?.({
          agentId,
          ...(workspaceRoot ? { workspaceRoot } : {}),
          ...(conversation.externalSessionId
            ? { externalSessionId: conversation.externalSessionId }
            : {}),
          ...(conversation.sessionOptions ? { overrides: conversation.sessionOptions } : {}),
        })
      : undefined
    const supportsMcpHttp = Boolean(deps.mcp && caps?.supportsMcpHttp)
    const supportsMcp = Boolean(deps.mcp && (deps.mcp.isStdioEnabled() || supportsMcpHttp))

    return {
      session: {
        agent: {
          id: agentId,
          kind: 'acp',
          label: summary?.name ?? parsed.profileId,
          ...(summary?.preset ? { preset: summary.preset } : {}),
        },
        ready,
        ...(ready
          ? {}
          : {
              unavailableReason: acpEnabled ? 'acp_profile_unavailable' : 'acp_disabled',
              recoveryTarget: 'acp' as const,
            }),
        capabilities: {
          approvalModel: 'approval_gate',
          supportsImages: Boolean(caps?.supportsImages),
          supportsMcp,
          supportsMcpHttp,
          supportsRegenerate: false,
        },
        ...(options?.length ? { options } : {}),
      },
    }
  }

  const model = await resolvePiModelStatus(conversation, deps)
  const supportsMcp = Boolean(deps.mcp)
  return {
    model,
    session: {
      agent: {
        id: BUILTIN_PI_AGENT_ID,
        kind: 'pi',
        label: '内置 Pi',
      },
      ready: model.configured,
      ...(model.configured
        ? {}
        : {
            ...(model.reason ? { unavailableReason: model.reason } : {}),
            recoveryTarget: 'models' as const,
          }),
      capabilities: {
        approvalModel: 'workspace_tiers',
        supportsImages: Boolean(model.supportsImages),
        supportsMcp,
        supportsMcpHttp: supportsMcp,
        supportsRegenerate: !conversation.agent,
      },
    },
  }
}

export async function applySessionOption(
  conversation: Conversation,
  workspaceRoot: string | undefined,
  optionId: string,
  value: string,
  deps: Pick<SessionViewDeps, 'engines' | 'acp'>,
): Promise<void> {
  const agentId = (conversation.agentId ?? BUILTIN_PI_AGENT_ID) as AgentId
  const parsed = parseAgentId(agentId)
  if (parsed.kind !== 'acp') {
    throw new ChatError('engine_disabled', '当前代理会话不支持调整会话配置')
  }
  const engine = deps.engines.get('acp')
  if (!deps.acp || !engine?.setSessionOption) {
    throw new ChatError('engine_disabled', '当前运行模式未启用本地 ACP 代理')
  }
  deps.acp.assertProfileUsable(parsed.profileId)

  const ctx: EngineSessionContext = {
    agentId,
    ...(workspaceRoot ? { workspaceRoot } : {}),
    ...(conversation.externalSessionId
      ? { externalSessionId: conversation.externalSessionId }
      : {}),
    ...(conversation.sessionOptions ? { overrides: conversation.sessionOptions } : {}),
  }

  let appliedLive = false
  if (workspaceRoot && conversation.externalSessionId) {
    const liveUpdated = await engine.setSessionOption(ctx, optionId, value)
    appliedLive = Boolean(liveUpdated?.length)
  }

  if (!appliedLive) {
    const known = engine.getSessionOptions?.(ctx)
    const option = known?.find((item) => item.id === optionId)
    if (option && !option.options.some((choice) => choice.value === value)) {
      throw new ChatError('invalid_request', '所选会话配置值无效')
    }
  }
}
