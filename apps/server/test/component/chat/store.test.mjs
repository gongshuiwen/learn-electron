import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { Store } from '../../../src/chat/index.ts'
import { conversationTitle } from '../../../src/chat/title.ts'

function restoreVersion20(db) {
  db.exec(`
    ALTER TABLE projects DROP COLUMN default_agent_id;
    ALTER TABLE conversations DROP COLUMN agent_id;
    ALTER TABLE conversations DROP COLUMN external_session_id;
    ALTER TABLE conversations DROP COLUMN session_options;
    ALTER TABLE runs DROP COLUMN agent_id;
  `)
}

function restoreVersion19(db) {
  restoreVersion20(db)
  db.exec(`
    ALTER TABLE runs DROP COLUMN superseded_by_run_id;
  `)
}

function restoreVersion17(db) {
  restoreVersion19(db)
  db.exec(`
    ALTER TABLE projects DROP COLUMN execution_mode;
  `)
}

function restoreVersion16(db) {
  restoreVersion17(db)
  db.exec(`
    ALTER TABLE projects DROP COLUMN mcp_server_ids;
    ALTER TABLE conversations DROP COLUMN mcp_server_ids;
    ALTER TABLE runs DROP COLUMN mcp_server_ids;
  `)
}

function restoreVersion15(db) {
  restoreVersion16(db)
  db.exec(`
    ALTER TABLE messages DROP COLUMN process;
  `)
}

function restoreVersion14(db) {
  restoreVersion15(db)
  db.exec(`
    ALTER TABLE conversations DROP COLUMN execution_mode;
    ALTER TABLE runs DROP COLUMN execution_mode;
  `)
}

function restoreVersion13(db) {
  restoreVersion14(db)
  db.exec(`
    ALTER TABLE projects DROP COLUMN display_name;
    ALTER TABLE projects DROP COLUMN short_name;
    ALTER TABLE projects DROP COLUMN color;
  `)
}

function restoreVersion12(db) {
  restoreVersion13(db)
  db.exec(`
    ALTER TABLE messages DROP COLUMN thinking;
    ALTER TABLE runs DROP COLUMN thinking_level;
  `)
}

function restoreVersion10(db) {
  restoreVersion12(db)
  db.exec(`
    DROP TABLE first_drafts;
    DROP INDEX conversations_first_request;
    ALTER TABLE conversations DROP COLUMN first_request_id;
  `)
}

function restoreLegacyWorkspaceColumn(db) {
  restoreVersion10(db)
  db.exec(`
    ALTER TABLE conversations DROP COLUMN project_id;
    DROP TABLE projects;
    ALTER TABLE conversations ADD COLUMN workspace_root TEXT;
  `)
}

test('short titles respect display characters and the rename limit', () => {
  const family = '👨‍👩‍👧‍👦'
  assert.equal(conversationTitle('会'.repeat(50)), '会'.repeat(45))
  assert.equal(conversationTitle(family.repeat(10)), family.repeat(9))
  assert.equal(conversationTitle('你好！'), '你好！')
  assert.equal(conversationTitle('你好！\n~~~js\nconst count = 1\n~~~'), '代码讨论')
})

test('the first accepted message names an untitled conversation and retries preserve manual names', (t) => {
  const store = new Store(':memory:')
  t.after(() => store.close())
  const { id, title } = store.create()
  assert.equal(title, '新对话')
  const request = {
    requestId: 'first-title',
    message: '你好！\n~~~js\nconst count = 1\n~~~\n# 查看构建结果。 补充测试步骤。',
  }
  const first = store.start(id, request)
  assert.equal(first.created, true)
  assert.equal(store.snapshot(id).conversation.title, '查看构建结果。')
  store.update(id, { title: '发布检查' })
  const retry = store.start(id, request)
  assert.equal(retry.run.id, first.run.id)
  assert.equal(store.getConversation(id).title, '发布检查')

  const named = store.create()
  store.update(named.id, { title: named.title })
  store.start(named.id, request)
  assert.equal(store.getConversation(named.id).title, named.title)
})

