import assert from 'node:assert/strict'
import { ChildProcess, execFile } from 'node:child_process'
import { Dir } from 'node:fs'
import {
  link,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, parse, resolve } from 'node:path'
import test, { describe } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import {
  applyWorkspaceCreate,
  applyWorkspaceDelete,
  applyWorkspaceEdit,
  authorizeWorkspace,
  buildCommandEnv,
  findFiles,
  listFiles,
  prepareWorkspaceCommand,
  prepareWorkspaceCreate,
  prepareWorkspaceDelete,
  prepareWorkspaceEdit,
  prepareWorkspaceEdits,
  readFileLines,
  RESULT_BYTES,
  runWorkspaceCommand,
  searchText,
  WorkspaceError,
} from '../src/workspace/index.ts'
import { deleteWindowsFile } from '../src/workspace/win32/delete.ts'
import { createWindowsFile } from '../src/workspace/win32/write.ts'

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-workspace-'))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-workspace-'))
    await rm(directory, { recursive: true, force: true })
  })
  const root = join(directory, 'project')
  const profile = join(directory, 'profile')
  await Promise.all([mkdir(root), mkdir(profile)])
  const workspace = await authorizeWorkspace(root, profile)
  return { directory, root: workspace, profile, signal: t.signal }
}

test('workspace tools stay inside the selected directory, allow config dotfiles, and block secrets', async (t) => {
  const { directory, root, profile, signal } = await fixture(t)
  const source = join(root, 'src')
  const config = join(source, 'config.txt')
  await Promise.all([
    mkdir(source),
    mkdir(join(root, '.github')),
    mkdir(join(root, '.git')),
    mkdir(join(root, '.ssh')),
  ])
  await Promise.all([
    writeFile(config, '说明\r\nkey = live\r\nfooter\r\n'),
    writeFile(join(root, '.gitignore'), 'dist/\n*.log\n'),
    writeFile(join(root, '.env.example'), 'API_URL=http://localhost\n'),
    writeFile(join(root, '.github', 'ci.yml'), 'name: CI\n'),
    writeFile(join(root, '.env'), 'key = hidden'),
    writeFile(join(root, '.env.local'), 'key = secret'),
    writeFile(join(root, '.npmrc'), '//registry/:_authToken=secret'),
    writeFile(join(root, '.git', 'config'), '[core]\n'),
    writeFile(join(root, '.ssh', 'id_rsa'), 'PRIVATE'),
    writeFile(join(root, 'fixture.pem'), 'key = protected'),
    writeFile(join(profile, 'outside.txt'), 'key = outside'),
  ])
  await link(join(profile, 'outside.txt'), join(root, 'alias.txt'))
  await symlink(profile, join(root, 'outside'), process.platform === 'win32' ? 'junction' : 'dir')

  for (const path of [directory, profile, homedir(), parse(root).root, '\\\\example\\share']) {
    await assert.rejects(authorizeWorkspace(path, profile))
  }
  for (const path of [
    '../profile/outside.txt',
    join(profile, 'outside.txt'),
    '.env',
    '.env.local',
    '.npmrc',
    '.git/config',
    '.ssh/id_rsa',
    'fixture.pem',
    'alias.txt',
    'outside/outside.txt',
    'src/config.txt:secret',
    'src\\config.txt',
  ]) {
    await assert.rejects(readFileLines(root, path, 1, 10, signal))
    await assert.rejects(prepareWorkspaceEdit(root, path, 'key', 'value', signal))
    await assert.rejects(prepareWorkspaceCreate(root, path, 'value', signal))
    if (process.platform === 'win32')
      await assert.rejects(prepareWorkspaceDelete(root, path, signal))
  }
  await assert.rejects(prepareWorkspaceCreate(root, 'outside/new.txt', 'value', signal))
  const listed = (await listFiles(root, '.', signal)).text.split('\n').sort()
  assert.deepEqual(listed, ['.env.example', '.github/', '.gitignore', 'src/'])
  assert.equal(
    (await readFileLines(root, '.env.example', 1, 5, signal)).text,
    '.env.example:1: API_URL=http://localhost',
  )
  assert.equal(
    (await readFileLines(root, '.github/ci.yml', 1, 5, signal)).text,
    '.github/ci.yml:1: name: CI',
  )
  assert.equal((await searchText(root, '.', 'key', signal)).text, 'src/config.txt:2: key = live')
  assert.equal((await searchText(root, '.', 'KEY', signal)).text, '没有结果')
  assert.equal(
    (await searchText(root, '.', 'KEY', signal, { caseSensitive: false })).text,
    'src/config.txt:2: key = live',
  )
  await writeFile(config, '说明\nkey = updated')
  assert.equal(
    (await readFileLines(root, 'src/config.txt', 2, 1, signal)).text,
    'src/config.txt:2: key = updated',
  )
  await assert.rejects(listFiles(root, '.', AbortSignal.abort()), { name: 'AbortError' })
})

