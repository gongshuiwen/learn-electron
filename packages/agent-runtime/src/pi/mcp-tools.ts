import { createHash } from 'node:crypto'
import { defineTool } from '@earendil-works/pi-coding-agent'
import type { TSchema } from 'typebox'
import {
  isMcpToolReadOnly,
  MAX_MCP_TOOL_ARGS_PREVIEW_BYTES,
  MAX_MCP_TOOLS_PER_RUN,
  mcpToolAllowedInMode,
  mcpToolRequiresApproval,
  normalizeApprovalOutcome,
  type EngineRunInput,
  type McpResolvedTool,
  type McpToolStepMeta,
  type ToolApprovalOutcome,
} from '../contracts/index.ts'
import { truncateUtf8Middle } from '../mcp/index.ts'
import type { ConcurrencyLimiter } from './concurrency.ts'

const MAX_TOOL_NAME_LENGTH = 64

function sanitizeSegment(value: string): string {
  const cleaned = value
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
  return cleaned || 'server'
}

export function createMcpToolName(
  serverId: string,
  serverName: string,
  toolName: string,
  taken: ReadonlySet<string>,
): string {
  const base = `mcp__${sanitizeSegment(serverName)}__${sanitizeSegment(toolName)}`
  if (base.length <= MAX_TOOL_NAME_LENGTH && !taken.has(base)) return base
  const hash = createHash('sha256').update(`${serverId}\0${toolName}`).digest('hex').slice(0, 8)
  const prefix = base.slice(0, MAX_TOOL_NAME_LENGTH - hash.length - 1)
  return `${prefix}_${hash}`
}

function serializeArgsPreview(args: Record<string, unknown>): {
  argsPreview?: string
  argsTruncated?: boolean
} {
  if (!Object.keys(args).length) return {}
  let serialized: string
  try {
    serialized = JSON.stringify(args, null, 2)
  } catch {
    return { argsPreview: '[参数无法序列化]' }
  }
  const { text, truncated } = truncateUtf8Middle(serialized, MAX_MCP_TOOL_ARGS_PREVIEW_BYTES)
  return {
    argsPreview: text,
    ...(truncated ? { argsTruncated: true } : {}),
  }
}

function toToolParameters(inputSchema: Record<string, unknown>): TSchema {
  return {
    ...inputSchema,
    type: typeof inputSchema.type === 'string' ? inputSchema.type : 'object',
    ...(inputSchema.properties === undefined ? { properties: {} } : {}),
  }
}

function normalizeArgs(params: unknown): Record<string, unknown> {
  return params && typeof params === 'object' && !Array.isArray(params)
    ? (params as Record<string, unknown>)
    : {}
}

function buildStepMeta(tool: McpResolvedTool, args: Record<string, unknown>): McpToolStepMeta {
  const preview = serializeArgsPreview(args)
  return {
    serverId: tool.serverId,
    serverName: tool.serverName,
    toolName: tool.name,
    ...(preview.argsPreview !== undefined ? { argsPreview: preview.argsPreview } : {}),
    ...(preview.argsTruncated ? { argsTruncated: true } : {}),
    ...(tool.annotations?.readOnlyHint !== undefined
      ? { readOnlyHint: tool.annotations.readOnlyHint }
      : {}),
    ...(tool.annotations?.destructiveHint !== undefined
      ? { destructiveHint: tool.annotations.destructiveHint }
      : {}),
  }
}