test('submission and finalization roll back together and committed state survives reopening', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-finalize-'))
  const path = join(directory, 'app.sqlite')
  let store = new Store(path)
  const control = new DatabaseSync(path)
  t.after(async () => {
    control.close()
    store.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-finalize-'))
    await rm(directory, { recursive: true, force: true })
  })

  const conversation = store.create()
  const request = { message: 'hello', requestId: 'finalize-request' }
  // Fail at the final write in either transaction.
  const rejectBump = `CREATE TRIGGER reject_bump BEFORE UPDATE OF sequence ON conversations
    BEGIN SELECT RAISE(ABORT, 'injected sequence failure'); END;`
  control.exec(rejectBump)
  assert.throws(() => store.startFirst(request), /injected sequence failure/)
  assert.deepEqual(store.list(), [conversation])
  assert.throws(() => store.start(conversation.id, request), /injected sequence failure/)
  assert.deepEqual(store.snapshot(conversation.id), {
    conversation,
    messages: [],
    run: null,
    sequence: 0,
  })

  control.exec('DROP TRIGGER reject_bump')
  const { run } = store.start(conversation.id, request)
  store.append(run.id, 'partial')
  const before = store.snapshot(conversation.id)
  control.exec(rejectBump)
  assert.throws(
    () => store.finalizeRun(run.id, 'final response', 'completed'),
    /injected sequence failure/,
  )
  assert.deepEqual(store.snapshot(conversation.id), before)

  control.exec('DROP TRIGGER reject_bump')
  const finished = store.finalizeRun(run.id, 'final response', 'completed')
  assert.equal(finished.messageSequence, before.sequence + 1)
  assert.equal(finished.runSequence, before.sequence + 2)
  const committed = store.snapshot(conversation.id)
  assert.equal(committed.conversation.title, 'hello')
  assert.equal(committed.messages[1].content, 'final response')
  assert.equal(committed.messages[1].status, 'complete')
  assert.equal(committed.run.status, 'completed')
  assert.equal(committed.sequence, finished.runSequence)
  const workspace = join(directory, 'sample-project')
  const {
    project: { id: projectId },
  } = store.createProject(workspace)
  assert.deepEqual(store.list(), [committed.conversation])
  const draft = { ...request, draftId: 'durable-draft', projectId }
  const first = store.startFirst(draft).run
  store.close()
  const legacy = new DatabaseSync(path)
  try {
    restoreVersion13(legacy)
    legacy.exec('PRAGMA user_version = 13')
  } finally {
    legacy.close()
  }
  store = new Store(path)
  assert.deepEqual(store.snapshot(conversation.id), committed)
  assert.deepEqual(store.listProjects(), [
    { id: projectId, name: 'sample-project', workspaceName: 'sample-project' },
  ])
  const project = store.updateProject(projectId, {
    name: '工作台',
    shortName: '工台',
    color: 'plum',
  })
  assert.deepEqual(store.createProject(workspace, '新名字'), { project, created: false })
  assert.equal(store.projectRoot(projectId), workspace)
  assert.equal(store.getConversation(first.conversationId).agent.projectId, projectId)
  assert.equal(store.getConversation(first.conversationId).agent.executionMode, 'auto_edit')
  assert.equal(store.getDraftRun(draft.draftId).id, first.id)
  assert.equal(store.startFirst(draft).run.id, first.id)
  assert.equal(store.list().length, 2)
  store.delete(first.conversationId)
  store.close()
  store = new Store(path)
  assert.deepEqual(store.listProjects(), [project])
  assert.throws(() => store.startFirst(draft), { code: 'conversation_deleted' })
})

