import { buildIsolatedEnv } from '../process/index.ts'

/**
 * Builds an isolated process environment for local Stdio MCP servers.
 * Host secrets (such as APP_API_TOKEN or provider API keys) are never inherited.
 */
export function buildMcpStdioEnv(
  extraEnv?: Readonly<Record<string, string>>,
  baseEnv: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  return buildIsolatedEnv({
    ...(extraEnv ? { extraEnv } : {}),
    baseEnv,
    platform,
    includeProxyAndCerts: true,
  })
}