test('authorizeWorkspace protects multiple directories without blocking siblings and tags overlap errors', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-workspace-multi-'))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-workspace-multi-'))
    await rm(directory, { recursive: true, force: true })
  })
  const sharedParent = join(directory, 'workspace')
  const siblingProject = join(sharedParent, 'repo')
  const customDataDir = join(sharedParent, 'custom-data')
  const nestedDataDir = join(customDataDir, 'nested')
  const userData = join(directory, 'appdata', 'ashore-dev')
  const dotDir = join(sharedParent, '.hidden')
  await Promise.all([
    mkdir(siblingProject, { recursive: true }),
    mkdir(nestedDataDir, { recursive: true }),
    mkdir(userData, { recursive: true }),
    mkdir(dotDir, { recursive: true }),
  ])

  const protectedDirs = [customDataDir, userData]
  // A sibling under dirname(customDataDir) must remain usable.
  const authorized = await authorizeWorkspace(siblingProject, protectedDirs)
  assert.equal(basename(authorized), 'repo')

  for (const overlapping of [
    customDataDir,
    nestedDataDir,
    sharedParent,
    userData,
    dirname(userData),
  ]) {
    await assert.rejects(
      authorizeWorkspace(overlapping, protectedDirs),
      (error) => error instanceof WorkspaceError && error.code === 'protected_overlap',
    )
  }

  await assert.rejects(
    authorizeWorkspace(dotDir, protectedDirs),
    (error) => error instanceof WorkspaceError && error.code === undefined,
  )
  await assert.rejects(
    authorizeWorkspace(siblingProject, []),
    (error) => error instanceof WorkspaceError && error.code === undefined,
  )
})

test('findFiles and searchText support glob, regex, ignore directories, and explicit targets', async (t) => {
  const { root, signal } = await fixture(t)
  await Promise.all([
    mkdir(join(root, 'src', 'nested'), { recursive: true }),
    mkdir(join(root, 'dist'), { recursive: true }),
    mkdir(join(root, 'generated'), { recursive: true }),
  ])
  await Promise.all([
    writeFile(join(root, '.gitignore'), 'generated/\n*.log\n'),
    writeFile(join(root, 'src', 'app.ts'), 'export const Alpha = 1\n'),
    writeFile(join(root, 'src', 'nested', 'app.test.tsx'), 'export const alphaTest = 2\n'),
    writeFile(join(root, 'src', 'debug.log'), 'Alpha in log\n'),
    writeFile(join(root, 'dist', 'bundle.js'), 'Alpha in dist\n'),
    writeFile(join(root, 'generated', 'out.ts'), 'Alpha in generated\n'),
  ])

  const foundTs = (await findFiles(root, '.', { pattern: '*.{ts,tsx}' }, signal)).text
    .split('\n')
    .sort()
  assert.deepEqual(foundTs, ['src/app.ts', 'src/nested/app.test.tsx'])

  const shallow = (await findFiles(root, '.', { maxDepth: 1 }, signal)).text.split('\n').sort()
  assert.deepEqual(shallow, ['.gitignore', 'src/'])

  // Explicitly targeting an ignored directory still works.
  assert.equal((await findFiles(root, 'dist', {}, signal)).text, 'dist/bundle.js')
  assert.equal(
    (await searchText(root, 'dist', 'Alpha', signal)).text,
    'dist/bundle.js:1: Alpha in dist',
  )

  // Default recursive search skips dist/, .gitignore entries, and supports include + regex.
  const regexHits = (
    await searchText(root, '.', 'alpha(?:test)?\\s*=', signal, {
      regex: true,
      caseSensitive: false,
      include: 'src/**/*.tsx',
    })
  ).text
  assert.equal(regexHits, 'src/nested/app.test.tsx:1: export const alphaTest = 2')
  await assert.rejects(searchText(root, '.', '[invalid', signal, { regex: true }), /正则/)
})