for (const version of [4, 5, 8, 10, 11, 12, 14, 15]) {
  test('v' + version + ' chat history and pins survive migration', async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'ashore-schema-'))
    const path = join(directory, 'app.sqlite')
    let store = new Store(path)
    t.after(async () => {
      store?.close()
      assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
      assert.ok(basename(directory).startsWith('ashore-schema-'))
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
    if (version >= 5) store.update(id, { pinned: true })
    const saved = store.snapshot(id)
    store.close()
    store = undefined

    // Recreate the schema as it was in the previous version.
    const db = new DatabaseSync(path)
    try {
      if (version === 15) restoreVersion15(db)
      else if (version === 14) restoreVersion14(db)
      else if (version === 12) restoreVersion12(db)
      else if (version === 11) {
        restoreVersion12(db)
        db.exec('DROP TABLE first_drafts')
      } else if (version === 10) restoreVersion10(db)
      else {
        restoreLegacyWorkspaceColumn(db)
        db.exec('DROP TABLE message_attachments')
      }
      if (version <= 5)
        db.exec(
          `ALTER TABLE conversations DROP COLUMN workspace_root;
         ALTER TABLE conversations DROP COLUMN pin_rank;
         ALTER TABLE messages DROP COLUMN tool_steps`,
        )
      if (version === 5)
        db.exec(`
          ALTER TABLE conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
          UPDATE conversations SET pinned = 1;
        `)
      db.exec('PRAGMA user_version = ' + version)
    } finally {
      db.close()
    }

    store = new Store(path)
    assert.deepEqual(store.snapshot(id), saved)
    assert.deepEqual(store.listProjects(), [])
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

test('v6 pins retain their order on migration and reorder atomically', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-pin-order-'))
  const path = join(directory, 'app.sqlite')
  let store = new Store(path)
  t.after(async () => {
    store?.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-pin-order-'))
    await rm(directory, { recursive: true, force: true })
  })

  const pins = Array.from({ length: 4 }, () => store.create().id)
  const [removed, older, first, latest] = pins
  for (const id of pins) store.update(id, { pinned: true })
  store.close()
  store = undefined
  const control = new DatabaseSync(path)
  try {
    restoreLegacyWorkspaceColumn(control)
    control.exec(`
      DROP TABLE message_attachments;
      ALTER TABLE conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE conversations DROP COLUMN pin_rank;
      UPDATE conversations SET pinned = 1, updated_at = '2025-01-02T00:00:00.000Z';
      PRAGMA user_version = 6;
    `)
    control
      .prepare("UPDATE conversations SET updated_at = '2025-01-01T00:00:00.000Z' WHERE id = ?")
      .run(older)
    store = new Store(path)
    assert.deepEqual(
      store.list().map(({ id }) => id),
      [latest, first, removed, older],
    )

    store.update(removed, { pinned: false })
    const before = store.list()
    const rank = control.prepare('SELECT pin_rank FROM conversations WHERE id = ?')
    const targetRank = rank.get(first).pin_rank
    const untouched = rank.get(latest).pin_rank
    control.exec(`CREATE TRIGGER reject_move BEFORE UPDATE OF pin_rank ON conversations
      WHEN NEW.pin_rank = ${targetRank} BEGIN SELECT RAISE(ABORT, 'injected reorder failure'); END;`)
    const request = { targetId: first, position: 'before' }
    assert.throws(() => store.movePinned(older, request), /injected reorder failure/)
    assert.deepEqual(store.list(), before)
    assert.equal(rank.get(first).pin_rank, targetRank)
    control.exec('DROP TRIGGER reject_move')

    const result = store.movePinned(older, request)
    assert.deepEqual(result, [before[0], before[2], before[1], before[3]])
    assert.equal(rank.get(latest).pin_rank, untouched)
    store.close()
    store = undefined
    store = new Store(path)
    assert.equal(control.prepare('PRAGMA user_version').get().user_version, 21)
    assert.deepEqual(store.list(), result)
  } finally {
    control.close()
  }
})

test('thinking text and run thinking level persist across finalization, interruption and regeneration', (t) => {
  const store = new Store(':memory:')
  t.after(() => store.close())
  const target = { instanceId: 'provider-a', modelId: 'model-a', thinkingLevel: 'high' }
  const { id } = store.create({ instanceId: target.instanceId, modelId: target.modelId })
  const first = store.start(
    id,
    {
      message: 'solve',
      requestId: 'thinking-run-1',
      expectedTarget: { instanceId: target.instanceId, modelId: target.modelId },
      thinkingLevel: 'high',
    },
    target,
  )
  assert.equal(first.run.thinkingLevel, 'high')
  store.appendThinking(first.run.id, 'step 1\n')
  store.appendThinking(first.run.id, 'step 2')
  store.append(first.run.id, 'answer')
  const completed = store.finalizeRun(
    first.run.id,
    'answer',
    'completed',
    undefined,
    undefined,
    undefined,
    'step 1\nstep 2',
  )
  assert.equal(completed.message.thinking, 'step 1\nstep 2')
  assert.equal(store.snapshot(id).messages[1].thinking, 'step 1\nstep 2')
  assert.equal(store.snapshot(id).run.thinkingLevel, 'high')

  const regen = store.start(
    id,
    {
      requestId: 'thinking-run-2',
      expectedTarget: { instanceId: target.instanceId, modelId: target.modelId },
      thinkingLevel: 'low',
      regenerateFrom: first.run.id,
    },
    { ...target, thinkingLevel: 'low' },
  )
  assert.equal(regen.run.thinkingLevel, 'low')
  assert.equal(store.snapshot(id).messages[1].thinking, undefined)
  store.appendThinking(regen.run.id, 'partial thought')
  const interrupted = store.finalizeRun(regen.run.id, undefined, 'cancelled')
  assert.equal(interrupted.message.thinking, 'partial thought')
  assert.equal(store.snapshot(id).messages[1].thinking, 'partial thought')
})

test('v7 databases retain the manually saved pin order on migration', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-schema-'))
  const path = join(directory, 'app.sqlite')
  let store = new Store(path)
  t.after(async () => {
    store?.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-schema-'))
    await rm(directory, { recursive: true, force: true })
  })

  const [first, second, recent] = Array.from({ length: 3 }, () => store.create().id)
  for (const id of [first, second]) store.update(id, { pinned: true })
  const saved = store.movePinned(first, { targetId: second, position: 'before' })
  assert.deepEqual(
    saved.map(({ id }) => id),
    [first, second, recent],
  )
  store.close()
  store = undefined

  const db = new DatabaseSync(path)
  try {
    restoreLegacyWorkspaceColumn(db)
    db.exec(`
      DROP TABLE message_attachments;
      ALTER TABLE conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
      UPDATE conversations SET pinned = 1 WHERE pin_rank IS NOT NULL;
      PRAGMA user_version = 7;
    `)
  } finally {
    db.close()
  }
  store = new Store(path)
  assert.deepEqual(store.list(), saved)
})

