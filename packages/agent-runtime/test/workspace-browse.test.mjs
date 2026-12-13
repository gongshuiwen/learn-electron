import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  readWorkspaceFileContent,
  readWorkspaceTree,
  searchWorkspaceText,
  WorkspaceError,
} from '../src/workspace/index.ts'

async function createTempWorkspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ashore-browse-'))
  t.after(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  return dir
}

test('readWorkspaceTree sorts directories first, hides ignored dirs by default, and marks sensitive items locked', async (t) => {
  const root = await createTempWorkspace(t)
  await mkdir(join(root, 'src'))
  await mkdir(join(root, 'dist'))
  await mkdir(join(root, '.git'))
  await writeFile(join(root, 'src', 'index.ts'), 'export const ok = true\n')
  await writeFile(join(root, 'README.md'), '# Sample\n')
  await writeFile(join(root, '.env.local'), 'SECRET=topsecret\n')
  await writeFile(join(root, '.env.example'), 'PUBLIC_SAMPLE=1\n')
  await writeFile(join(root, '.ashore-edit-tmp'), 'temp\n')

  const signal = new AbortController().signal
  const rootTree = await readWorkspaceTree(root, '.', signal)

  assert.equal(rootTree.path, '.')
  assert.equal(rootTree.truncated, false)
  assert.deepEqual(
    rootTree.entries.map((entry) => ({
      name: entry.name,
      kind: entry.kind,
      locked: Boolean(entry.locked),
    })),
    [
      { name: 'src', kind: 'dir', locked: false },
      { name: '.git', kind: 'dir', locked: true },
      { name: '.env.example', kind: 'file', locked: false },
      { name: 'README.md', kind: 'file', locked: false },
      { name: '.env.local', kind: 'file', locked: true },
    ],
  )
  assert.equal(
    rootTree.entries.some((entry) => entry.name === 'dist'),
    false,
  )
  assert.equal(
    rootTree.entries.some((entry) => entry.name.startsWith('.ashore-edit-')),
    false,
  )

  const withIgnored = await readWorkspaceTree(root, '.', signal, { includeIgnored: true })
  assert.equal(
    withIgnored.entries.some((entry) => entry.name === 'dist'),
    true,
  )
})

test('readWorkspaceFileContent reads UTF-8 text, detects binary files safely, and rejects blocked files', async (t) => {
  const root = await createTempWorkspace(t)
  await writeFile(join(root, 'app.ts'), 'export const count = 1\r\nexport const next = 2\r\n')
  await writeFile(join(root, 'logo.bin'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))
  await writeFile(join(root, '.env.local'), 'TOKEN=secret\n')

  const signal = new AbortController().signal
  const textFile = await readWorkspaceFileContent(root, 'app.ts', signal)
  assert.equal(textFile.binary, false)
  assert.equal(textFile.language, 'ts')
  assert.equal(textFile.lineCount, 2)
  assert.equal(textFile.eol, 'crlf')
  assert.match(textFile.content, /export const count = 1/)

  const binaryFile = await readWorkspaceFileContent(root, 'logo.bin', signal)
  assert.equal(binaryFile.binary, true)
  assert.equal(binaryFile.content, '')
  assert.equal(binaryFile.bytes, 6)

  await assert.rejects(() => readWorkspaceFileContent(root, '.env.local', signal), WorkspaceError)
  await assert.rejects(
    () => readWorkspaceFileContent(root, '../escape.txt', signal),
    WorkspaceError,
  )
})

test('searchWorkspaceText returns structured matches, skips sensitive/ignored files, and honors include glob', async (t) => {
  const root = await createTempWorkspace(t)
  await mkdir(join(root, 'src'))
  await mkdir(join(root, 'dist'))
  await writeFile(
    join(root, 'src', 'a.ts'),
    'const workbenchWidth = 48\nexport const mode = "wide"\n',
  )
  await writeFile(join(root, 'src', 'b.md'), 'Workbench guide\n')
  await writeFile(join(root, 'dist', 'bundle.js'), 'const workbenchWidth = 99\n')
  await writeFile(join(root, '.env.local'), 'WORKBENCH_SECRET=1\n')

  const signal = new AbortController().signal
  const all = await searchWorkspaceText(root, '.', 'workbench', signal)
  assert.equal(all.truncated, false)
  assert.equal(all.matches.length, 2)
  assert.deepEqual(
    all.matches.map((item) => ({ path: item.path, line: item.line })),
    [
      { path: 'src/a.ts', line: 1 },
      { path: 'src/b.md', line: 1 },
    ],
  )
  assert.equal(
    all.matches[0].text.slice(all.matches[0].matchStart, all.matches[0].matchEnd),
    'workbench',
  )

  const tsOnly = await searchWorkspaceText(root, '.', 'workbench', signal, { include: '*.ts' })
  assert.equal(tsOnly.matches.length, 1)
  assert.equal(tsOnly.matches[0].path, 'src/a.ts')
})