test('search keeps matches and reports incomplete results when a queued directory disappears', async (t) => {
  const { root, signal } = await fixture(t)
  const missing = join(root, 'removed')
  const nested = join(root, 'src', 'nested')
  await mkdir(missing)
  await mkdir(nested, { recursive: true })
  await writeFile(join(root, 'first.txt'), 'match before\n')
  await writeFile(join(nested, 'second.txt'), 'match after\n')

  const read = Dir.prototype.read
  t.mock.method(Dir.prototype, 'read', async function () {
    const entry = await read.call(this)
    if (entry?.name === 'removed') await rmdir(missing)
    return entry
  })

  assert.deepEqual(await searchText(root, '.', 'match', signal), {
    text: 'first.txt:1: match before\nsrc/nested/second.txt:1: match after\n[结果不完整]',
    summary: '2 处匹配（结果不完整）',
  })
  await assert.rejects(searchText(root, 'removed', 'match', signal), { code: 'ENOENT' })

  await mkdir(missing)
  await writeFile(join(nested, 'second.txt'), 'match ' + '界'.repeat(12_000))
  const truncated = await searchText(root, '.', 'match', signal)
  assert.match(truncated.text, /\[结果已截断\]\n\[结果不完整\]$/)
  assert.ok(Buffer.byteLength(truncated.text) <= 16 * 1024)
})

test('workspace output and file reads are bounded and truncated in UTF-8', async (t) => {
  const { root, signal } = await fixture(t)
  await Promise.all([
    writeFile(join(root, 'long.txt'), '界'.repeat(12_000)),
    writeFile(join(root, 'oversize.txt'), Buffer.alloc(256 * 1024 + 1, 't')),
    writeFile(join(root, 'binary.txt'), Buffer.from([0xff, 0])),
  ])
  const result = await readFileLines(root, 'long.txt', 1, 20, signal)
  assert.match(result.text, /^long\.txt:1: 界+/)
  assert.match(result.text, /\[结果已截断\]$/)
  assert.ok(Buffer.byteLength(result.text) <= 16 * 1024)
  assert.doesNotMatch(result.text, /�/)
  await assert.rejects(readFileLines(root, 'oversize.txt', 1, 20, signal), /256 KiB/)
  await assert.rejects(readFileLines(root, 'binary.txt', 1, 20, signal), /UTF-8/)

  const fullSize = Buffer.alloc(256 * 1024, 'x')
  for (let index = 0; index < 65; index++) {
    await writeFile(join(root, 'chunk-' + index + '.txt'), fullSize)
  }
  const scan = await searchText(root, '.', 'missing', signal)
  assert.match(scan.text, /\[结果已截断\]$/)
})

test('a patch supports multi-edit batches, enforces uniqueness, and truncates large previews', async (t) => {
  const { root, signal } = await fixture(t)
  const path = 'config.txt'
  const file = join(root, path)
  const prepare = (before, after) => prepareWorkspaceEdit(root, path, before, after, signal)
  await writeFile(file, 'aaa\n')
  await assert.rejects(prepare('aa', 'b'), /恰好匹配一次/)
  await assert.rejects(prepare('missing', 'b'), /恰好匹配一次/)
  await assert.rejects(prepare('aaa', 'aaa'), /没有改动/)
  await assert.rejects(prepare('aaa', '\ufeffnew'), /保留 UTF-8/)
  await assert.rejects(prepare('aaa', '界'.repeat(22_000)), /64 KiB/)
  await writeFile(file, 'old\r\nnew\n')
  await assert.rejects(prepare('old', 'updated'), /一致的 LF 或 CRLF/)
  await writeFile(file, 'old\n' + '界'.repeat(6000))
  const largeEdit = await prepare('old', 'updated')
  assert.equal(largeEdit.truncated, true)
  assert.ok(Buffer.byteLength(largeEdit.diff, 'utf8') <= RESULT_BYTES)
  assert.match(largeEdit.diff, /补丁预览已截断/)
  assert.doesNotMatch(largeEdit.diff, /\uFFFD/)
  await writeFile(file, 'old\n' + 'x'.repeat(256 * 1024 - 4))
  await assert.rejects(prepare('old', 'updated'), /修改后的文件超过 256 KiB/)

  // Multi-edit batch (out of order) and overlap rejection.
  await writeFile(file, 'first = 1\nmiddle = 2\nlast = 3\n')
  const batched = await prepareWorkspaceEdits(
    root,
    path,
    [
      { oldText: 'last = 3', newText: 'last = 30' },
      { oldText: 'first = 1', newText: 'first = 10' },
    ],
    signal,
  )
  assert.equal(batched.truncated, false)
  assert.equal(batched.bytes.toString('utf8'), 'first = 10\nmiddle = 2\nlast = 30\n')
  await assert.rejects(
    prepareWorkspaceEdits(
      root,
      path,
      [
        { oldText: 'first = 1\nmiddle', newText: 'x' },
        { oldText: 'middle = 2', newText: 'y' },
      ],
      signal,
    ),
    /重叠/,
  )
})

