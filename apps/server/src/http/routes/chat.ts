import type { IncomingMessage } from 'node:http'
import type { FastifyInstance } from 'fastify'
import type { ChatService } from '../../chat/index.ts'
import { httpOperations as operations } from '../../contracts/index.ts'
import { isObject } from '../../infra/index.ts'
import { HttpError } from '../errors.ts'
import { streamConversationActivities, streamRun } from '../events.ts'
import { methodNotAllowed, parse, readJson, type IdParams } from '../shared.ts'
import {
  parseApproval,
  parseCommitRunSteers,
  parseCreateConversation,
  parseCreateRunSteer,
  parseMovePinnedConversation,
  parseRegenerateRun,
  parseRequestId,
  parseSetConversationOption,
  parseStartConversationRun,
  parseStartRun,
  parseUpdateConversation,
  parseUpdateProject,
  parseUpdateRunSteer,
} from './chat-parsers.ts'
import { parseModelRef } from './model-parsers.ts'

function readRunJson(request: IncomingMessage, maxBytes: number): Promise<unknown> {
  return readJson(request, {
    maxBytes,
    accepts: (value) =>
      isObject(value) && Array.isArray(value.attachments) && value.attachments.length > 0,
  })
}

export function registerChatRoutes(
  app: FastifyInstance,
  chat: ChatService,
  hasModels: boolean,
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

  app.all<IdParams<'updateProject'>>(operations.updateProject.url, async (request, reply) => {
    const { id } = request.params
    if (request.method === operations.updateProject.method)
      return chat.updateProject(id, parse(parseUpdateProject, await readJson(request.raw)))
    if (request.method === operations.deleteProject.method) {
      await chat.deleteProject(id)
      return reply.code(operations.deleteProject.successStatus).send()
    }
    return methodNotAllowed()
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

  app.all(operations.streamConversationEvents.url, (request, reply) => {
    if (request.method === operations.streamConversationEvents.method) {
      streamConversationActivities(chat, reply)
      return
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
      if (!hasModels) throw new HttpError(409, 'engine_disabled', '当前引擎不支持模型选择')
      return chat.selectConversationModel(
        request.params.id,
        parse(parseModelRef, await readJson(request.raw)),
      )
    },
  )

  app.all<IdParams<'setConversationOption'>>(
    operations.setConversationOption.url,
    async (request) => {
      if (request.method !== operations.setConversationOption.method) return methodNotAllowed()
      return chat.setConversationOption(
        request.params.id,
        parse(parseSetConversationOption, await readJson(request.raw)),
      )
    },
  )

  app.all<IdParams<'startRun'>>(operations.startRun.url, async (request, reply) => {
    if (request.method !== operations.startRun.method) return methodNotAllowed()
    const body = parse(
      parseStartRun,
      await readRunJson(request.raw, operations.startRun.maxBodyBytes),
    )
    return reply
      .code(operations.startRun.successStatus)
      .send(await chat.startRun(request.params.id, body))
  })

  app.all(operations.startConversationRun.url, async (request, reply) => {
    if (request.method !== operations.startConversationRun.method) return methodNotAllowed()
    const body = parse(
      parseStartConversationRun,
      await readRunJson(request.raw, operations.startConversationRun.maxBodyBytes),
    )
    return reply
      .code(operations.startConversationRun.successStatus)
      .send(await chat.startConversationRun(body))
  })

  app.all<IdParams<'getDraftRun'>>(operations.getDraftRun.url, (request) => {
    if (request.method !== operations.getDraftRun.method) return methodNotAllowed()
    return chat.getDraftRun(parse(parseRequestId, request.params.id))
  })

  app.all<IdParams<'getSubmittedRun'>>(operations.getSubmittedRun.url, (request) => {
    if (request.method !== operations.getSubmittedRun.method) return methodNotAllowed()
    return chat.getSubmittedRun(request.params.id, parse(parseRequestId, request.params.requestId))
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

  app.all<IdParams<'createRunSteer'>>(operations.createRunSteer.url, async (request, reply) => {
    if (request.method !== operations.createRunSteer.method) return methodNotAllowed()
    const body = parse(parseCreateRunSteer, await readJson(request.raw))
    return reply
      .code(operations.createRunSteer.successStatus)
      .send(await chat.createRunSteer(request.params.id, body))
  })

  app.all<IdParams<'commitRunSteers'>>(operations.commitRunSteers.url, async (request, reply) => {
    if (request.method !== operations.commitRunSteers.method) return methodNotAllowed()
    const raw = request.headers['content-type'] ? await readJson(request.raw) : {}
    const body = parse(parseCommitRunSteers, raw)
    return reply
      .code(operations.commitRunSteers.successStatus)
      .send(await chat.commitRunSteers(request.params.id, body))
  })

  app.all<IdParams<'updateRunSteer'>>(operations.updateRunSteer.url, async (request, reply) => {
    const { id, steerId } = request.params
    if (request.method === operations.updateRunSteer.method) {
      const body = parse(parseUpdateRunSteer, await readJson(request.raw))
      return chat.updateRunSteer(id, steerId, body)
    }
    if (request.method === operations.deleteRunSteer.method) {
      chat.deleteRunSteer(id, steerId)
      return reply.code(operations.deleteRunSteer.successStatus).send()
    }
    return methodNotAllowed()
  })

  app.all<IdParams<'streamRunEvents'>>(operations.streamRunEvents.url, async (request, reply) => {
    if (request.method === operations.streamRunEvents.method)
      return streamRun(chat, request.params.id, reply)
    chat.getRun(request.params.id)
    return methodNotAllowed()
  })
}
