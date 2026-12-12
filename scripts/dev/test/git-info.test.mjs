import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { readGitInfo } from '../git-info.ts'

async function makeTempDir(t, prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  t.after(async () => {
    assert.equal(dirname(resolve(dir)), resolve(tmpdir()))
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  return dir
}

test('readGitInfo reads standard branch and loose commit hash', async (t) => {
  const repo = await makeTempDir(t, 'git-info-standard-')
  await mkdir(join(repo, '.git', 'refs', 'heads', 'feat'), { recursive: true })
  await writeFile(join(repo, '.git', 'HEAD'), 'ref: refs/heads/feat/dev-toolbar\n')
  await writeFile(
    join(repo, '.git', 'refs', 'heads', 'feat', 'dev-toolbar'),
    'a4f92c1deadbeef0123456789abcdef012345678\n',
  )

  assert.deepEqual(readGitInfo(repo), {
    branch: 'feat/dev-toolbar',
    commit: 'a4f92c1',
    detached: false,
    worktree: basename(repo),
    isWorktree: false,
  })
})

test('readGitInfo resolves commit hash from packed-refs when loose ref is absent', async (t) => {
  const repo = await makeTempDir(t, 'git-info-packed-')
  await mkdir(join(repo, '.git'), { recursive: true })
  await writeFile(join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n')
  await writeFile(
    join(repo, '.git', 'packed-refs'),
    [
      '# pack-refs with: peeled fully-peeled sorted',
      '0123456789abcdef0123456789abcdef01234567 refs/heads/other',
      'fedcba9876543210fedcba9876543210fedcba98 refs/heads/main',
    ].join('\n'),
  )

  assert.deepEqual(readGitInfo(repo), {
    branch: 'main',
    commit: 'fedcba9',
    detached: false,
    worktree: basename(repo),
    isWorktree: false,
  })
})

test('readGitInfo formats detached HEAD as detached@shortSha', async (t) => {
  const repo = await makeTempDir(t, 'git-info-detached-')
  await mkdir(join(repo, '.git'), { recursive: true })
  await writeFile(join(repo, '.git', 'HEAD'), 'ABCDEF1234567890abcdef1234567890abcdef12\n')

  assert.deepEqual(readGitInfo(repo), {
    branch: 'detached@abcdef1',
    commit: 'abcdef1',
    detached: true,
    worktree: basename(repo),
    isWorktree: false,
  })
})

test('readGitInfo resolves linked git worktree pointer file and shared commonDir', async (t) => {
  const root = await makeTempDir(t, 'git-info-worktree-root-')
  const commonGit = join(root, 'main-repo', '.git')
  const worktreeGit = join(commonGit, 'worktrees', 'wt-demo')
  const worktreeDir = join(root, 'wt-demo')

  await mkdir(join(commonGit, 'refs', 'heads'), { recursive: true })
  await mkdir(worktreeGit, { recursive: true })
  await mkdir(worktreeDir, { recursive: true })

  await writeFile(join(worktreeDir, '.git'), `gitdir: ${worktreeGit}\n`)
  await writeFile(join(worktreeGit, 'commondir'), '../..\n')
  await writeFile(join(worktreeGit, 'HEAD'), 'ref: refs/heads/fix/topbar\n')
  await mkdir(join(commonGit, 'refs', 'heads', 'fix'), { recursive: true })
  await writeFile(
    join(commonGit, 'refs', 'heads', 'fix', 'topbar'),
    '9988776655443322110099887766554433221100\n',
  )

  assert.deepEqual(readGitInfo(worktreeDir), {
    branch: 'fix/topbar',
    commit: '9988776',
    detached: false,
    worktree: 'wt-demo',
    isWorktree: true,
  })
})

test('readGitInfo returns null gracefully outside a git repository', async (t) => {
  const plainDir = await makeTempDir(t, 'git-info-none-')
  assert.equal(readGitInfo(plainDir), null)
})
