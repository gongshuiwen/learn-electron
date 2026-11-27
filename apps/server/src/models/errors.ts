export type ModelServiceErrorCode =
  | 'shutting_down'
  | 'engine_disabled'
  | 'connection_busy'
  | 'connection_identity_changed'
  | 'provider_not_found'
  | 'connection_not_found'
  | 'model_unavailable'
  | 'authorization_active'
  | 'login_pending'
  | 'login_not_found'

export class ModelServiceError extends Error {
  constructor(
    readonly code: ModelServiceErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
  }
}
