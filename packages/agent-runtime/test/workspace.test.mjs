import assert from 'node:assert/strict'
import { ChildProcess, execFileSync } from 'node:child_process'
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
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import {
  authorizeWorkspace,
  listFiles,
  readFileLines,
  RESULT_BYTES,
  searchText,
} from '../src/workspace.ts'
import { prepareWorkspaceCommand, runWorkspaceCommand } from '../src/workspace-command.ts'
import { applyWorkspaceCreate, prepareWorkspaceCreate } from '../src/workspace-create.ts'
import { applyWorkspaceDelete, prepareWorkspaceDelete } from '../src/workspace-delete.ts'
import { applyWorkspaceEdit, prepareWorkspaceEdit } from '../src/workspace-edit.ts'
import { deleteWindowsFile } from '../src/windows-delete.ts'
import { createWindowsFile } from '../src/windows-write.ts'

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'learn-electron-workspace-'))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('learn-electron-workspace-'))
    await rm(directory, { recursive: true, force: true })
  })
  const root = join(directory, 'project')
  const profile = join(directory, 'profile')
  await Promise.all([mkdir(root), mkdir(profile)])
  const workspace = await authorizeWorkspace(root, profile)
  return { directory, root: workspace, profile, signal: t.signal }
}

test('workspace tools stay inside the selected directory and return live UTF-8 lines', async (t) => {
  const { directory, root, profile, signal } = await fixture(t)
  const source = join(root, 'src')
  const config = join(source, 'config.txt')
  await mkdir(source)
  await Promise.all([
    writeFile(config, '说明\r\nkey = live\r\nfooter\r\n'),
    writeFile(join(root, '.env'), 'key = hidden'),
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
  assert.equal((await listFiles(root, '.', signal)).text, 'src/')
  assert.equal((await searchText(root, '.', 'key', signal)).text, 'src/config.txt:2: key = live')
  assert.equal((await searchText(root, '.', 'KEY', signal)).text, '没有结果')
  await writeFile(config, '说明\nkey = updated')
  assert.equal(
    (await readFileLines(root, 'src/config.txt', 2, 1, signal)).text,
    'src/config.txt:2: key = updated',
  )
  await assert.rejects(listFiles(root, '.', AbortSignal.abort()), { name: 'AbortError' })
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
  for (let index = 0; index < 33; index++) {
    await writeFile(join(root, 'chunk-' + index + '.txt'), fullSize)
  }
  const scan = await searchText(root, '.', 'missing', signal)
  assert.match(scan.text, /\[结果已截断\]$/)
})

test('a patch requires a unique replacement and a complete bounded preview', async (t) => {
  const { root, signal } = await fixture(t)
  const path = 'config.txt'
  const file = join(root, path)
  const prepare = (before, after) => prepareWorkspaceEdit(root, path, before, after, signal)
  await writeFile(file, 'aaa\n')
  await assert.rejects(prepare('aa', 'b'), /恰好匹配一次/)
  await assert.rejects(prepare('missing', 'b'), /恰好匹配一次/)
  await assert.rejects(prepare('aaa', 'aaa'), /没有改动/)
  await assert.rejects(prepare('aaa', '\ufeffnew'), /保留 UTF-8/)
  await assert.rejects(prepare('aaa', '界'.repeat(6000)), /16 KiB/)
  await writeFile(file, 'old\r\nnew\n')
  await assert.rejects(prepare('old', 'updated'), /一致的 LF 或 CRLF/)
  await writeFile(file, 'old\n' + '界'.repeat(6000))
  await assert.rejects(prepare('old', 'updated'), /补丁预览超过 16 KiB/)
  await writeFile(file, 'old\n' + 'x'.repeat(256 * 1024 - 4))
  await assert.rejects(prepare('old', 'updated'), /修改后的文件超过 256 KiB/)
})

test('file creation requires an existing parent and a complete UTF-8 preview', async (t) => {
  const { root, signal } = await fixture(t)
  const prepare = (path, content) => prepareWorkspaceCreate(root, path, content, signal)
  await assert.rejects(prepare('missing/new.txt', 'text'), { code: 'ENOENT' })
  await assert.rejects(prepare('.', ''), /文件路径/)
  await assert.rejects(prepare('new.txt', '\0'), /UTF-8/)
  await assert.rejects(prepare('new.txt', '\ud800'), /UTF-8/)
  await assert.rejects(prepare('new.txt', '界'.repeat(6000)), /文件内容超过 16 KiB/)
  await assert.rejects(prepare('new.txt', '\n'.repeat(9000)), /补丁预览超过 16 KiB/)
  assert.equal((await prepare('empty.txt', '')).diff, '--- /dev/null\n+++ empty.txt\n')

  await mkdir(join(root, 'existing'))
  await assert.rejects(prepare('existing', 'text'), /目标已存在/)
  assert.deepEqual(await readdir(root), ['existing'])
})

test(
  'Windows creation preserves UTF-8 bytes and refuses an existing or changed target',
  { skip: process.platform !== 'win32' },
  async (t) => {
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
  },
)

test(
  'competing Windows creates publish exactly one draft without overwriting',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const { root } = await fixture(t)
    const file = join(root, 'settings.txt')
    const contents = ['first', 'second']
    const results = await Promise.all(
      contents.map((content) => createWindowsFile(file, Buffer.from(content))),
    )
    assert.deepEqual([...results].sort(), ['applied', 'conflict'])
    assert.equal(await readFile(file, 'utf8'), contents[results.indexOf('applied')])
    assert.deepEqual(await readdir(root), ['settings.txt'])
  },
)

test(
  'Windows deletion requires a complete UTF-8 preview',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const { root, signal } = await fixture(t)
    const path = 'delete.txt'
    const file = join(root, path)
    const prepare = () => prepareWorkspaceDelete(root, path, signal)
    await assert.rejects(prepare(), { code: 'ENOENT' })
    await writeFile(file, Buffer.from([0xff]))
    await assert.rejects(prepare(), /UTF-8/)
    await writeFile(file, '\n'.repeat(9000))
    await assert.rejects(prepare(), /补丁预览超过 16 KiB/)
    await writeFile(file, '')
    assert.equal((await prepare()).diff, '--- delete.txt\n+++ /dev/null\n')
    assert.equal((await readFile(file)).length, 0)
  },
)

