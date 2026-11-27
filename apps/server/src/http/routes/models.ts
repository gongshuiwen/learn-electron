import type { FastifyInstance } from 'fastify'
import { httpOperations as operations } from '../../contracts/index.ts'
import { modelAdapters, type ModelService } from '../../models/index.ts'
import { HttpError } from '../errors.ts'
import { methodNotAllowed, parse, readJson, type IdParams } from '../shared.ts'
import {
  parseCreateProvider,
  parseModelRef,
  parseProviderTest,
  parseSaveProvider,
} from './model-parsers.ts'

export function registerModelRoutes(app: FastifyInstance, models: ModelService | undefined): void {
  function requireModels(): ModelService {
    if (!models) throw new HttpError(409, 'engine_disabled', '演示模式不支持模型供应商配置')
    return models
  }

  app.route({
    method: operations.listModelAdapters.method,
    url: operations.listModelAdapters.url,
    handler: () => modelAdapters,
  })

  app.all(operations.getProviders.url, async (request, reply) => {
    if (!models && request.method === operations.getProviders.method)
      return { defaultSelection: null, instances: [], chatgpt: { enabled: false } }
    const service = requireModels()
    if (request.method === operations.getProviders.method) return service.status()
    if (request.method === operations.createProvider.method) {
      const body = parse(parseCreateProvider, await readJson(request.raw))
      return reply
        .code(operations.createProvider.successStatus)
        .send('kind' in body ? await service.createAccount() : await service.save(body))
    }
    return methodNotAllowed()
  })

  app.all<IdParams<'updateProvider'>>(operations.updateProvider.url, async (request) => {
    const service = requireModels()
    if (request.method === operations.updateProvider.method)
      return service.save(parse(parseSaveProvider, await readJson(request.raw)), request.params.id)
    if (request.method === operations.deleteProvider.method)
      return service.remove(request.params.id)
    return methodNotAllowed()
  })

  app.all<IdParams<'listProviderModels'>>(operations.listProviderModels.url, async (request) => {
    const service = requireModels()
    if (request.method === operations.listProviderModels.method)
      return service.models(request.params.id)
    return methodNotAllowed()
  })

  app.all<IdParams<'refreshProviderModels'>>(
    operations.refreshProviderModels.url,
    async (request) => {
      const service = requireModels()
      if (request.method === operations.refreshProviderModels.method)
        return service.refreshModels(request.params.id)
      return methodNotAllowed()
    },
  )

  app.all<IdParams<'testProvider'>>(operations.testProvider.url, async (request, reply) => {
    const service = requireModels()
    if (request.method !== operations.testProvider.method) return methodNotAllowed()
    const { modelId } = parse(parseProviderTest, await readJson(request.raw))
    await service.test(request.params.id, modelId)
    return reply.code(operations.testProvider.successStatus).send()
  })

  app.route({
    method: operations.getModelStatus.method,
    url: operations.getModelStatus.url,
    handler: (request) => requireModels().statusFor(parse(parseModelRef, request.query)),
  })

  app.route({
    method: operations.selectDefaultModel.method,
    url: operations.selectDefaultModel.url,
    handler: async (request) => {
      if (!models) throw new HttpError(409, 'engine_disabled', '当前引擎不支持模型选择')
      return models.select(parse(parseModelRef, await readJson(request.raw)))
    },
  })
}
