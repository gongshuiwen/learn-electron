import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { Store } from '../../../src/chat/index.ts'

test('run finalization rolls back together and committed results survive reopening', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'learn-electron-finalize-'))
  const path = join(directory, 'app.sqlite')
  let store = new Store(path)
  const control = new DatabaseSync(path)
  t.after(async () => {
    control.close()
    store.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('learn-electron-finalize-'))
    await rm(directory, { recursive: true, force: true })
  })

  const conversation = store.create()
  const { run } = store.start(conversation.id, { message: 'hello', requestId: 'finalize-request' })
  store.append(run.id, 'partial')
  const before = store.snapshot(conversation.id)
  // Reject the final sequence update after both message and run writes.
  control.exec(`CREATE TRIGGER reject_finalize BEFORE UPDATE OF sequence ON conversations
    BEGIN SELECT RAISE(ABORT, 'injected finalize failure'); END;`)
  assert.throws(() => store.finalizeRun(run.id, 'final response', 'completed'), /injected finalize/)
  assert.deepEqual(store.snapshot(conversation.id), before)

  control.exec('DROP TRIGGER reject_finalize')
  const finished = store.finalizeRun(run.id, 'final response', 'completed')
  assert.equal(finished.messageSequence, before.sequence + 1)
  assert.equal(finished.runSequence, before.sequence + 2)
  const committed = store.snapshot(conversation.id)
  assert.equal(committed.messages[1].content, 'final response')
  assert.equal(committed.messages[1].status, 'complete')
  assert.equal(committed.run.status, 'completed')
  assert.equal(committed.sequence, finished.runSequence)
  store.close()
  store = new Store(path)
  assert.deepEqual(store.snapshot(conversation.id), committed)
})

test('v4 chat history is preserved and pins survive reopening the upgraded database', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'learn-electron-schema-'))
  const path = join(directory, 'app.sqlite')
  let store = new Store(path)
  t.after(async () => {
    store?.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('learn-electron-schema-'))
    await rm(directory, { recursive: true, force: true })
  })

  const target = { instanceId: 'provider-a', modelId: 'model-a' }
  const { id } = store.create(target)
  const { run } = store.start(
    id,
    { message: 'hello', requestId: 'saved-run', expectedTarget: target },
    target,
  )
  store.finalizeRun(run.id, 'saved response', 'completed')
  const saved = store.snapshot(id)
  store.close()
  store = undefined

  // Recreate the v4 layout, which had the same tables without the pin column.
  const db = new DatabaseSync(path)
  try {
    db.exec('ALTER TABLE conversations DROP COLUMN pinned; PRAGMA user_version = 4')
  } finally {
    db.close()
  }

  store = new Store(path)
  assert.deepEqual(store.snapshot(id), saved)
  store.update(id, { pinned: true })
  store.close()
  store = undefined

  store = new Store(path)
  assert.deepEqual(store.snapshot(id), {
    ...saved,
    conversation: { ...saved.conversation, pinned: true },
  })
})

test('unsupported database versions are rejected without changing stored data', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'learn-electron-schema-'))
  const path = join(directory, 'app.sqlite')
  const db = new DatabaseSync(path)
  try {
    db.exec("CREATE TABLE history (message TEXT); INSERT INTO history VALUES ('saved')")
    for (const version of [0, 1, 2, 3, 99]) {
      db.exec('PRAGMA user_version = ' + version)
      assert.throws(() => new Store(path), /数据库版本不受支持|数据库来自更新版本/)
      assert.equal(db.prepare('PRAGMA user_version').get().user_version, version)
      assert.equal(db.prepare('SELECT message FROM history').get().message, 'saved')
      assert.deepEqual(
        db
          .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
          .all()
          .map((row) => row.name),
        ['history'],
      )
    }
  } finally {
    db.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('learn-electron-schema-'))
    await rm(directory, { recursive: true, force: true })
  }
})
