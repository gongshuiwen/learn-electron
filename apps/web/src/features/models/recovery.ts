import type { ModelBinding, ModelRef, ModelStatus, Run } from '@/api/generated/schemas'

export type ModelRecoveryAction =
  | { kind: 'open-settings' }
  | { kind: 'check-connection' | 'check-authorization'; target: ModelRef }

type ModelRecovery = {
  replyAction?: ModelRecoveryAction | undefined
  notice?: {
    message: string
    action: ModelRecoveryAction | null
    startOver: boolean
  }
}

export function isModelRepairError(code: string | undefined): boolean {
  return code === 'auth_required' || code === 'permission_missing' || code === 'model_unavailable'
}

export function modelRecovery(
  model: ModelStatus,
  binding: ModelBinding | undefined,
  run: Run | null | undefined,
): ModelRecovery {
  const target = binding?.modelId
    ? { instanceId: binding.instanceId, modelId: binding.modelId }
    : model.target
  const { reason } = model
  const lostConnection = reason === 'context_unavailable' || reason === 'connection_not_found'

  if (model.configured) {
    return {
      replyAction:
        target &&
        !lostConnection &&
        run?.status === 'failed' &&
        isModelRepairError(run.errorCode) &&
        target.instanceId === run.target?.instanceId &&
        target.modelId === run.target.modelId
          ? { kind: 'check-connection', target }
          : undefined,
    }
  }

  const name =
    target && model.model.id === target.modelId && model.model.provider !== 'unconfigured'
      ? `${model.model.provider} · ${model.model.id}`
      : target?.modelId
  const needsAuthorization = model.authMode === 'chatgpt' && reason === 'auth_required'
  let message = name ? `${name} 暂不可用` : '会话模型不可用，请先配置模型。'
  if (reason === 'connection_not_found')
    message = name ? `模型 ${name} 的连接实例已移除` : '会话的连接实例已移除'
  else if (reason === 'context_unavailable') message = '此会话需要新建对话后才能继续'
  else if (needsAuthorization) message = `${name ?? 'ChatGPT'} 需要重新授权`

  const action: ModelRecoveryAction =
    target && !lostConnection
      ? { kind: needsAuthorization ? 'check-authorization' : 'check-connection', target }
      : { kind: 'open-settings' }
  return {
    notice: {
      message,
      action: lostConnection && binding ? null : action,
      startOver: Boolean(binding && (lostConnection || reason === 'model_unavailable')),
    },
  }
}