test('v9 migration groups existing project sessions and preserves their history and pins', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-schema-'))
  const path = join(directory, 'app.sqlite')
  let store = new Store(path)
  t.after(async () => {
    store?.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-schema-'))
    await rm(directory, { recursive: true, force: true })
  })

  const root = join(directory, 'old', 'project')
  const otherRoot = join(directory, 'other', 'project')
  const target = { instanceId: 'saved-provider', modelId: 'saved-model' }
  const [first, second, other, ordinary] = Array.from({ length: 4 }, () => store.create(target).id)
  const firstRequest = { message: 'find config', requestId: 'project-run', expectedTarget: target }
  const { run } = store.start(first, firstRequest, target)
  store.finalizeRun(run.id, 'found config', 'completed', undefined, undefined, [
    { tool: 'read_file', path: 'config.ts', status: 'completed' },
  ])
  const attachmentRequest = {
    message: 'read note',
    requestId: 'saved-attachment',
    expectedTarget: target,
    attachments: [{ name: 'note.txt', mimeType: 'text/plain', data: Buffer.from('saved bytes') }],
  }
  const { run: attached } = store.start(ordinary, attachmentRequest, target)
  store.finalizeRun(attached.id, 'saved answer', 'completed')
  store.update(second, { title: '手动命名', pinned: true })
  store.update(first, { pinned: true })
  const before = store.list()
  const saved = store.snapshot(first)
  store.close()
  store = undefined

  const db = new DatabaseSync(path)
  try {
    restoreLegacyWorkspaceColumn(db)
    const bindWorkspace = db.prepare('UPDATE conversations SET workspace_root = ? WHERE id = ?')
    bindWorkspace.run(root, first)
    bindWorkspace.run(root, second)
    bindWorkspace.run(otherRoot, other)
    db.exec('PRAGMA user_version = 9')
  } finally {
    db.close()
  }

  store = new Store(path)
  const migrated = store.snapshot(first)
  const projectId = migrated.conversation.agent.projectId
  const otherId = store.getConversation(other).agent.projectId
  assert.notEqual(otherId, projectId)
  assert.deepEqual(store.listProjects(), [
    { id: otherId, name: 'project', workspaceName: 'project' },
    { id: projectId, name: 'project', workspaceName: 'project' },
  ])
  assert.equal(store.projectRoot(projectId), root)
  assert.deepEqual(migrated, {
    ...saved,
    conversation: {
      ...saved.conversation,
      agent: { projectId, workspaceName: 'project', executionMode: 'auto_edit' },
    },
  })
  assert.deepEqual(store.getConversation(second), {
    ...before.find(({ id }) => id === second),
    agent: { projectId, workspaceName: 'project', executionMode: 'auto_edit' },
  })
  assert.deepEqual(
    store.list().map(({ id }) => id),
    before.map(({ id }) => id),
  )
  assert.equal(store.getConversation(ordinary).agent, undefined)
  assert.equal(store.start(ordinary, attachmentRequest, target).run.id, attached.id)
  store.close()
  store = new Store(path)
  assert.deepEqual(store.snapshot(first), migrated)
})

