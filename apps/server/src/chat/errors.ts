export type ChatErrorCode =
  | 'conversation_not_found'
  | 'conversation_deleted'
  | 'submission_not_found'
  | 'project_not_found'
  | 'project_busy'
  | 'run_not_found'
  | 'conversation_busy'
  | 'reply_not_regenerable'
  | 'pin_order_conflict'
  | 'idempotency_conflict'
  | 'engine_not_configured'
  | 'engine_disabled'
  | 'storage_unavailable'
  | 'shutting_down'
  | 'connection_changed'
  | 'workspace_unavailable'
  | 'approval_unavailable'
  | 'attachment_unsupported'
  | 'execution_mode_unsupported'
  | 'execution_mode_changed'
  | 'mcp_selection_changed'
  | 'run_not_active'
  | 'prose_already_streaming'
  | 'steer_already_committed'
  | 'steer_queue_full'
  | 'invalid_request'

export class ChatError extends Error {
  constructor(
    readonly code: ChatErrorCode,
    message: string,
  ) {
    super(message)
  }
}