test('file creation plans missing parents safely and supports truncated previews up to 256 KiB', async (t) => {
  const { root, signal } = await fixture(t)
  const prepare = (path, content) => prepareWorkspaceCreate(root, path, content, signal)
  const nested = await prepare('missing/nested/new.txt', 'text')
  assert.deepEqual(nested.createDirs, ['missing', 'missing/nested'])
  assert.equal(nested.truncated, false)
  await assert.rejects(prepare('.', ''), /文件路径/)
  await assert.rejects(prepare('new.txt', '\0'), /UTF-8/)
  await assert.rejects(prepare('new.txt', '\ud800'), /UTF-8/)
  await assert.rejects(prepare('new.txt', 'x'.repeat(256 * 1024 + 1)), /文件内容超过 256 KiB/)
  const large = await prepare('large.txt', '界'.repeat(7000))
  assert.equal(large.truncated, true)
  assert.ok(Buffer.byteLength(large.diff, 'utf8') <= RESULT_BYTES)
  assert.match(large.diff, /补丁预览已截断/)
  assert.equal((await prepare('empty.txt', '')).diff, '--- /dev/null\n+++ empty.txt\n')

  await mkdir(join(root, 'existing'))
  await writeFile(join(root, 'blocking.txt'), 'file')
  await assert.rejects(prepare('existing', 'text'), /目标已存在/)
  await assert.rejects(prepare('blocking.txt/child.txt', 'text'), /父路径不是目录/)
  assert.deepEqual((await readdir(root)).sort(), ['blocking.txt', 'existing'])
})

