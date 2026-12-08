import type { FastifyInstance } from 'fastify'
import { httpOperations as operations, parseSchema } from '../../contracts/index.ts'
import type { McpService } from '../../mcp/index.ts'
import { HttpError } from '../errors.ts'
import { methodNotAllowed, parse, readJson, type IdParams } from '../shared.ts'

const parseSaveMcpServer = (value: unknown) =>
  parseSchema('SaveMcpServerRequest', value, 'MCP 服务器配置无效')

export function registerMcpRoutes(app: FastifyInstance, mcp: McpService | undefined): void {
  function requireMcp(): McpService {
    if (!mcp) throw new HttpError(409, 'engine_disabled', '演示模式不支持 MCP 服务器配置')
    return mcp
  }

  app.all(operations.getMcpServers.url, async (request, reply) => {
    if (!mcp && request.method === operations.getMcpServers.method) {
      return { enabled: false, stdioEnabled: false, servers: [] }
    }
    const service = requireMcp()
    if (request.method === operations.getMcpServers.method) return service.status()
    if (request.method === operations.createMcpServer.method) {
      const body = parse(parseSaveMcpServer, await readJson(request.raw))
      return reply.code(operations.createMcpServer.successStatus).send(await service.save(body))
    }
    return methodNotAllowed()
  })

  app.all<IdParams<'updateMcpServer'>>(operations.updateMcpServer.url, async (request) => {
    const service = requireMcp()
    if (request.method === operations.updateMcpServer.method) {
      return service.save(parse(parseSaveMcpServer, await readJson(request.raw)), request.params.id)
    }
    if (request.method === operations.deleteMcpServer.method) {
      return service.remove(request.params.id)
    }
    return methodNotAllowed()
  })

  app.all<IdParams<'testMcpServer'>>(operations.testMcpServer.url, async (request) => {
    const service = requireMcp()
    if (request.method !== operations.testMcpServer.method) return methodNotAllowed()
    return service.test(request.params.id)
  })

  app.all<IdParams<'reconnectMcpServer'>>(operations.reconnectMcpServer.url, async (request) => {
    const service = requireMcp()
    if (request.method !== operations.reconnectMcpServer.method) return methodNotAllowed()
    return service.reconnect(request.params.id)
  })
}