test('opening the database interrupts unfinished tool steps in the current snapshot', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-tool-steps-'))
  const path = join(directory, 'app.sqlite')
  let store = new Store(path)
  t.after(async () => {
    store?.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-tool-steps-'))
    await rm(directory, { recursive: true, force: true })
  })
  const {
    project: { id: projectId },
  } = store.createProject(join(directory, 'project'))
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
      { tool: 'delete_file', status: 'applying' },
      { tool: 'delete_file', summary: '删除结果待核对' },
    ],
    [
      {
        tool: 'run_command',
        status: 'waiting_approval',
        approval: { id: 'pending', program: 'node.exe', args: ['--test'] },
      },
      { tool: 'run_command', command: { program: 'node.exe', args: ['--test'] } },
    ],
    [
      { tool: 'run_command', status: 'applying' },
      { tool: 'run_command', summary: '命令结果待核对' },
    ],
  ].map(([step, restored]) => {
    const { id } = store.create(null, projectId)
    const { run } = store.start(id, { message: 'find a file', requestId: 'tool-request' })
    const sequence = store.saveToolSteps(run.id, [first, { ...step, path: 'config.ts' }])
    return { id, sequence, restored }
  })
  store.close()
  store = undefined
  store = new Store(path)
  for (const { id, sequence, restored } of cases) {
    const snapshot = store.snapshot(id)
    assert.deepEqual(snapshot.conversation.agent, {
      projectId,
      workspaceName: 'project',
      executionMode: 'auto_edit',
    })
    assert.equal(snapshot.run.status, 'interrupted')
    assert.equal(snapshot.sequence, sequence + 1)
    assert.deepEqual(snapshot.messages.at(-1).toolSteps, [
      first,
      { ...restored, path: 'config.ts', status: 'interrupted' },
    ])
  }
})

test('v18 migration normalizes legacy approve execution_mode rows to auto_edit and platform default', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-v18-mode-'))
  const path = join(directory, 'app.sqlite')
  let store = new Store(path)
  t.after(async () => {
    store?.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-v18-mode-'))
    await rm(directory, { recursive: true, force: true })
  })

  const {
    project: { id: approveProjectId },
  } = store.createProject(join(directory, 'legacy-approve'))
  const {
    project: { id: readOnlyProjectId },
  } = store.createProject(join(directory, 'legacy-readonly'))
  store.updateProject(readOnlyProjectId, { executionMode: 'read_only' })
  const legacyConv = store.create(null, approveProjectId, 'auto_edit')
  const { run: legacyRun } = store.start(legacyConv.id, {
    message: 'legacy run',
    requestId: 'v18-legacy-run',
  })
  store.finalizeRun(legacyRun.id, 'ok', 'completed')
  store.close()
  store = undefined

  const db = new DatabaseSync(path)
  try {
    restoreVersion19(db)
    db.prepare("UPDATE projects SET execution_mode = 'approve' WHERE id = ?").run(approveProjectId)
    db.prepare("UPDATE conversations SET execution_mode = 'approve' WHERE id = ?").run(
      legacyConv.id,
    )
    db.prepare("UPDATE runs SET execution_mode = 'approve' WHERE id = ?").run(legacyRun.id)
    db.exec('PRAGMA user_version = 18')
  } finally {
    db.close()
  }

  store = new Store(path)
  assert.equal(store.projectDefaultExecutionMode(approveProjectId), undefined)
  assert.equal(store.projectDefaultExecutionMode(readOnlyProjectId), 'read_only')
  const snapshot = store.snapshot(legacyConv.id)
  assert.equal(snapshot.conversation.agent.executionMode, 'auto_edit')
  assert.equal(snapshot.run.executionMode, 'auto_edit')
})