describe('Windows workspace files', { skip: process.platform !== 'win32', concurrency: 4 }, () => {
  const runFile = promisify(execFile)

  test('Windows creation preserves UTF-8 bytes and refuses an existing or changed target', async (t) => {
    const { root, signal } = await fixture(t)
    const path = "src/配置'settings.txt"
    const file = join(root, path)
    const content = '\ufeff首行\r\n末行'
    const prepare = () => prepareWorkspaceCreate(root, path, content, signal)
    await mkdir(dirname(file))
    const candidate = await prepare()
    assert.match(candidate.diff, /^--- \/dev\/null\n\+\+\+ src\//)
    assert.ok(candidate.diff.includes('+\ufeff首行\r\n+末行\n\\ No newline at end of file'))
    await assert.rejects(applyWorkspaceCreate(candidate, AbortSignal.abort()), {
      name: 'AbortError',
    })
    await assert.rejects(readFile(file), { code: 'ENOENT' })
    await writeFile(file, 'external')
    assert.equal(await applyWorkspaceCreate(candidate, signal), 'conflict')
    await assert.rejects(prepare(), /目标已存在/)
    assert.equal(await readFile(file, 'utf8'), 'external')

    await rename(dirname(file), join(root, 'previous'))
    await mkdir(dirname(file))
    await assert.rejects(applyWorkspaceCreate(candidate, signal), /父目录已变化/)
    assert.equal(await applyWorkspaceCreate(await prepare(), signal), 'applied')
    assert.deepEqual(await readFile(file), Buffer.from(content))
    assert.equal(
      await applyWorkspaceCreate(
        await prepareWorkspaceCreate(root, 'empty.txt', '', signal),
        signal,
      ),
      'applied',
    )
    assert.equal((await readFile(join(root, 'empty.txt'))).length, 0)
    assert.deepEqual(await readdir(dirname(file)), ["配置'settings.txt"])

    // Auto-create nested missing parent directories and write full >16 KiB UTF-8 content.
    const nestedContent = '行内容\n'.repeat(2500)
    const nested = await prepareWorkspaceCreate(root, 'deep/sub/large.txt', nestedContent, signal)
    assert.deepEqual(nested.createDirs, ['deep', 'deep/sub'])
    assert.equal(nested.truncated, true)
    assert.equal(await applyWorkspaceCreate(nested, signal), 'applied')
    assert.equal(await readFile(join(root, 'deep', 'sub', 'large.txt'), 'utf8'), nestedContent)
  })

  test('competing Windows creates publish exactly one draft without overwriting', async (t) => {
    const { root } = await fixture(t)
    const file = join(root, 'settings.txt')
    const contents = ['first', 'second']
    const results = await Promise.all(
      contents.map((content) => createWindowsFile(file, Buffer.from(content))),
    )
    assert.deepEqual([...results].sort(), ['applied', 'conflict'])
    assert.equal(await readFile(file, 'utf8'), contents[results.indexOf('applied')])
    assert.deepEqual(await readdir(root), ['settings.txt'])
  })

  test('Windows deletion supports UTF-8 files up to 256 KiB with truncated previews', async (t) => {
    const { root, signal } = await fixture(t)
    const path = 'delete.txt'
    const file = join(root, path)
    const prepare = () => prepareWorkspaceDelete(root, path, signal)
    await assert.rejects(prepare(), { code: 'ENOENT' })
    await writeFile(file, Buffer.from([0xff]))
    await assert.rejects(prepare(), /UTF-8/)
    await writeFile(file, 'x'.repeat(256 * 1024 + 1))
    await assert.rejects(prepare(), /256 KiB/)
    await writeFile(file, 'line\n'.repeat(5000))
    const large = await prepare()
    assert.equal(large.truncated, true)
    assert.ok(Buffer.byteLength(large.diff, 'utf8') <= RESULT_BYTES)
    assert.match(large.diff, /补丁预览已截断/)
    assert.equal(await applyWorkspaceDelete(large, signal), 'applied')
    await assert.rejects(readFile(file), { code: 'ENOENT' })
    await writeFile(file, '')
    assert.equal((await prepare()).diff, '--- delete.txt\n+++ /dev/null\n')
    assert.equal((await readFile(file)).length, 0)
  })

  test('Windows deletion keeps changed, replaced or busy files and deletes the approved identity', async (t) => {
    const { root, signal } = await fixture(t)
    const path = "配置'settings.txt"
    const file = join(root, path)
    const previous = join(root, 'previous.txt')
    const content = '\ufeff首行\r\n末行'
    await writeFile(file, content)
    const candidate = await prepareWorkspaceDelete(root, path, signal)
    assert.match(candidate.diff, /\n\+\+\+ \/dev\/null\n@@ /)
    assert.ok(candidate.diff.includes('-\ufeff首行\r\n-末行\n\\ No newline at end of file'))
    await assert.rejects(applyWorkspaceDelete(candidate, AbortSignal.abort()), {
      name: 'AbortError',
    })
    assert.equal(await readFile(file, 'utf8'), content)

    await writeFile(file, 'updated')
    assert.equal(await applyWorkspaceDelete(candidate, signal), 'conflict')
    assert.equal(await readFile(file, 'utf8'), 'updated')
    await writeFile(file, content)
    await rename(file, previous)
    assert.equal(await applyWorkspaceDelete(candidate, signal), 'conflict')
    assert.equal(
      await deleteWindowsFile(file, candidate.id, candidate.hash, RESULT_BYTES),
      'conflict',
    )

    await writeFile(file, content)
    assert.equal(await applyWorkspaceDelete(candidate, signal), 'conflict')
    assert.equal(await readFile(file, 'utf8'), content)
    await rename(previous, file)

    const writer = await open(file, 'r+')
    try {
      assert.equal(await applyWorkspaceDelete(candidate, signal), 'failed')
    } finally {
      await writer.close()
    }
    assert.equal(await readFile(file, 'utf8'), content)
    assert.equal(await applyWorkspaceDelete(candidate, signal), 'applied')
    assert.deepEqual(await readdir(root), [])
  })

  test('Windows replacement preserves approved bytes and the target DACL', async (t) => {
    const { root, signal } = await fixture(t)
    const path = "配置'settings.txt"
    const file = join(root, path)
    const original = '\ufeffhead\r\nmode = old\r\ntail\r\n'
    await writeFile(file, original)
    await runFile('icacls.exe', [file, '/inheritance:d'], { windowsHide: true })
    const acl = async () =>
      (
        await runFile(
          join(
            process.env.SystemRoot ?? 'C:\\Windows',
            'System32/WindowsPowerShell/v1.0/powershell.exe',
          ),
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            "[IO.File]::GetAccessControl($env:APP_TEST_FILE, 'Access').GetSecurityDescriptorSddlForm('Access')",
          ],
          { windowsHide: true, encoding: 'utf8', env: { ...process.env, APP_TEST_FILE: file } },
        )
      ).stdout.trim()
    const originalAcl = await acl()
    assert.match(originalAcl, /^D:P/)

    const candidate = await prepareWorkspaceEdit(
      root,
      path,
      'mode = old\ntail',
      'mode = new\ntail',
      signal,
    )
    assert.match(candidate.diff, /-mode = old\n\+mode = new/)
    assert.equal(await readFile(file, 'utf8'), original)
    await assert.rejects(applyWorkspaceEdit(candidate, AbortSignal.abort()), {
      name: 'AbortError',
    })
    assert.equal(await readFile(file, 'utf8'), original)
    assert.equal(await applyWorkspaceEdit(candidate, signal), 'applied')
    assert.deepEqual(await readFile(file), Buffer.from(original.replace('old', 'new')))
    assert.equal(await acl(), originalAcl)
    assert.deepEqual(await readdir(root), [path])
  })

  test('Windows replacement reports an access failure while a write handle is open', async (t) => {
    const { root, signal } = await fixture(t)
    const file = join(root, 'config.txt')
    await writeFile(file, 'mode = old\n')
    const candidate = await prepareWorkspaceEdit(root, 'config.txt', 'old', 'new', signal)
    // The handle allows Node's validation read, but conflicts with the replacement's sharing mode.
    const writer = await open(file, 'r+')
    try {
      assert.equal(await applyWorkspaceEdit(candidate, signal), 'failed')
    } finally {
      await writer.close()
    }
    assert.equal(await readFile(file, 'utf8'), 'mode = old\n')
    assert.deepEqual(await readdir(root), ['config.txt'])
  })

  test('competing Windows patches recheck bytes and file identity before writing', async (t) => {
    const { root, signal } = await fixture(t)
    const file = join(root, 'config.txt')
    await writeFile(file, 'mode = old\n')
    const prepare = (after, path = 'config.txt') =>
      prepareWorkspaceEdit(root, path, 'mode = old', after, signal)
    const obsolete = await prepare('mode = obsolete')
    await writeFile(file, 'mode = external\n')
    assert.equal(await applyWorkspaceEdit(obsolete, signal), 'conflict')
    assert.equal(await readFile(file, 'utf8'), 'mode = external\n')

    const replacement = join(root, 'replacement.txt')
    await writeFile(replacement, 'mode = old\n')
    await rename(replacement, file)
    assert.equal(await applyWorkspaceEdit(obsolete, signal), 'conflict')

    const candidates = await Promise.all([
      prepare('mode = first'),
      prepare('mode = second', 'CONFIG.TXT'),
    ])
    const results = await Promise.all(
      candidates.map((candidate) => applyWorkspaceEdit(candidate, signal)),
    )
    assert.deepEqual(results.sort(), ['applied', 'conflict'])
    assert.match(await readFile(file, 'utf8'), /^mode = (?:first|second)\n$/)
  })
})

