// Script HTTP/SSE responses for browser scenarios; server tests own run execution
// and persistence guarantees.
export function fakeApi() {
  const conversations = new Map()
  const projects = new Map()
  const snapshots = new Map()
  const runs = new Map()
  let pins = []
  let configured = true
  let apiVersion = 1
  let projectTools = false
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
  const list = () => [
    ...pins.map((id) => conversations.get(id)),
    ...[...conversations.values()]
      .filter((item) => !item.pinned)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
  ]
  return {
    enableProjects() {
      projectTools = true
    },
    registerProject(id, name) {
      projects.set(id, { id, name })
      return id
    },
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
          engine: projectTools ? 'pi' : 'mock',
          model: { provider: 'test', id: 'fixture-model' },
          configured,
          selection: null,
          target: null,
          capabilities: { tools: projectTools },
        })
      if (path === '/projects' && method === 'GET') return json([...projects.values()])
      if (path === '/conversations' && method === 'GET') return json(list())
      if (path === '/conversations' && method === 'POST') {
        const project = projects.get(request.postDataJSON()?.projectId)
        const conversation = {
          id: `conversation-${++nextId}`,
          title: project?.name ?? '新对话',
          createdAt: stamp(),
          updatedAt: stamp(),
          pinned: false,
          ...(project ? { agent: { projectId: project.id, workspaceName: project.name } } : {}),
        }
        conversations.set(conversation.id, conversation)
        snapshots.set(conversation.id, { conversation, messages: [], run: null, sequence: 0 })
        return json(conversation, 201)
      }
      const id = path.split('/')[2]
      if (path.endsWith('/pin-order') && method === 'PUT') {
        const { targetId, position } = request.postDataJSON()
        if (!pins.includes(id) || !pins.includes(targetId))
          return json(
            { error: { code: 'pin_order_conflict', message: '置顶列表已变化，请重新调整顺序。' } },
            409,
          )
        if (id !== targetId) {
          pins = pins.filter((pin) => pin !== id)
          pins.splice(pins.indexOf(targetId) + Number(position === 'after'), 0, id)
        }
        return json(list())
      }
      if (path.startsWith('/conversations/') && !path.endsWith('/runs')) {
        const snapshot = snapshots.get(id)
        if (!snapshot) return json({ error: { code: 'NOT_FOUND', message: '对话不存在' } }, 404)
        if (method === 'PATCH') {
          const { title, pinned } = request.postDataJSON()
          if (title !== undefined) {
            snapshot.conversation.title = title
            snapshot.conversation.updatedAt = stamp()
          }
          if (pinned !== undefined && pinned !== snapshot.conversation.pinned) {
            pins = pinned ? [id, ...pins] : pins.filter((pin) => pin !== id)
            snapshot.conversation.pinned = pinned
          }
          return json(snapshot.conversation)
        }
        if (method === 'DELETE') {
          pins = pins.filter((pin) => pin !== id)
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
      const regenerate = path.startsWith('/runs/') && path.endsWith('/regenerate')
      if ((path.endsWith('/runs') || regenerate) && method === 'POST') {
        const body = request.postDataJSON()
        lastRequest = body
        const source = regenerate ? [...runs.values()].find((run) => run.id === id) : undefined
        if (regenerate && !source)
          return json({ error: { code: 'run_not_found', message: '任务不存在' } }, 404)
        const conversationId = source?.conversationId ?? id
        const delay = delayedRun
        delayedRun = undefined
        if (delay) {
          delay.begin()
          await delay.wait
        }
        if (behavior === 'request-error')
          return json({ error: { code: 'MODEL_ERROR', message: '模型服务暂时不可用' } }, 503)
        const requestKey = `${conversationId}:${body.requestId}`
        const existing = runs.get(requestKey)
        if (existing) return json(existing, 202)
        const snapshot = snapshots.get(conversationId)
        if (source && snapshot.run.id !== source.id)
          return json(
            { error: { code: 'reply_not_regenerable', message: '只能重新生成最新回复' } },
            409,
          )
        const run = {
          id: `run-${++nextId}`,
          conversationId,
          status: 'running',
          createdAt: stamp(),
          updatedAt: stamp(),
        }
        snapshot.run = run
        runs.set(requestKey, run)
        if (behavior === 'snapshot-error-once') snapshotFailures++
        if (source) {
          const assistant = snapshot.messages.at(-1)
          assistant.content = ''
          assistant.status = 'streaming'
          delete assistant.finishReason
        } else
          snapshot.messages.push(
            {
              id: `user-${nextId}`,
              role: 'user',
              content: body.message,
              createdAt: stamp(),
              status: 'complete',
              ...(body.attachments
                ? {
                    attachments: body.attachments.map(({ name, mimeType, data }) => ({
                      name,
                      mimeType,
                      size: Buffer.from(data, 'base64').length,
                    })),
                  }
                : {}),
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
          assistant.finishReason = 'cancelled'
          snapshot.sequence++
          return json(snapshot.run)
        }
        eventReads++
        if (behavior === 'event-errors') {
          return eventReads === 1
            ? json({ error: { code: 'shutting_down', message: '服务正在停止' } }, 503)
            : json({ error: { code: 'run_not_found', message: '任务不存在' } }, 404)
        }
        if (behavior === 'interrupted' && snapshot.run.status === 'running') {
          snapshot.run.status = 'interrupted'
          assistant.status = 'interrupted'
          assistant.finishReason = 'interrupted'
          snapshot.sequence += 2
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
        if (snapshot.run.status !== 'running')
          return fulfill({ contentType: 'text/event-stream', body: sse(events) })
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
          if (behavior === 'run-error') assistant.finishReason = 'failed'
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
