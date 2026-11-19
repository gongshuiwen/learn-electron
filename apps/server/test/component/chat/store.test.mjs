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

for (const version of [4, 5]) {
  test('v' + version + ' chat history and pins survive migration', async (t) => {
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
    if (version === 5) store.update(id, { pinned: true })
    const saved = store.snapshot(id)
    store.close()
    store = undefined

    // Recreate the tables as they were before Agent support.
    const db = new DatabaseSync(path)
    try {
      db.exec(
        'ALTER TABLE conversations DROP COLUMN workspace_root; ALTER TABLE messages DROP COLUMN tool_steps',
      )
      if (version === 4) db.exec('ALTER TABLE conversations DROP COLUMN pinned')
      db.exec('PRAGMA user_version = ' + version)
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
}

test('opening the database interrupts unfinished tool steps in the current snapshot', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'learn-electron-tool-steps-'))
  const path = join(directory, 'app.sqlite')
  let store = new Store(path)
  t.after(async () => {
    store?.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('learn-electron-tool-steps-'))
    await rm(directory, { recursive: true, force: true })
  })
  const first = { tool: 'list_files', status: 'completed', path: '.', summary: '1 项' }
  const cases = [
    [{ tool: 'read_file', status: 'running' }, { tool: 'read_file' }],
    [
      {
        tool: 'edit_file',
        status: 'waiting_approval',
        approval: { id: 'pending', diff: 'preview' },
      },
      { tool: 'edit_file' },
    ],
    [
      { tool: 'edit_file', status: 'applying' },
      { tool: 'edit_file', summary: '写入结果待核对' },
    ],
    [
      {
        tool: 'run_command',
        status: 'waiting_approval',
        approval: { id: 'pending', program: 'node.exe', args: ['--test'] },
      },
      { tool: 'run_command' },
    ],
    [
      { tool: 'run_command', status: 'applying' },
      { tool: 'run_command', summary: '命令结果待核对' },
    ],
  ].map(([step, restored]) => {
    const { id } = store.create(null, join(directory, 'project'))
    const { run } = store.start(id, { message: 'find a file', requestId: 'tool-request' })
    const sequence = store.saveToolSteps(run.id, [first, { ...step, path: 'config.ts' }])
    return { id, sequence, restored }
  })
  store.close()
  store = undefined
  store = new Store(path)
  for (const { id, sequence, restored } of cases) {
    const snapshot = store.snapshot(id)
    assert.deepEqual(snapshot.conversation.agent, { workspaceName: 'project' })
    assert.equal(snapshot.run.status, 'interrupted')
    assert.equal(snapshot.sequence, sequence + 1)
    assert.deepEqual(snapshot.messages.at(-1).toolSteps, [
      first,
      { ...restored, path: 'config.ts', status: 'interrupted' },
    ])
  }
})

test('starting a run reads completed messages in order without a display snapshot', (t) => {
  const store = new Store(':memory:')
  t.after(() => store.close())
  const { id } = store.create()
  const first = store.start(id, { requestId: 'first-run', message: 'first question' })
  store.finalizeRun(first.run.id, 'first answer', 'completed')
  const second = store.start(id, { requestId: 'second-run', message: 'second question' })
  store.append(second.run.id, 'partial answer')
  store.finalizeRun(second.run.id, undefined, 'cancelled')

  t.mock.method(store, 'snapshot', () => assert.fail('The display snapshot is unavailable'))
  const { history } = store.start(id, { requestId: 'third-run', message: 'third question' })
  assert.deepEqual(history, [
    { role: 'user', content: 'first question' },
    { role: 'assistant', content: 'first answer' },
    { role: 'user', content: 'second question' },
  ])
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
