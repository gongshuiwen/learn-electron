import type { AcpMcpServerSpec, McpCallResult, McpRunToolsResolution } from '@ashore/agent-runtime'

/** Application port for ChatService / RunExecutor to consume MCP without coupling to server/mcp. */
export interface McpToolProvider {
  isStdioEnabled(): boolean
  assertServerIdsExist(ids: readonly string[]): string[]
  resolveForRun(serverIds: readonly string[], signal: AbortSignal): Promise<McpRunToolsResolution>
  resolveAcpMcpSpecs(serverIds: readonly string[]): AcpMcpServerSpec[]
  callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    options: { signal: AbortSignal; timeoutMs: number },
  ): Promise<McpCallResult>
}