export function createMcpPiTools(
  agent: NonNullable<EngineRunInput['agent']>,
  runSignal: AbortSignal,
  options: {
    supportsImages: boolean
    reservedNames?: ReadonlySet<string>
    limiter?: ConcurrencyLimiter
  },
) {
  const mcp = agent.mcp
  if (!mcp?.tools.length) return []

  const mode = agent.workspaceRoot ? agent.executionMode : undefined
  const taken = new Set<string>(options.reservedNames ?? [])
  const allowed = mcp.tools
    .filter((tool) => mcpToolAllowedInMode(mode, tool.annotations))
    .slice(0, MAX_MCP_TOOLS_PER_RUN)

  return allowed.map((tool) => {
    const toolName = createMcpToolName(tool.serverId, tool.serverName, tool.name, taken)
    taken.add(toolName)
    const label = `${tool.serverName}/${tool.name}`
    const description =
      tool.description?.trim() ||
      tool.title?.trim() ||
      `MCP tool ${tool.name} from ${tool.serverName}`
    const requiresApproval = mcpToolRequiresApproval(tool.approvalPolicy, mode, tool.annotations)
    const parallelReadOnly = isMcpToolReadOnly(tool.annotations) && !requiresApproval

    return defineTool({
      name: toolName,
      label,
      description,
      parameters: toToolParameters(tool.inputSchema),
      executionMode: parallelReadOnly ? 'parallel' : 'sequential',
      async execute(callId, params, signal) {
        const combined = signal ? AbortSignal.any([runSignal, signal]) : runSignal
        combined.throwIfAborted()
        const rawArgs = normalizeArgs(params)
        const stepMeta = buildStepMeta(tool, rawArgs)
        const finish = (extra: {
          status: 'completed' | 'failed' | 'interrupted'
          summary?: string
          output?: string
        }) =>
          agent.onToolEvent({ type: 'finished', callId, tool: 'mcp_tool', mcp: stepMeta, ...extra })
        agent.onToolEvent({ type: 'started', callId, tool: 'mcp_tool', mcp: stepMeta })
        combined.throwIfAborted()

        if (!parallelReadOnly && agent.requestApproval) {
          let approvalOutcome: ToolApprovalOutcome
          try {
            approvalOutcome = normalizeApprovalOutcome(
              await agent.requestApproval(
                { callId, tool: 'mcp_tool', mcp: stepMeta, approvalPolicy: tool.approvalPolicy },
                combined,
              ),
            )
          } catch (error) {
            if (combined.aborted) {
              finish({ status: 'interrupted' })
              combined.throwIfAborted()
            }
            finish({
              status: 'failed',
              summary: error instanceof Error ? error.message : '审批失败',
            })
            throw error
          }
          if (approvalOutcome !== 'approve') {
            combined.throwIfAborted()
            return {
              content: [
                {
                  type: 'text' as const,
                  text:
                    approvalOutcome === 'superseded'
                      ? '用户已通过插话调整要求，此待审批工具调用已取代取消，请按最新插话继续。'
                      : '用户拒绝了此工具调用。',
                },
              ],
              details: {},
            }
          }
        } else if (!parallelReadOnly && requiresApproval) {
          const message = '当前会话未启用 MCP 审批通道，已阻止调用'
          finish({ status: 'failed', summary: message })
          throw new Error(message)
        }

        let result
        try {
          const invoke = () =>
            mcp.callTool(tool.serverId, tool.name, rawArgs, {
              signal: combined,
              timeoutMs: tool.timeoutMs,
            })
          result = await (parallelReadOnly && options.limiter
            ? options.limiter.run(combined, invoke)
            : invoke())
        } catch (error) {
          if (combined.aborted) {
            finish({ status: 'interrupted' })
            combined.throwIfAborted()
          }
          const message = error instanceof Error ? error.message : 'MCP 工具调用失败'
          finish({ status: 'failed', summary: message })
          throw new Error(message, { cause: error })
        }

        const summary = result.isError
          ? '工具返回错误'
          : result.outputTruncated
            ? '调用完成（输出已截断）'
            : '调用完成'
        finish({
          status: result.isError ? 'failed' : 'completed',
          summary,
          ...(result.textOutput ? { output: result.textOutput } : {}),
        })
        combined.throwIfAborted()

        const modelContent = result.content.map((block) => {
          if (block.type === 'image' && !options.supportsImages) {
            return {
              type: 'text' as const,
              text: `[image ${block.mimeType} omitted: current model does not support image input]`,
            }
          }
          return block
        })

        if (result.isError) {
          throw new Error(result.textOutput || `MCP tool ${label} returned an error`)
        }
        return { content: modelContent, details: {} }
      },
    })
  })
}
