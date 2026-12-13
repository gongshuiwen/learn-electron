import type { FastifyInstance } from 'fastify'
import type { AcpService } from '../../acp/index.ts'
import { httpOperations as operations, parseSchema } from '../../contracts/index.ts'
import { HttpError } from '../errors.ts'
import { methodNotAllowed, parse, readJson, type IdParams } from '../shared.ts'

const parseSaveAcpAgent = (value: unknown) =>
  parseSchema('SaveAcpAgentRequest', value, 'ACP 代理配置无效')

export function registerAcpRoutes(app: FastifyInstance, acp: AcpService | undefined): void {
  function requireAcp(): AcpService {
    if (!acp) throw new HttpError(409, 'engine_disabled', '演示模式不支持 ACP 代理配置')
    return acp
  }

  app.all(operations.getAcpAgents.url, async (request, reply) => {
    if (!acp && request.method === operations.getAcpAgents.method) {
      return { enabled: false, profiles: [] }
    }
    const service = requireAcp()
    if (request.method === operations.getAcpAgents.method) return service.status()
    if (request.method === operations.createAcpAgent.method) {
      const body = parse(parseSaveAcpAgent, await readJson(request.raw))
      return reply.code(operations.createAcpAgent.successStatus).send(await service.save(body))
    }
    return methodNotAllowed()
  })

  app.all<IdParams<'updateAcpAgent'>>(operations.updateAcpAgent.url, async (request) => {
    const service = requireAcp()
    if (request.method === operations.updateAcpAgent.method) {
      return service.save(parse(parseSaveAcpAgent, await readJson(request.raw)), request.params.id)
    }
    if (request.method === operations.deleteAcpAgent.method) {
      return service.remove(request.params.id)
    }
    return methodNotAllowed()
  })

  app.all<IdParams<'testAcpAgent'>>(operations.testAcpAgent.url, async (request) => {
    const service = requireAcp()
    if (request.method !== operations.testAcpAgent.method) return methodNotAllowed()
    return service.test(request.params.id)
  })
}
