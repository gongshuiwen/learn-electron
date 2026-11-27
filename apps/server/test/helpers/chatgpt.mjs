import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { getOpenAIModels } from '@learn-electron/agent-runtime'
import { oauthFixture as authFixture } from '../../../../packages/chatgpt-auth/test/helpers/oauth.mjs'

export { finishLogin } from '../../../../packages/chatgpt-auth/test/helpers/oauth.mjs'

export function mockOpenAIOrigin(t, issuer) {
  const originalFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', (input, init) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    )
    return url.origin === 'https://api.openai.com'
      ? originalFetch(`${issuer}${url.pathname}${url.search}`, init)
      : originalFetch(input, init)
  })
}

export async function beginHttpLogin(server, instanceId) {
  if (!instanceId) {
    const providers = await server.json('/model-providers', 'POST', { kind: 'chatgpt' })
    instanceId = providers.instances.at(-1).id
  }
  return server.json(`/model-providers/${instanceId}/auth/attempts`, 'POST')
}

export async function waitHttpLogin(server, attemptId, expected = 'completed') {
  for (let i = 0; i < 200; i++) {
    const result = await server.json(`/model-auth-attempts/${attemptId}`)
    if (result.status !== 'pending') {
      assert.equal(result.status, expected, result.error)
      return result
    }
    await delay(10)
  }
  assert.fail('ChatGPT login did not finish')
}

export async function loginHttpAccount(server, remote, { instanceId, subject } = {}) {
  const attempt = await beginHttpLogin(server, instanceId)
  await remote.authorize(attempt, subject ? { subject } : {})
  const result = await waitHttpLogin(server, attempt.id, 'completed')
  assert.ok(result.instanceId)
  return result.instanceId
}

export async function oauthFixture(t, toolCall) {
  const fixture = await authFixture(t, {
    modelId: (await getOpenAIModels())[0].id,
    async handleRequest(request, response, body) {
      if (new URL(request.url, fixture.issuer).pathname !== '/v1/responses') return false
      fixture.calls++
      const input = JSON.parse(body)
      fixture.requests.push({
        authorization: request.headers.authorization,
        body: input,
      })
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      const emit = (event) => response.write(`data: ${JSON.stringify(event)}\n\n`)
      const call = toolCall?.(input)
      if (call) {
        const item = {
          id: 'fc_fixture',
          type: 'function_call',
          call_id: 'call_fixture',
          name: call.name,
          arguments: '',
          status: 'in_progress',
        }
        emit({ type: 'response.output_item.added', output_index: 0, item })
        const completed = { ...item, arguments: JSON.stringify(call.args), status: 'completed' }
        emit({ type: 'response.output_item.done', output_index: 0, item: completed })
        emit({
          type: 'response.completed',
          response: { id: randomUUID(), status: 'completed', output: [completed] },
        })
        response.end()
        return true
      }
      const item = {
        id: randomUUID(),
        type: 'message',
        role: 'assistant',
        status: 'in_progress',
        content: [],
      }
      emit({ type: 'response.output_item.added', output_index: 0, item })
      const text = fixture.calls === 1 ? '你好，我记住了。' : '你刚才说了你好。'
      emit({
        type: 'response.content_part.added',
        item_id: item.id,
        output_index: 0,
        content_index: 0,
        part: { type: 'output_text', text: '', annotations: [] },
      })
      emit({
        type: 'response.output_text.delta',
        item_id: item.id,
        output_index: 0,
        content_index: 0,
        delta: text,
      })
      if (fixture.holdResponse) {
        fixture.responseGate = Promise.withResolvers()
        await Promise.race([fixture.responseGate.promise, once(response, 'close')])
        if (response.destroyed) return true
      }
      if (fixture.responseError === 'incomplete')
        emit({
          type: 'response.incomplete',
          response: {
            id: randomUUID(),
            status: 'incomplete',
            incomplete_details: { reason: 'max_output_tokens' },
            output: [],
          },
        })
      else if (fixture.responseError)
        emit({
          type: 'response.failed',
          response: { error: { code: fixture.responseError, message: fixture.responseError } },
        })
      else {
        const completed = {
          ...item,
          status: 'completed',
          content: [{ type: 'output_text', text, annotations: [] }],
        }
        emit({ type: 'response.output_item.done', output_index: 0, item: completed })
        emit({
          type: 'response.completed',
          response: {
            id: randomUUID(),
            status: 'completed',
            output: [completed],
            usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 },
          },
        })
      }
      response.end()
      return true
    },
  })
  return Object.assign(fixture, {
    calls: 0,
    requests: [],
    responseError: null,
    holdResponse: false,
    responseGate: null,
  })
}
