import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import {
  readWorkspaceGitDiff,
  readWorkspaceGitStatus,
  WorkspaceError,
} from '../src/workspace/index.ts'

const execFileAsync = promisify(execFile)

async function git(cwd, args) {
  return execFileAsync('git', args, { cwd, windowsHide: true })
}

async function createTempDir(t, prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  t.after(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  return dir
}

test('readWorkspaceGitStatus returns available=false for a non-git directory', async (t) => {
  const dir = await createTempDir(t, 'ashore-nogit-')
  await writeFile(join(dir, 'plain.txt'), 'hello\n')

  const status = await readWorkspaceGitStatus(dir, new AbortController().signal)
  assert.equal(status.available, false)
  assert.equal(status.reason, 'not_git_repo')
  assert.deepEqual(status.entries, [])
})

test('readWorkspaceGitStatus and readWorkspaceGitDiff cover staged, unstaged, untracked, CJK filenames, and filter sensitive files', async (t) => {
  const dir = await createTempDir(t, 'ashore-git-')
  await git(dir, ['init', '-b', 'main'])
  await git(dir, ['config', 'user.email', 'test@example.com'])
  await git(dir, ['config', 'user.name', 'Test User'])

  await mkdir(join(dir, 'src'))
  await writeFile(join(dir, 'src', 'app.ts'), 'export const value = 1\n')
  await writeFile(join(dir, 'src', '中文 文档.md'), '# 标题\n')
  await git(dir, ['add', '.'])
  await git(dir, ['commit', '-m', 'init'])

  // Staged modification
  await writeFile(join(dir, 'src', 'app.ts'), 'export const value = 2\n')
  await git(dir, ['add', 'src/app.ts'])
  // Further unstaged modification on the same file
  await writeFile(join(dir, 'src', 'app.ts'), 'export const value = 3\n')
  // Unstaged modification on CJK + space filename
  await writeFile(join(dir, 'src', '中文 文档.md'), '# 新标题\n')
  // Untracked regular file + blocked sensitive file
  await writeFile(join(dir, 'src', 'added.ts'), 'export const fresh = true\n')
  await writeFile(join(dir, '.env.local'), 'API_KEY=secret\n')

  const signal = new AbortController().signal
  const status = await readWorkspaceGitStatus(dir, signal)
  assert.equal(status.available, true)
  assert.equal(status.branch, 'main')
  assert.ok(status.headShort && status.headShort.length === 7)
  assert.equal(
    status.entries.some((entry) => entry.path === '.env.local'),
    false,
  )

  const appEntry = status.entries.find((entry) => entry.path === 'src/app.ts')
  assert.deepEqual(appEntry, {
    path: 'src/app.ts',
    status: 'modified',
    staged: true,
    unstaged: true,
  })

  const cjkEntry = status.entries.find((entry) => entry.path === 'src/中文 文档.md')
  assert.deepEqual(cjkEntry, {
    path: 'src/中文 文档.md',
    status: 'modified',
    staged: false,
    unstaged: true,
  })

  const untrackedEntry = status.entries.find((entry) => entry.path === 'src/added.ts')
  assert.deepEqual(untrackedEntry, {
    path: 'src/added.ts',
    status: 'untracked',
    staged: false,
    unstaged: true,
  })

  const stagedDiff = await readWorkspaceGitDiff(dir, 'src/app.ts', 'staged', signal)
  assert.match(stagedDiff.diff, /-export const value = 1/)
  assert.match(stagedDiff.diff, /\+export const value = 2/)

  const unstagedDiff = await readWorkspaceGitDiff(dir, 'src/app.ts', 'unstaged', signal)
  assert.match(unstagedDiff.diff, /-export const value = 2/)
  assert.match(unstagedDiff.diff, /\+export const value = 3/)

  const untrackedDiff = await readWorkspaceGitDiff(dir, 'src/added.ts', 'unstaged', signal)
  assert.equal(untrackedDiff.status, 'untracked')
  assert.match(untrackedDiff.diff, /^--- \/dev\/null/m)
  assert.match(untrackedDiff.diff, /\+export const fresh = true/)

  await assert.rejects(
    () => readWorkspaceGitDiff(dir, '.env.local', 'unstaged', signal),
    WorkspaceError,
  )
})
