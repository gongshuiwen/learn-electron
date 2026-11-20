import type { FastifyInstance } from 'fastify'
import { isObject } from '@learn-electron/model-connections'
import {
  parseStartRun,
  parseRegenerateRun,
  parseUpdateConversation,
  parseCreateConversation,
  parseMovePinnedConversation,
  parseModelRef,
  parseApproval,
} from './request-parsers.ts'
import { httpOperations as operations } from '../contracts/index.ts'
import type { ChatService } from '../chat/index.ts'
import { HttpError } from './errors.ts'
import type { ModelService } from '../models/index.ts'
import { streamRun } from './events.ts'
import { methodNotAllowed, parse, readJson, type IdParams } from './shared.ts'

export function registerChatRoutes(
  app: FastifyInstance,
  chat: ChatService,
  models: ModelService | undefined,
): void {
  app.route({
    method: operations.getMeta.method,
    url: operations.getMeta.url,
    handler: async () => chat.meta(),
  })

  app.route({
    method: operations.listProjects.method,
    url: operations.listProjects.url,
    handler: () => chat.listProjects(),
  })

  app.all(operations.listConversations.url, async (request, reply) => {
    if (request.method === operations.listConversations.method) return chat.listConversations()
    if (request.method === operations.createConversation.method) {
      const body = request.headers['content-type'] ? await readJson(request.raw) : {}
      return reply
        .code(operations.createConversation.successStatus)
        .send(await chat.createConversation(parse(parseCreateConversation, body)))
    }
    return methodNotAllowed()
  })

  app.all<IdParams<'getConversation'>>(operations.getConversation.url, async (request, reply) => {
    const { id } = request.params
    if (request.method === operations.getConversation.method) return chat.getConversation(id)
    if (request.method === operations.updateConversation.method)
      return chat.updateConversation(
        id,
        parse(parseUpdateConversation, await readJson(request.raw)),
      )
    if (request.method === operations.deleteConversation.method) {
      await chat.deleteConversation(id)
      return reply.code(operations.deleteConversation.successStatus).send()
    }
    return methodNotAllowed()
  })

  app.all<IdParams<'movePinnedConversation'>>(
    operations.movePinnedConversation.url,
    async (request) => {
      if (request.method !== operations.movePinnedConversation.method) return methodNotAllowed()
      return chat.movePinnedConversation(
        request.params.id,
        parse(parseMovePinnedConversation, await readJson(request.raw)),
      )
    },
  )

  app.all<IdParams<'selectConversationModel'>>(
    operations.selectConversationModel.url,
    async (request) => {
      if (request.method !== operations.selectConversationModel.method) return methodNotAllowed()
      if (!models) throw new HttpError(409, 'engine_disabled', '当前引擎不支持模型选择')
      return chat.selectConversationModel(
        request.params.id,
        parse(parseModelRef, await readJson(request.raw)),
      )
    },
  )

  app.all<IdParams<'startRun'>>(operations.startRun.url, async (request, reply) => {
    if (request.method !== operations.startRun.method) return methodNotAllowed()
    const body = parse(
      parseStartRun,
      await readJson(request.raw, {
        maxBytes: operations.startRun.maxBodyBytes,
        accepts: (value) =>
          isObject(value) && Array.isArray(value.attachments) && value.attachments.length > 0,
      }),
    )
    return reply
      .code(operations.startRun.successStatus)
      .send(await chat.startRun(request.params.id, body))
  })

  app.all<IdParams<'regenerateRun'>>(operations.regenerateRun.url, async (request, reply) => {
    if (request.method !== operations.regenerateRun.method) return methodNotAllowed()
    const body = parse(parseRegenerateRun, await readJson(request.raw))
    return reply
      .code(operations.regenerateRun.successStatus)
      .send(await chat.regenerateRun(request.params.id, body))
  })

  app.all<IdParams<'cancelRun'>>(operations.cancelRun.url, (request) => {
    if (request.method === operations.cancelRun.method) return chat.cancelRun(request.params.id)
    chat.getRun(request.params.id)
    return methodNotAllowed()
  })

  app.all<IdParams<'decideApproval'>>(operations.decideApproval.url, async (request, reply) => {
    if (request.method !== operations.decideApproval.method) return methodNotAllowed()
    chat.decideApproval(request.params.id, parse(parseApproval, await readJson(request.raw)))
    return reply.code(operations.decideApproval.successStatus).send()
  })

  app.all<IdParams<'streamRunEvents'>>(operations.streamRunEvents.url, async (request, reply) => {
    if (request.method === operations.streamRunEvents.method)
      return streamRun(chat, request.params.id, reply)
    chat.getRun(request.params.id)
    return methodNotAllowed()
  })
}
