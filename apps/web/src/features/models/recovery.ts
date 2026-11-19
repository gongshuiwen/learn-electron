import type { ModelBinding, ModelRef, ModelStatus, Run } from '@/api/generated/schemas'
import { settingsRoutes } from '@/features/settings/routes'

export function isModelRepairError(code: string | undefined): boolean {
  return code === 'auth_required' || code === 'permission_missing' || code === 'model_unavailable'
}

function repairHref({ instanceId, modelId }: ModelRef, account = false): string {
  const params = new URLSearchParams({ instance: instanceId, model: modelId })
  return `${account ? settingsRoutes.accounts : settingsRoutes.models}?${params.toString()}`
}

export function modelRecovery(
  model: ModelStatus,
  binding: ModelBinding | undefined,
  run: Run | null | undefined,
) {
  const target = binding?.modelId
    ? { instanceId: binding.instanceId, modelId: binding.modelId }
    : model.target
  const { reason } = model
  const lostConnection = reason === 'context_unavailable' || reason === 'connection_not_found'

  if (model.configured) {
    return {
      replyHref:
        target &&
        !lostConnection &&
        run?.status === 'failed' &&
        isModelRepairError(run.errorCode) &&
        target.instanceId === run.target?.instanceId &&
        target.modelId === run.target.modelId
          ? repairHref(target)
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

  const href = target && !lostConnection ? repairHref(target, needsAuthorization) : undefined
  return {
    notice: {
      message,
      link:
        lostConnection && binding
          ? null
          : {
              href: href ?? settingsRoutes.models,
              label: href ? (needsAuthorization ? '检查授权' : '检查连接') : '打开设置',
            },
      startOver: Boolean(binding && (lostConnection || reason === 'model_unavailable')),
    },
  }
}
