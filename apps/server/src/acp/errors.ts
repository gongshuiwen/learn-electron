export type AcpServiceErrorCode =
  | 'invalid_request'
  | 'acp_profile_not_found'
  | 'acp_profile_busy'
  | 'acp_disabled'
  | 'acp_connection_failed'
  | 'acp_auth_required'
  | 'shutting_down'

export class AcpServiceError extends Error {
  constructor(
    readonly code: AcpServiceErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'AcpServiceError'
  }
}
