import type { ServerResponse } from 'node:http'
import type { FastifyReply } from 'fastify'
import {
  httpOperations,
  type ConversationActivityEvent,
  type RunEvent,
} from '../contracts/index.ts'
import type { ChatService } from '../chat/index.ts'

const MAX_STREAM_BUFFER = 1024 * 1024

function writeSseFrame(response: ServerResponse, frame: string): void {
  if (response.destroyed || response.writableEnded) return
  if (response.writableLength > MAX_STREAM_BUFFER) {
    response.destroy()
    return
  }
  response.write(frame)
}

function formatRunFrame(event: RunEvent): string {
  return `id: ${event.sequence}\ndata: ${JSON.stringify(event)}\n\n`
}

function formatActivityFrame(event: ConversationActivityEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`
}

function closeStream(response: ServerResponse): (error?: Error) => void {
  return (error) => {
    if (error) response.destroy()
    else response.end()
  }
}

function openSseStream(
  reply: FastifyReply,
  status: number,
  unsubscribe: () => void,
  initialFrame: string,
  keepAlive: boolean,
): void {
  const response = reply.raw
  if (response.destroyed) {
    unsubscribe()
    reply.hijack()
    return
  }
  response.once('close', unsubscribe)
  reply.hijack()
  response.writeHead(status, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive',
  })
  response.flushHeaders()
  writeSseFrame(response, initialFrame)
  if (!keepAlive) {
    response.end()
    return
  }
  const heartbeat = setInterval(() => writeSseFrame(response, ': heartbeat\n\n'), 15_000)
  heartbeat.unref()
  response.once('close', () => clearInterval(heartbeat))
}

export async function streamRun(chat: ChatService, id: string, reply: FastifyReply): Promise<void> {
  const response = reply.raw
  const subscription = await chat.subscribe(id, {
    event: (event) => writeSseFrame(response, formatRunFrame(event)),
    close: closeStream(response),
  })
  openSseStream(
    reply,
    httpOperations.streamRunEvents.successStatus,
    subscription.unsubscribe,
    formatRunFrame(subscription.snapshot),
    subscription.active,
  )
}

export function streamConversationActivities(chat: ChatService, reply: FastifyReply): void {
  const response = reply.raw
  const subscription = chat.subscribeConversationActivities({
    event: (event) => writeSseFrame(response, formatActivityFrame(event)),
    close: closeStream(response),
  })
  openSseStream(
    reply,
    httpOperations.streamConversationEvents.successStatus,
    subscription.unsubscribe,
    formatActivityFrame(subscription.snapshot),
    true,
  )
}
