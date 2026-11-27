import assert from 'node:assert/strict'
import test from 'node:test'
import { modelProvider, samplePng, saveEndpoint } from '../helpers/model-provider.mjs'
import { events, integrationServer } from '../helpers/server.mjs'

test(
  'attachments reach the selected vision model and survive retries, restart and regeneration',
  { timeout: 30_000 },
  async (t) => {
    const remote = await modelProvider(t)
    const server = await integrationServer(t, { prefix: 'learn-electron-attachments-' })
    const models = [{ id: 'text-model' }, { id: 'vision-model', supportsImages: true }]
    const instance = await saveEndpoint(server, `${remote.url}/v1`, { models })
    const textTarget = { instanceId: instance.id, modelId: 'text-model' }
    const visionTarget = { ...textTarget, modelId: 'vision-model' }
    await server.json('/model', 'PUT', textTarget)
    const conversation = await server.json('/conversations', 'POST')
    const path = `/conversations/${conversation.id}`
    const text = '文档内容\n保留结尾换行\n'
    const widePng =
      'iVBORw0KGgoAAAANSUhEUgAACAAAAAACCAIAAABD4qsLAAAAKUlEQVR4nO3OAQkAAAgDsEc3uiUOgmwJlgEAAAAAAN7JdQAAAAAAAOhb81kBaVLo/QEAAAAASUVORK5CYII='
    const attachments = [
      { name: '资料.md', mimeType: 'text/plain', data: Buffer.from(text).toString('base64') },
      { name: '图.png', mimeType: 'image/png', data: samplePng },
      { name: '宽图.png', mimeType: 'image/png', data: widePng },
    ]
    const body = {
      requestId: 'attachment-request',
      message: '',
      attachments,
      expectedTarget: textTarget,
    }
    const unsupported = await server.request(`${path}/runs`, 'POST', body)
    assert.equal(unsupported.status, 422)
    assert.equal((await unsupported.json()).error.code, 'attachment_unsupported')
    assert.equal(remote.requests.length, 0)
    assert.deepEqual((await server.json(path)).messages, [])

    const selected = await server.json(`${path}/model`, 'PUT', visionTarget)
    assert.equal(selected.model.supportsImages, true)
    const request = { ...body, expectedTarget: visionTarget }
    const run = await server.json(`${path}/runs`, 'POST', request)
    const expectedAttachments = attachments.map(({ name, mimeType, data }) => ({
      name,
      mimeType,
      size: Buffer.from(data, 'base64').length,
    }))
    const stream = await server.request(`/runs/${run.id}/events`)
    for await (const event of events(stream)) {
      if (event.type === 'snapshot')
        assert.deepEqual(event.snapshot.messages[0].attachments, expectedAttachments)
    }
    const saved = await server.json(path)
    assert.equal(saved.run.status, 'completed', saved.run.error)
    assert.equal(saved.messages[0].content, '')
    assert.deepEqual(saved.messages[0].attachments, expectedAttachments)

    const prompt = () => remote.requests.at(-1).body.messages.filter(({ role }) => role === 'user')
    const original = prompt()
    assert.equal(original.length, 1)
    const [promptText, unchangedImage, resizedImage] = original[0].content
    assert.ok(
      promptText.text.startsWith(
        `Attachment "资料.md":\n${text}\n\nAttachment "图.png"\n\nAttachment "宽图.png"`,
      ),
    )
    assert.match(promptText.text, /original 2048x2, displayed at 2000x2/)
    assert.deepEqual(unchangedImage, {
      type: 'image_url',
      image_url: { url: `data:image/png;base64,${samplePng}` },
    })
    assert.equal(resizedImage.type, 'image_url')
    const conflict = await server.request(`${path}/runs`, 'POST', {
      ...request,
      attachments: [{ ...attachments[0], data: 'b3RoZXI=' }, ...attachments.slice(1)],
    })
    assert.equal(conflict.status, 409)
    assert.equal((await conflict.json()).error.code, 'idempotency_conflict')

    await server.reopen()
    assert.deepEqual(await server.json(path), saved)
    assert.equal((await server.json(`${path}/runs`, 'POST', request)).id, run.id)
    assert.equal(remote.requests.length, 1)
    const regenerated = await server.json(`/runs/${run.id}/regenerate`, 'POST', {
      requestId: 'attachment-regenerate',
      expectedTarget: visionTarget,
    })
    await (await server.request(`/runs/${regenerated.id}/events`)).text()
    const updated = await server.json(path)
    assert.equal(updated.run.status, 'completed', updated.run.error)
    assert.deepEqual(prompt(), original)
    assert.deepEqual(updated.messages[0], saved.messages[0])
    assert.equal(updated.messages[1].id, saved.messages[1].id)
    assert.equal(remote.requests.length, 2)

    const { id, name, protocol, baseUrl, authentication } = instance
    await server.json(`/model-providers/${id}`, 'PATCH', {
      name,
      protocol,
      baseUrl,
      authentication,
      models: models.map(({ id }) => ({ id })),
    })
    const lostCapability = await server.request(`/runs/${regenerated.id}/regenerate`, 'POST', {
      requestId: 'attachment-unsupported',
      expectedTarget: visionTarget,
    })
    assert.equal(lostCapability.status, 422)
    assert.equal((await server.json(`${path}/runs`, 'POST', request)).id, run.id)
    assert.equal(remote.requests.length, 2)
  },
)