test(
  'Windows commands pass the approved arguments literally and bound output',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const { root, signal } = await fixture(t)
    await mkdir(join(root, 'src'))
    const args = ['with spaces', '中文" & |', 'tail\\']
    const prepare = (argv) => prepareWorkspaceCommand(root, 'src', 'node.exe', argv, signal)
    const candidate = await prepare([
      '-e',
      'console.log(JSON.stringify([process.cwd(), ...process.argv.slice(1)]))',
      '--',
      ...args,
    ])
    const result = await runWorkspaceCommand(candidate, signal)
    assert.equal(result.status, 'completed')
    assert.deepEqual(JSON.parse(result.stdout), [join(root, 'src'), ...args])

    const noisy = await prepare([
      '-e',
      'process.stdout.write("HEAD_OUT\\n" + "y".repeat(25000) + "\\nTAIL_OUT_MARKER"); process.stderr.write("HEAD_ERR\\n" + "x".repeat(25000) + "\\nTAIL_ERR_MARKER"); process.exitCode = 7',
    ])
    const failure = await runWorkspaceCommand(noisy, signal)
    assert.equal(failure.status, 'failed')
    assert.equal(failure.summary, '退出码 7')
    assert.equal(failure.truncated, true)
    assert.ok(Buffer.byteLength(failure.stdout + failure.stderr, 'utf8') <= 16 * 1024)
    assert.match(failure.stdout, /^HEAD_OUT/)
    assert.match(failure.stdout, /TAIL_OUT_MARKER$/)
    assert.match(failure.stderr, /^HEAD_ERR/)
    assert.match(failure.stderr, /TAIL_ERR_MARKER$/)
    assert.doesNotMatch(failure.stdout + failure.stderr, /\uFFFD/)
  },
)