test('starting a run detects prior context without building a display snapshot', (t) => {
  const store = new Store(':memory:')
  t.after(() => store.close())
  const { id } = store.create()
  const first = store.start(id, { requestId: 'first-run', message: 'first question' })
  assert.equal(first.expectExistingContext, false)
  store.finalizeRun(first.run.id, 'first answer', 'completed')

  t.mock.method(store, 'snapshot', () => assert.fail('The display snapshot is unavailable'))
  const regeneratedFirst = store.start(id, {
    requestId: 'regen-first-run',
    regenerateFrom: first.run.id,
  })
  assert.equal(regeneratedFirst.expectExistingContext, false)
  store.finalizeRun(regeneratedFirst.run.id, 'replaced first answer', 'completed')

  const second = store.start(id, { requestId: 'second-run', message: 'second question' })
  assert.equal(second.expectExistingContext, true)
  store.append(second.run.id, 'partial answer')
  store.finalizeRun(second.run.id, undefined, 'cancelled')

  const third = store.start(id, { requestId: 'third-run', message: 'third question' })
  assert.equal(third.expectExistingContext, true)
})

test('unsupported database versions are rejected without changing stored data', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-schema-'))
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
    assert.ok(basename(directory).startsWith('ashore-schema-'))
    await rm(directory, { recursive: true, force: true })
  }
})

test('interleaved process entries hydrate from thinking slices, settle on interrupt, and clear on regenerate', (t) => {
  const store = new Store(':memory:')
  t.after(() => store.close())

  const { id } = store.create()
  const { run } = store.start(id, { message: 'inspect', requestId: 'process-run-1' })
  store.appendThinking(run.id, 'round 1 ', {
    entryId: 't-1',
    startedAt: '2026-12-02T00:00:00.000Z',
  })
  store.appendThinking(run.id, 'done', { entryId: 't-1', startedAt: '2026-12-02T00:00:00.000Z' })
  store.appendProcessNote(run.id, {
    kind: 'note',
    id: 'n-1',
    text: '先搜索入口文件。',
  })
  store.saveToolSteps(run.id, [
    {
      tool: 'search_text',
      path: 'src',
      input: { query: 'process' },
      status: 'completed',
      summary: '2 处匹配',
      durationMs: 18,
    },
  ])
  store.appendThinking(run.id, 'round 2 reasoning', {
    entryId: 't-2',
    startedAt: '2026-12-02T00:00:02.000Z',
  })

  const live = store.snapshot(id).messages[1]
  assert.equal(live.thinking, 'round 1 done\n\nround 2 reasoning')
  assert.equal(live.process[0].active, undefined)
  assert.equal(typeof live.process[0].durationMs, 'number')
  assert.deepEqual(live.process, [
    {
      kind: 'thinking',
      id: 't-1',
      text: 'round 1 done',
      startedAt: '2026-12-02T00:00:00.000Z',
      durationMs: live.process[0].durationMs,
    },
    {
      kind: 'note',
      id: 'n-1',
      text: '先搜索入口文件。',
    },
    { kind: 'tool', stepIndex: 0 },
    {
      kind: 'thinking',
      id: 't-2',
      text: 'round 2 reasoning',
      startedAt: '2026-12-02T00:00:02.000Z',
      active: true,
    },
  ])

  // Completing settles active thinking entries cleanly.
  store.finalizeRun(run.id, 'done', 'completed')
  const completed = store.snapshot(id).messages[1]
  assert.equal(completed.process[3].active, undefined)
  assert.equal(typeof completed.process[3].durationMs, 'number')

  // Replies that performed tool calls reject regeneration to avoid replaying side effects.
  assert.throws(
    () =>
      store.start(id, {
        message: 'inspect',
        requestId: 'process-run-2-blocked',
        regenerateFrom: run.id,
      }),
    /包含工具调用的回复不支持重新生成/,
  )

  // A thinking-only reply can regenerate cleanly and clears previous process entries.
  const plain = store.create()
  const { run: thinkingRun } = store.start(plain.id, {
    message: 'think',
    requestId: 'process-thinking-1',
  })
  store.appendThinking(thinkingRun.id, 'draft reasoning', {
    entryId: 't-1',
    startedAt: '2026-12-02T00:00:00.000Z',
  })
  store.finalizeRun(thinkingRun.id, 'done', 'completed')
  const { run: next } = store.start(plain.id, {
    message: 'think',
    requestId: 'process-thinking-2',
    regenerateFrom: thinkingRun.id,
  })
  const reset = store.snapshot(plain.id).messages[1]
  assert.equal(reset.thinking, undefined)
  assert.equal(reset.process, undefined)
  assert.equal(reset.toolSteps, undefined)

  // Interruption also settles any in-flight thinking entry cleanly.
  store.appendThinking(next.id, 'in-flight reasoning', {
    entryId: 't-1',
    startedAt: '2026-12-02T00:00:05.000Z',
  })
  store.interruptActive()
  const interrupted = store.snapshot(plain.id).messages[1]
  assert.equal(interrupted.process[0].active, undefined)
  assert.equal(typeof interrupted.process[0].durationMs, 'number')
})

