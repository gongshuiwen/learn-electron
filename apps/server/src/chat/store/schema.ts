import type { DatabaseSync } from 'node:sqlite'

const version = 21

export function initializeSchema(db: DatabaseSync): void {
  const current = Number(db.prepare('PRAGMA user_version').get()?.user_version)
  if (current === version) return
  if (current > version) throw new Error('数据库来自更新版本的应用，请升级后再打开')
  if (
    current < 4 &&
    (current !== 0 ||
      db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").get())
  )
    throw new Error('数据库版本不受支持，请使用新的数据目录')

  db.exec('BEGIN IMMEDIATE')
  try {
    if (current < 10)
      db.exec(`
        CREATE TABLE projects (
          id TEXT PRIMARY KEY,
          workspace_root TEXT NOT NULL UNIQUE
        );
      `)
    if (current === 0) {
      db.exec(`
      CREATE TABLE conversations (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL, sequence INTEGER NOT NULL DEFAULT 0,
        connection_id TEXT, model_id TEXT, model_selection TEXT,
        project_id TEXT REFERENCES projects(id) ON DELETE RESTRICT, pin_rank INTEGER,
        execution_mode TEXT, mcp_server_ids TEXT,
        agent_id TEXT, external_session_id TEXT, session_options TEXT
      );
      CREATE TABLE messages (
        id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL, content TEXT NOT NULL, thinking TEXT, created_at TEXT NOT NULL, status TEXT NOT NULL,
        tool_steps TEXT, process TEXT
      );
      CREATE INDEX messages_conversation ON messages(conversation_id);
      CREATE TABLE runs (
        id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        error TEXT, request_id TEXT NOT NULL, request_message TEXT NOT NULL,
        assistant_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        error_code TEXT, model_instance_id TEXT, model_id TEXT, thinking_level TEXT,
        execution_mode TEXT, mcp_server_ids TEXT, superseded_by_run_id TEXT, agent_id TEXT,
        UNIQUE (conversation_id, request_id)
      );
      CREATE UNIQUE INDEX one_active_run ON runs(conversation_id)
        WHERE status IN ('running', 'cancelling');
      `)
    } else if (current < 10) {
      if (current <= 5) db.exec('ALTER TABLE messages ADD COLUMN tool_steps TEXT')
      if (current < 7) {
        db.exec('ALTER TABLE conversations ADD COLUMN pin_rank INTEGER')
        if (current >= 5)
          db.exec(`
            WITH pins AS (
              SELECT id, ROW_NUMBER() OVER (ORDER BY updated_at, rowid) AS rank
              FROM conversations WHERE pinned = 1
            )
            UPDATE conversations SET pin_rank = pins.rank FROM pins WHERE conversations.id = pins.id;
          `)
      }
      if (current >= 5 && current < 8) db.exec('ALTER TABLE conversations DROP COLUMN pinned')
      db.exec(
        'ALTER TABLE conversations ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE RESTRICT',
      )
      if (current >= 6)
        db.exec(`
          INSERT INTO projects (id, workspace_root)
            SELECT lower(hex(randomblob(16))), workspace_root
            FROM conversations WHERE workspace_root IS NOT NULL
            GROUP BY workspace_root ORDER BY MIN(rowid);
          UPDATE conversations SET project_id = (
            SELECT projects.id FROM projects WHERE projects.workspace_root = conversations.workspace_root
          ) WHERE workspace_root IS NOT NULL;
          ALTER TABLE conversations DROP COLUMN workspace_root;
        `)
    }
    if (current < 9)
      db.exec(`
        CREATE TABLE message_attachments (
          message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
          position INTEGER NOT NULL, name TEXT NOT NULL, mime_type TEXT NOT NULL, data BLOB NOT NULL,
          PRIMARY KEY (message_id, position)
        ) WITHOUT ROWID;
      `)
    if (current < 11)
      db.exec(`
        ALTER TABLE conversations ADD COLUMN first_request_id TEXT;
        CREATE UNIQUE INDEX conversations_first_request ON conversations(first_request_id)
          WHERE first_request_id IS NOT NULL;
      `)
    if (current < 12)
      db.exec(`
        CREATE TABLE first_drafts (
          draft_id TEXT PRIMARY KEY,
          conversation_id TEXT UNIQUE REFERENCES conversations(id) ON DELETE SET NULL
        ) WITHOUT ROWID;
      `)
    if (current !== 0 && current < 13)
      db.exec(`
        ALTER TABLE messages ADD COLUMN thinking TEXT;
        ALTER TABLE runs ADD COLUMN thinking_level TEXT;
      `)
    if (current < 14)
      db.exec(`
        ALTER TABLE projects ADD COLUMN display_name TEXT;
        ALTER TABLE projects ADD COLUMN short_name TEXT;
        ALTER TABLE projects ADD COLUMN color TEXT;
      `)
    if (current !== 0 && current < 15)
      db.exec(`
        ALTER TABLE conversations ADD COLUMN execution_mode TEXT;
        ALTER TABLE runs ADD COLUMN execution_mode TEXT;
      `)
    if (current !== 0 && current < 16)
      db.exec(`
        ALTER TABLE messages ADD COLUMN process TEXT;
      `)
    if (current < 17)
      db.exec(`
        ALTER TABLE projects ADD COLUMN mcp_server_ids TEXT;
      `)
    if (current !== 0 && current < 17)
      db.exec(`
        ALTER TABLE conversations ADD COLUMN mcp_server_ids TEXT;
        ALTER TABLE runs ADD COLUMN mcp_server_ids TEXT;
      `)
    if (current < 18)
      db.exec(`
        ALTER TABLE projects ADD COLUMN execution_mode TEXT;
      `)
    if (current !== 0 && current < 19)
      db.exec(`
        UPDATE projects SET execution_mode = NULL WHERE execution_mode = 'approve';
        UPDATE conversations SET execution_mode = 'auto_edit' WHERE execution_mode = 'approve';
        UPDATE runs SET execution_mode = 'auto_edit' WHERE execution_mode = 'approve';
      `)
    if (current !== 0 && current < 20)
      db.exec(`
        ALTER TABLE runs ADD COLUMN superseded_by_run_id TEXT;
      `)
    if (current < 21)
      db.exec(`
        ALTER TABLE projects ADD COLUMN default_agent_id TEXT;
      `)
    if (current !== 0 && current < 21)
      db.exec(`
        ALTER TABLE conversations ADD COLUMN agent_id TEXT;
        UPDATE conversations SET agent_id = 'builtin:pi' WHERE agent_id IS NULL;
        ALTER TABLE conversations ADD COLUMN external_session_id TEXT;
        ALTER TABLE conversations ADD COLUMN session_options TEXT;

        ALTER TABLE runs ADD COLUMN agent_id TEXT;
        UPDATE runs SET agent_id = 'builtin:pi' WHERE agent_id IS NULL;
      `)
    db.exec(`PRAGMA user_version = ${version};`)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