test(
  'Windows command approval supports Node cmd shims, guarded cmd scripts, and allowlisted env',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const { root, profile, signal } = await fixture(t)
    await symlink(profile, join(root, 'outside'), 'junction')
    const prepare = (cwd, program = 'node.exe', args = []) =>
      prepareWorkspaceCommand(root, cwd, program, args, signal)
    await assert.rejects(prepare('../profile'))
    await assert.rejects(prepare('outside'))
    await assert.rejects(prepare('.', join(root, 'script.ps1')), /\.exe/)

    // Whitelisted env keeps system/user dirs and drops secrets.
    const previousSecret = process.env.OPENAI_API_KEY
    process.env.OPENAI_API_KEY = 'sk-test-secret'
    try {
      const env = buildCommandEnv()
      assert.ok(env.SystemRoot)
      assert.equal(env.OPENAI_API_KEY, undefined)
      assert.equal(env.APP_API_TOKEN, undefined)
      if (process.env.USERPROFILE) assert.equal(env.USERPROFILE, process.env.USERPROFILE)
    } finally {
      if (previousSecret === undefined) delete process.env.OPENAI_API_KEY
      else process.env.OPENAI_API_KEY = previousSecret
    }

    // Node .cmd shim runs directly via node.exe (no shell), preserving shell metacharacters literally.
    const shimJs = join(root, 'cli.mjs')
    const shimCmd = join(root, 'mycli.cmd')
    await writeFile(shimJs, 'console.log(JSON.stringify(process.argv.slice(2)))')
    await writeFile(
      shimCmd,
      '@ECHO off\r\nIF EXIST "%~dp0\\node.exe" (\r\n  "%~dp0\\node.exe" "%~dp0\\cli.mjs" %*\r\n) ELSE (\r\n  node "%~dp0\\cli.mjs" %*\r\n)\r\n',
    )
    const trickyArgs = ['a & b', 'c | d', '中文 "quoted"']
    const nodeShimCandidate = await prepare('.', shimCmd, trickyArgs)
    assert.equal(nodeShimCandidate.preview.via, 'node_shim')
    const shimResult = await runWorkspaceCommand(nodeShimCandidate, signal)
    assert.equal(shimResult.status, 'completed')
    assert.deepEqual(JSON.parse(shimResult.stdout), trickyArgs)

    // Mutating the underlying JS entry after approval invalidates execution.
    await writeFile(shimJs, 'console.log("tampered")')
    await assert.rejects(runWorkspaceCommand(nodeShimCandidate, signal), /已变化/)

    // Generic .cmd script uses cmd.exe /d /s /c and rejects shell metacharacters.
    const rawCmd = join(root, 'echo-args.cmd')
    await writeFile(rawCmd, '@ECHO off\r\nECHO %~1 %~2\r\n')
    await assert.rejects(prepare('.', rawCmd, ['ok & calc']), /元字符/)
    await assert.rejects(prepare('.', rawCmd, ['%SystemRoot%']), /元字符/)
    const cmdCandidate = await prepare('.', rawCmd, ['hello world', 'plain'])
    assert.equal(cmdCandidate.preview.via, 'cmd_script')
    const cmdResult = await runWorkspaceCommand(cmdCandidate, signal)
    assert.equal(cmdResult.status, 'completed')
    assert.equal(cmdResult.stdout.trim(), 'hello world plain')

    await mkdir(join(root, 'src'))
    const directory = await prepare('src')
    await rename(join(root, 'src'), join(root, 'old-src'))
    await mkdir(join(root, 'src'))
    await assert.rejects(runWorkspaceCommand(directory, signal), /已变化/)

    const path = join(root, 'fixture.exe')
    await writeFile(path, 'fixture')
    const program = await prepare('.', path)
    await writeFile(path, 'changed fixture')
    await assert.rejects(runWorkspaceCommand(program, signal), /已变化/)
  },
)

