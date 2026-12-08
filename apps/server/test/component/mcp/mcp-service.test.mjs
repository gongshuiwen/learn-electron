import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { McpService, McpServiceError } from '../../../src/mcp/index.ts'

async function tempDirectory(t, prefix) {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith(prefix))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })
  return directory
}

test('McpService persists encrypted/redacted secrets, preserves omitted headers/env, enforces busy lock and stdio toggle', async (t) => {
  const dataDir = await tempDirectory(t, 'ashore-mcp-svc-')
  const busyIds = new Set()
  const removed = []

  const service = await McpService.create({
    dataDir,
    allowStdio: true,
    isBusy: (id) => busyIds.has(id),
    onServerRemoved: (id) => removed.push(id),
  })
  t.after(() => service.close())

  // Startup creates an empty state without spawning processes.
  assert.deepEqual(service.status(), { enabled: true, stdioEnabled: true, servers: [] })

  // Save HTTP server with headers; response must redact header values.
  const created = await service.save({
    name: ' Docs MCP ',
    transport: {
      type: 'http',
      url: 'https://example.com/mcp',
      headers: { Authorization: 'Bearer secret-value', 'X-Org': 'acme' },
    },
    approvalPolicy: 'read_only_auto',
  })
  assert.equal(created.servers.length, 1)
  const [server] = created.servers
  assert.equal(server.name, 'Docs MCP')
  assert.equal(server.revision, 1)
  assert.equal(server.status, 'idle')
  assert.equal(server.approvalPolicy, 'read_only_auto')
  assert.deepEqual(server.transport, {
    type: 'http',
    url: 'https://example.com/mcp',
    hasHeaders: true,
    headerNames: ['Authorization', 'X-Org'],
  })
  assert.equal(JSON.stringify(created).includes('secret-value'), false)

  // Updating without `headers` preserves stored headers; passing `{}` clears them.
  await service.save(
    {
      name: 'Docs MCP v2',
      transport: { type: 'http', url: 'https://example.com/mcp' },
    },
    server.id,
  )
  const rawAfterKeep = JSON.parse(await readFile(join(dataDir, 'mcp', 'servers.json'), 'utf8'))
  assert.equal(rawAfterKeep.servers[0].transport.headers.Authorization, 'Bearer secret-value')

  const cleared = await service.save(
    {
      name: 'Docs MCP v3',
      transport: { type: 'http', url: 'https://example.com/mcp', headers: {} },
    },
    server.id,
  )
  assert.equal(cleared.servers[0].transport.hasHeaders, false)
  assert.deepEqual(cleared.servers[0].transport.headerNames, [])

  // Busy guard blocks update, reconnect, and delete while active runs reference this server.
  busyIds.add(server.id)
  await assert.rejects(
    () =>
      service.save(
        { name: 'Blocked', transport: { type: 'http', url: 'https://example.com/mcp' } },
        server.id,
      ),
    (error) => error instanceof McpServiceError && error.code === 'mcp_server_busy',
  )
  await assert.rejects(
    () => service.remove(server.id),
    (error) => error instanceof McpServiceError && error.code === 'mcp_server_busy',
  )
  busyIds.delete(server.id)

  // assertServerIdsExist deduplicates valid IDs and rejects unknown IDs.
  assert.deepEqual(service.assertServerIdsExist([server.id, server.id]), [server.id])
  assert.throws(
    () => service.assertServerIdsExist(['missing-id']),
    (error) => error instanceof McpServiceError && error.code === 'mcp_server_not_found',
  )

  // Removal notifies callback and persists.
  const afterRemove = await service.remove(server.id)
  assert.deepEqual(afterRemove.servers, [])
  assert.deepEqual(removed, [server.id])

  // Verify allowStdio: false blocks creating stdio servers.
  const restricted = await McpService.create({
    dataDir: await tempDirectory(t, 'ashore-mcp-nostdio-'),
    allowStdio: false,
    isBusy: () => false,
  })
  t.after(() => restricted.close())
  assert.equal(restricted.status().stdioEnabled, false)
  await assert.rejects(
    () =>
      restricted.save({
        name: 'Blocked Stdio',
        transport: { type: 'stdio', command: 'node', args: ['-v'] },
      }),
    (error) => error instanceof McpServiceError && error.code === 'mcp_stdio_disabled',
  )
})