test('SQLite v16 upgrades to v17 cleanly and stores/cleans project and conversation MCP selections', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-v16-upgrade-'))
  const path = join(directory, 'app.sqlite')
  let store
  t.after(async () => {
    store?.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-v16-upgrade-'))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })

  store = new Store(path)
  const { project } = store.createProject(join(directory, 'proj'), 'Demo')
  const conv = store.create(null, project.id)
  store.close()
  store = undefined

  const legacy = new DatabaseSync(path)
  restoreVersion16(legacy)
  legacy.exec('PRAGMA user_version = 16;')
  legacy.close()

  store = new Store(path)

  assert.equal(store.listProjects()[0].mcpServerIds, undefined)
  assert.equal(store.getConversation(conv.id).mcpServerIds, undefined)

  const updatedProject = store.updateProject(project.id, { mcpServerIds: ['srv-a', 'srv-b'] })
  assert.deepEqual(updatedProject.mcpServerIds, ['srv-a', 'srv-b'])
  assert.deepEqual(store.projectDefaultMcpServerIds(project.id), ['srv-a', 'srv-b'])

  const updatedConv = store.update(conv.id, { mcpServerIds: ['srv-a'] })
  assert.deepEqual(updatedConv.mcpServerIds, ['srv-a'])

  // Removing a deleted server ID cleans both project defaults and conversation selections.
  store.removeMcpServer('srv-a')
  assert.deepEqual(store.projectDefaultMcpServerIds(project.id), ['srv-b'])
  assert.equal(store.getConversation(conv.id).mcpServerIds, undefined)

  // Project deletion enforces ON DELETE RESTRICT while conversations remain, and succeeds once cleaned.
  assert.deepEqual(store.projectConversationIds(project.id), [conv.id])
  assert.equal(store.projectHasActiveRun(project.id), false)
  assert.throws(() => store.deleteProject(project.id), /FOREIGN KEY/i)
  store.delete(conv.id)
  assert.deepEqual(store.projectConversationIds(project.id), [])
  store.deleteProject(project.id)
  assert.deepEqual(store.listProjects(), [])
  assert.throws(() => store.projectConversationIds(project.id), { code: 'project_not_found' })
  assert.throws(() => store.deleteProject(project.id), { code: 'project_not_found' })
})

test('SQLite v17 upgrades to v18 cleanly and persists/resets project default executionMode', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-v17-upgrade-'))
  const path = join(directory, 'chat.db')
  let store
  t.after(async () => {
    store?.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-v17-upgrade-'))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })

  store = new Store(path)
  const { project } = store.createProject(join(directory, 'proj'), 'Demo')
  store.close()
  store = undefined

  const legacy = new DatabaseSync(path)
  restoreVersion17(legacy)
  legacy.exec('PRAGMA user_version = 17;')
  legacy.close()

  store = new Store(path)
  assert.equal(store.listProjects()[0].executionMode, undefined)
  assert.equal(store.projectDefaultExecutionMode(project.id), undefined)

  const updated = store.updateProject(project.id, { executionMode: 'auto_edit' })
  assert.equal(updated.executionMode, 'auto_edit')
  assert.equal(store.projectDefaultExecutionMode(project.id), 'auto_edit')

  const reset = store.updateProject(project.id, { executionMode: null })
  assert.equal(reset.executionMode, undefined)
  assert.equal(store.projectDefaultExecutionMode(project.id), undefined)
})

test('SQLite v19 upgrades to v20 cleanly, persists ProcessSteerEntry, and maps superseded runs to steered finishReason', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-v19-upgrade-'))
  const path = join(directory, 'chat.db')
  let store
  t.after(async () => {
    store?.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-v19-upgrade-'))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })

  store = new Store(path)
  const conv = store.create()
  const { run } = store.start(conv.id, { message: 'start', requestId: 'v19-steer-run' })
  store.appendThinking(run.id, 'reasoning', {
    entryId: 't-1',
    startedAt: '2026-12-13T10:00:00.000Z',
  })
  store.appendProcessSteer(run.id, {
    kind: 'steer',
    id: 's-1',
    text: '跳过无关改动，直接验证单测',
    createdAt: '2026-12-13T10:00:01.000Z',
    delivery: 'immediate',
  })
  store.append(run.id, 'partial prose')
  store.finalizeRun(
    run.id,
    undefined,
    'cancelled',
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  )
  store.close()
  store = undefined

  // Reopen as v19 without superseded_by_run_id to verify migration path.
  const db = new DatabaseSync(path)
  try {
    restoreVersion19(db)
    db.exec('PRAGMA user_version = 19;')
  } finally {
    db.close()
  }

  store = new Store(path)
  const { run: nextRun } = store.start(conv.id, { message: 'next', requestId: 'v20-steer-run' })
  store.appendProcessSteer(nextRun.id, {
    kind: 'steer',
    id: 's-2',
    text: '保留兼容层',
    createdAt: '2026-12-13T10:00:02.000Z',
    delivery: 'queued',
  })
  store.finalizeRun(
    nextRun.id,
    undefined,
    'cancelled',
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  )
  const snapshot = store.snapshot(conv.id)
  const secondAssistant = snapshot.messages.at(-1)
  assert.equal(secondAssistant.finishReason, 'steered')
  assert.deepEqual(secondAssistant.process, [
    {
      kind: 'steer',
      id: 's-2',
      text: '保留兼容层',
      createdAt: '2026-12-13T10:00:02.000Z',
      delivery: 'queued',
    },
  ])
})

test('SQLite v20 upgrades cleanly to v21: backfills builtin:pi and persists project defaultAgentId, ACP bindings, and sessionOptions', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-v20-upgrade-'))
  const path = join(directory, 'app.sqlite')
  let store
  t.after(async () => {
    store?.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-v20-upgrade-'))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })

  store = new Store(path)
  const { project } = store.createProject(join(directory, 'proj'), 'Demo')
  const legacyPiConv = store.create(null, project.id)
  const piStarted = store.start(legacyPiConv.id, { message: 'pi hi', requestId: 'v20-pi-run' })
  store.finalizeRun(piStarted.run.id, 'pi ok', 'completed')
  store.close()
  store = undefined

  const legacy = new DatabaseSync(path)
  restoreVersion20(legacy)
  legacy.exec('PRAGMA user_version = 20;')
  legacy.close()

  store = new Store(path)
  const migratedPi = store.snapshot(legacyPiConv.id)
  assert.equal(migratedPi.conversation.agentId, 'builtin:pi')
  assert.equal(migratedPi.run?.agentId, 'builtin:pi')

  assert.equal(
    store.updateProject(project.id, { defaultAgentId: 'acp:profile-codex' }).defaultAgentId,
    'acp:profile-codex',
  )
  const acpConv = store.create(null, project.id, 'auto_edit', ['mcp-1'], 'acp:profile-codex', {
    model: 'gpt-alt',
  })
  assert.equal(acpConv.agentId, 'acp:profile-codex')
  assert.deepEqual(acpConv.sessionOptions, { model: 'gpt-alt' })
  const updatedConv = store.updateSessionOption(acpConv.id, 'mode', 'plan')
  assert.deepEqual(updatedConv.sessionOptions, { model: 'gpt-alt', mode: 'plan' })

  store.bindExternalSession(acpConv.id, 'ext-sess-99')
  const reloaded = store.getConversation(acpConv.id)
  assert.equal(reloaded.agentId, 'acp:profile-codex')
  assert.equal(reloaded.externalSessionId, 'ext-sess-99')
  assert.deepEqual(reloaded.mcpServerIds, ['mcp-1'])

  const started = store.start(acpConv.id, { message: 'hello', requestId: 'v21-acp-run-1' })
  assert.equal(started.created, true)
  assert.equal(started.engineKind, 'acp')
  assert.equal(started.run.agentId, 'acp:profile-codex')

  store.removeAcpProfile('profile-codex')
  assert.equal(store.listProjects().find((p) => p.id === project.id)?.defaultAgentId, undefined)
  assert.equal(
    store.updateProject(project.id, { defaultAgentId: 'acp:profile-other' }).defaultAgentId,
    'acp:profile-other',
  )
  assert.equal(store.updateProject(project.id, { defaultAgentId: null }).defaultAgentId, undefined)
})