test(
  'Windows command cancellation stops its child process and timeout is reported',
  { skip: process.platform !== 'win32', timeout: 20_000 },
  async (t) => {
    const { root, signal } = await fixture(t)
    const prepare = (script) =>
      prepareWorkspaceCommand(root, '.', 'node.exe', ['-e', script], signal)
    const idle = 'setTimeout(() => {}, 12000)'
    const child = [
      'require("node:fs").writeFileSync("processes.json", JSON.stringify([process.ppid, process.pid]))',
      idle,
    ].join('\n')
    const command = await prepare(
      [
        `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(child)}], {stdio: "ignore", windowsHide: true})`,
        idle,
      ].join('\n'),
    )
    const controller = new AbortController()
    const running = runWorkspaceCommand(command, AbortSignal.any([signal, controller.signal]))
    let pids
    try {
      for (let attempt = 0; attempt < 100 && !pids; attempt++) {
        const value = await readFile(join(root, 'processes.json'), 'utf8').catch(() => '')
        if (value.endsWith(']')) pids = JSON.parse(value)
        else await delay(30, undefined, { signal })
      }
      assert.ok(pids, 'The process tree started')
    } finally {
      controller.abort()
    }
    const stopped = await running
    assert.equal(stopped.summary, '命令已停止')
    for (const pid of pids) assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })

    const timeout = await runWorkspaceCommand(await prepare(idle), signal, 150)
    assert.equal(timeout.status, 'interrupted')
    assert.equal(timeout.summary, '命令执行超时')
  },
)

test(
  'Windows command cancellation after the parent exits leaves cleanup unconfirmed',
  { skip: process.platform !== 'win32', timeout: 20_000 },
  async (t) => {
    const { root, signal } = await fixture(t)
    const command = await prepareWorkspaceCommand(
      root,
      '.',
      'node.exe',
      ['-e', 'process.exit(0)'],
      signal,
    )
    const controller = new AbortController()
    const spawn = ChildProcess.prototype.spawn
    t.mock.method(ChildProcess.prototype, 'spawn', function (options) {
      this.once('exit', () => controller.abort())
      return spawn.call(this, options)
    })

    const result = await runWorkspaceCommand(command, AbortSignal.any([signal, controller.signal]))
    assert.equal(result.status, 'interrupted')
    assert.equal(result.summary, '命令结果待核对')
  },
)

test(
  'Windows command streams throttled live tail chunks via onOutput callback',
  { skip: process.platform !== 'win32', timeout: 15_000 },
  async (t) => {
    const { root, signal } = await fixture(t)
    const command = await prepareWorkspaceCommand(
      root,
      '.',
      'node.exe',
      [
        '-e',
        'console.log("step-1"); setTimeout(() => { console.log("step-2"); console.error("warn-3"); }, 220)',
      ],
      signal,
    )
    const tails = []
    const result = await runWorkspaceCommand(command, signal, undefined, (tail) => {
      tails.push(tail)
    })
    assert.equal(result.status, 'completed')
    assert.ok(tails.length >= 1)
    assert.ok(tails.some((item) => item.includes('step-1')))
  },
)
