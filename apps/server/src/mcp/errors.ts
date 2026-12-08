export type McpServiceErrorCode =
  | 'invalid_request'
  | 'mcp_server_not_found'
  | 'mcp_server_busy'
  | 'mcp_stdio_disabled'
  | 'mcp_connection_failed'
  | 'shutting_down'

export class McpServiceError extends Error {
  constructor(
    readonly code: McpServiceErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
  }
}