test(
  'Windows deletion keeps changed, replaced or busy files and deletes the approved identity',
  { skip: process.platform !== 'win32' },
  async (t) => {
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
  },
)

test(
  'Windows replacement preserves approved bytes and the target DACL',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const { root, signal } = await fixture(t)
    const path = "配置'settings.txt"
    const file = join(root, path)
    const original = '\ufeffhead\r\nmode = old\r\ntail\r\n'
    await writeFile(file, original)
    execFileSync('icacls.exe', [file, '/inheritance:d'], { windowsHide: true })
    const acl = () =>
      execFileSync(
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
      ).trim()
    const originalAcl = acl()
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
    await assert.rejects(applyWorkspaceEdit(candidate, AbortSignal.abort()), { name: 'AbortError' })
    assert.equal(await readFile(file, 'utf8'), original)
    assert.equal(await applyWorkspaceEdit(candidate, signal), 'applied')
    assert.deepEqual(await readFile(file), Buffer.from(original.replace('old', 'new')))
    assert.equal(acl(), originalAcl)
    assert.deepEqual(await readdir(root), [path])
  },
)

test(
  'Windows replacement reports an access failure while a write handle is open',
  { skip: process.platform !== 'win32' },
  async (t) => {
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
  },
)

test(
  'competing Windows patches recheck bytes and file identity before writing',
  { skip: process.platform !== 'win32' },
  async (t) => {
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
  },
)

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
      'process.stderr.write("x".repeat(20000)); process.stdout.write("y".repeat(20000)); process.exitCode = 7',
    ])
    const failure = await runWorkspaceCommand(noisy, signal)
    assert.equal(failure.status, 'failed')
    assert.equal(failure.summary, '退出码 7')
    assert.equal(failure.truncated, true)
    assert.equal(Buffer.byteLength(failure.stdout + failure.stderr), 16 * 1024)
  },
)

test(
  'Windows command approval is bound to a local executable and unchanged workspace directory',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const { root, profile, signal } = await fixture(t)
    await symlink(profile, join(root, 'outside'), 'junction')
    const prepare = (cwd, program = 'node.exe') =>
      prepareWorkspaceCommand(root, cwd, program, [], signal)
    await assert.rejects(prepare('../profile'))
    await assert.rejects(prepare('outside'))
    await assert.rejects(prepare('.', join(root, 'script.cmd')), /\.exe/)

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
