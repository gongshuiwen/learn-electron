// Script HTTP/SSE responses for browser scenarios; server tests own run execution
// and persistence guarantees.
export function fakeApi() {
  const conversations = new Map()
  const snapshots = new Map()
  const runs = new Map()
  let configured = true
  let apiVersion = 1
  let snapshotFailures = 0
  let nextId = 0
  let behavior = 'complete'
  let eventReads = 0
  let lastRequest
  let delayedRun
  let nextDelta
  const delayedReads = new Map()
  let clock = Date.now()
  const stamp = () => new Date(++clock).toISOString()
  const clone = (value) => JSON.parse(JSON.stringify(value))
  const event = (snapshot, payload) => ({
    apiVersion: 1,
    conversationId: snapshot.conversation.id,
    runId: snapshot.run.id,
    sequence: snapshot.sequence,
    ...payload,
  })
  const sse = (events) =>
    events.map((value) => `event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`).join('')
  return {
    setBehavior(value) {
      behavior = value
    },
    appendNextDelta(value) {
      nextDelta = value
    },
    setConfigured(value) {
      configured = value
    },
    setApiVersion(value) {
      apiVersion = value
    },
    deferNextRun() {
      let begin
      let resume
      const started = new Promise((resolve) => {
        begin = resolve
      })
      const wait = new Promise((resolve) => {
        resume = resolve
      })
      delayedRun = { begin, wait }
      return { started, resume }
    },
    deferNextRead(path) {
      const started = Promise.withResolvers()
      const gate = Promise.withResolvers()
      delayedReads.set(path, { started, gate })
      return { started: started.promise, resume: gate.resolve }
    },
    get runCount() {
      return runs.size
    },
    get eventReads() {
      return eventReads
    },
    get lastRequest() {
      return lastRequest
    },
    async handle(route) {
      const request = route.request()
      const path = new URL(request.url()).pathname.replace('/api/v1', '')
      const method = request.method()
      const fulfill = async (response) => {
        const delayed = method === 'GET' ? delayedReads.get(path) : undefined
        if (delayed) {
          delayedReads.delete(path)
          delayed.started.resolve(request)
          const replacement = await delayed.gate.promise
          if (replacement) response = replacement
        }
        return route.fulfill(response)
      }
      const json = (body, status = 200) =>
        fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
      if (path === '/model-adapters')
        return json([
          {
            id: 'openai-chat',
            name: 'OpenAI Chat Completions',
            authentication: ['api-key', 'none'],
          },
        ])
      if (path === '/meta')
        return json({
          apiVersion,
          engine: 'mock',
          model: { provider: 'test', id: 'fixture-model' },
          configured,
          selection: null,
          target: null,
          capabilities: { tools: false },
        })
      if (path === '/conversations' && method === 'GET')
        return json(
          [...conversations.values()].sort(
            (left, right) =>
              Number(right.pinned) - Number(left.pinned) ||
              right.updatedAt.localeCompare(left.updatedAt),
          ),
        )
      if (path === '/conversations' && method === 'POST') {
        const conversation = {
          id: `conversation-${++nextId}`,
          title: '新对话',
          createdAt: stamp(),
          updatedAt: stamp(),
          pinned: false,
        }
        conversations.set(conversation.id, conversation)
        snapshots.set(conversation.id, { conversation, messages: [], run: null, sequence: 0 })
        return json(conversation, 201)
      }
      const id = path.split('/')[2]
      if (path.startsWith('/conversations/') && !path.endsWith('/runs')) {
        const snapshot = snapshots.get(id)
        if (!snapshot) return json({ error: { code: 'NOT_FOUND', message: '对话不存在' } }, 404)
        if (method === 'PATCH') {
          const { title, pinned } = request.postDataJSON()
          if (title !== undefined) {
            snapshot.conversation.title = title
            snapshot.conversation.updatedAt = stamp()
          }
          if (pinned !== undefined) snapshot.conversation.pinned = pinned
          return json(snapshot.conversation)
        }
        if (method === 'DELETE') {
          conversations.delete(id)
          snapshots.delete(id)
          return fulfill({ status: 204 })
        }
        if (snapshotFailures) {
          snapshotFailures--
          return route.abort('failed')
        }
        return json(snapshot)
      }
      if (path.endsWith('/runs') && method === 'POST') {
        lastRequest = request.postDataJSON()
        const delay = delayedRun
        delayedRun = undefined
        if (delay) {
          delay.begin()
          await delay.wait
        }
        if (behavior === 'request-error')
          return json({ error: { code: 'MODEL_ERROR', message: '模型服务暂时不可用' } }, 503)
        const requestKey = `${id}:${lastRequest.requestId}`
        const existing = runs.get(requestKey)
        if (existing) return json(existing, 202)
        const snapshot = snapshots.get(id)
        const run = {
          id: `run-${++nextId}`,
          conversationId: id,
          status: 'running',
          createdAt: stamp(),
          updatedAt: stamp(),
        }
        snapshot.run = run
        runs.set(requestKey, run)
        if (behavior === 'snapshot-error-once') snapshotFailures++
        snapshot.messages.push(
          {
            id: `user-${nextId}`,
            role: 'user',
            content: lastRequest.message,
            createdAt: stamp(),
            status: 'complete',
          },
          {
            id: `assistant-${nextId}`,
            role: 'assistant',
            content: '',
            createdAt: stamp(),
            status: 'streaming',
          },
        )
        snapshot.sequence++
        snapshot.conversation.updatedAt = stamp()
        return json(run, 202)
      }
      if (path.startsWith('/runs/')) {
        const snapshot = [...snapshots.values()].find((item) => item.run?.id === id)
        if (!snapshot) return json({ error: { code: 'NOT_FOUND', message: '任务不存在' } }, 404)
        const assistant = snapshot.messages.at(-1)
        if (path.endsWith('/cancel')) {
          snapshot.run.status = 'cancelled'
          assistant.status = 'interrupted'
          snapshot.sequence++
          return json(snapshot.run)
        }
        eventReads++
        if (behavior === 'event-errors') {
          return eventReads === 1
            ? json({ error: { code: 'shutting_down', message: '服务正在停止' } }, 503)
            : json({ error: { code: 'run_not_found', message: '任务不存在' } }, 404)
        }
        const initial = event(snapshot, { type: 'snapshot', snapshot: clone(snapshot) })
        if (behavior === 'incompatible-events') {
          return fulfill({
            contentType: 'text/event-stream',
            body: sse([{ ...initial, apiVersion: 2 }]),
          })
        }
        if (behavior === 'invalid-payload') {
          return fulfill({
            contentType: 'text/event-stream',
            body: sse([
              initial,
              event(snapshot, { type: 'message.delta', messageId: assistant.id }),
            ]),
          })
        }
        const events = [initial]
        if (!assistant.content || nextDelta) {
          const delta =
            nextDelta ?? '**你好**，这是一段回复。<img src="x" onerror="window.__unsafe = true">'
          nextDelta = undefined
          assistant.content += delta
          snapshot.sequence++
          events.push(
            event(snapshot, {
              type: 'message.delta',
              messageId: assistant.id,
              delta,
            }),
          )
        }
        if (behavior === 'complete' || behavior === 'run-error') {
          snapshot.sequence++
          assistant.status = behavior === 'run-error' ? 'interrupted' : 'complete'
          events.push(event(snapshot, { type: 'message.completed', message: clone(assistant) }))
          snapshot.run.status = behavior === 'run-error' ? 'failed' : 'completed'
          if (behavior === 'run-error') snapshot.run.error = '生成过程中发生错误'
          snapshot.sequence++
          events.push(event(snapshot, { type: 'run.updated', run: clone(snapshot.run) }))
        }
        return fulfill({ contentType: 'text/event-stream', body: sse(events) })
      }
      return json({ error: { code: 'NOT_FOUND', message: '未知接口' } }, 404)
    },
  }
}
