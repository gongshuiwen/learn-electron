import type { FastifyInstance } from 'fastify'
import { httpOperations as operations } from '../../contracts/index.ts'
import type { ModelService } from '../../models/index.ts'
import type { ChatGPTProvider } from '../../providers/chatgpt/index.ts'
import { HttpError } from '../errors.ts'
import { methodNotAllowed, type IdParams } from '../shared.ts'

export function registerChatGPTRoutes(
  app: FastifyInstance,
  models: ModelService | undefined,
  chatgpt: ChatGPTProvider | undefined,
): void {
  function requireChatGPT(id: string): ChatGPTProvider {
    if (!models) throw new HttpError(409, 'engine_disabled', '演示模式不支持模型供应商配置')
    if (!chatgpt) throw new HttpError(409, 'engine_disabled', '当前引擎不支持授权')
    const instance = models.status().instances.find((item) => item.id === id)
    if (!instance) throw new HttpError(404, 'provider_not_found', '模型供应商实例不存在')
    if (instance.kind !== 'chatgpt')
      throw new HttpError(409, 'auth_unsupported', '该实例不支持网页登录')
    return chatgpt
  }

  app.all<IdParams<'beginProviderLogin'>>(
    operations.beginProviderLogin.url,
    async (request, reply) => {
      const provider = requireChatGPT(request.params.id)
      if (request.method === operations.beginProviderLogin.method)
        return reply
          .code(operations.beginProviderLogin.successStatus)
          .send(await provider.beginLogin(request.params.id))
      return methodNotAllowed()
    },
  )

  app.all<IdParams<'logoutProvider'>>(operations.logoutProvider.url, async (request) => {
    const provider = requireChatGPT(request.params.id)
    if (request.method === operations.logoutProvider.method)
      return provider.logout(request.params.id)
    return methodNotAllowed()
  })

  app.all<IdParams<'getLoginAttempt'>>(operations.getLoginAttempt.url, (request) => {
    if (!chatgpt) throw new HttpError(409, 'engine_disabled', '演示模式不支持登录')
    if (request.method === operations.getLoginAttempt.method)
      return chatgpt.login(request.params.id)
    return methodNotAllowed()
  })

  app.all<IdParams<'cancelLoginAttempt'>>(
    operations.cancelLoginAttempt.url,
    async (request, reply) => {
      if (!chatgpt) throw new HttpError(409, 'engine_disabled', '演示模式不支持登录')
      if (request.method !== operations.cancelLoginAttempt.method) return methodNotAllowed()
      chatgpt.cancelLogin(request.params.id)
      return reply.code(operations.cancelLoginAttempt.successStatus).send()
    },
  )
}
