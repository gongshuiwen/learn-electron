import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { authorizeWorkspace } from '@ashore/agent-runtime'
import { ChatError } from '../../src/chat/index.ts'
import { createHttpServer } from '../../src/http/index.ts'
import { WorkspaceService } from '../../src/workspace/index.ts'
import { assertApiResponse } from '../helpers/contracts.mjs'

const execFileAsync = promisify(execFile)
const TOKEN = 'workspace-http-test-token'

async function startWorkspaceHttpFixture(t, workspaceRoot) {
  const profileDir = await mkdtemp(join(tmpdir(), 'ashore-profile-'))
  t.after(async () => {
    await rm(profileDir, { recursive: true, force: true, maxRetries: 5 })
  })

  const workspace = new WorkspaceService({
    resolveAuthorizedRoot: async (projectId) => {
      if (projectId !== 'proj-1') throw new ChatError('project_not_found', '项目不存在')
      return authorizeWorkspace(workspaceRoot, profileDir)
    },
  })

  const app = createHttpServer({
    token: TOKEN,
    allowedOrigins: ['http://localhost:5173'],
    isClosing: () => false,
    chat: {},
    workspace,
    models: undefined,
    chatgpt: undefined,
  })
  const url = await app.listen({ port: 0, host: '127.0.0.1' })
  t.after(() => app.close())

  async function request(path, method = 'GET') {
    const response = await fetch(`${url}/api/v1${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        Origin: 'http://localhost:5173',
      },
    })
    return assertApiResponse(response, path, method)
  }
  return { request }
}

test('workspace HTTP routes enforce GET/query validation, expose safe tree/file/search/git, and match OpenAPI schemas', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ashore-http-ws-'))
  t.after(async () => {
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  })

  await execFileAsync('git', ['init', '-b', 'main'], { cwd: root, windowsHide: true })
  await execFileAsync('git', ['config', 'user.email', 'test@example.com'], {
    cwd: root,
    windowsHide: true,
  })
  await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: root, windowsHide: true })

  await mkdir(join(root, 'src'))
  await writeFile(join(root, 'src', 'index.ts'), 'export const hello = "ashore"\n')
  await writeFile(join(root, 'README.md'), '# Ashore Workbench\n')
  await execFileAsync('git', ['add', '.'], { cwd: root, windowsHide: true })
  await execFileAsync('git', ['commit', '-m', 'init'], { cwd: root, windowsHide: true })

  await writeFile(join(root, 'src', 'index.ts'), 'export const hello = "workbench"\n')
  await writeFile(join(root, '.env.local'), 'SECRET=nope\n')

  const { request } = await startWorkspaceHttpFixture(t, root)

  // Method not allowed
  const badMethod = await request('/projects/proj-1/workspace/tree', 'POST')
  assert.equal(badMethod.status, 405)
  assert.equal((await badMethod.json()).error.code, 'method_not_allowed')

  // Unknown project -> 404
  const missingProject = await request('/projects/unknown/workspace/tree')
  assert.equal(missingProject.status, 404)
  assert.equal((await missingProject.json()).error.code, 'project_not_found')

  // Tree endpoint
  const treeRes = await request('/projects/proj-1/workspace/tree')
  assert.equal(treeRes.status, 200)
  const tree = await treeRes.json()
  assert.equal(tree.path, '.')
  assert.equal(
    tree.entries.some((item) => item.name === 'src' && item.kind === 'dir'),
    true,
  )
  assert.equal(
    tree.entries.some((item) => item.name === '.env.local' && item.locked),
    true,
  )

  // File endpoint (valid + missing + blocked + missing query)
  const fileRes = await request('/projects/proj-1/workspace/file?path=src%2Findex.ts')
  assert.equal(fileRes.status, 200)
  const file = await fileRes.json()
  assert.equal(file.language, 'ts')
  assert.match(file.content, /workbench/)

  const missingFileRes = await request('/projects/proj-1/workspace/file?path=src%2Fnone.ts')
  assert.equal(missingFileRes.status, 404)
  assert.equal((await missingFileRes.json()).error.code, 'workspace_file_not_found')

  const blockedFileRes = await request('/projects/proj-1/workspace/file?path=.env.local')
  assert.equal(blockedFileRes.status, 400)
  assert.equal((await blockedFileRes.json()).error.code, 'workspace_path_invalid')

  const missingQueryRes = await request('/projects/proj-1/workspace/file')
  assert.equal(missingQueryRes.status, 400)

  // Search endpoint
  const searchRes = await request('/projects/proj-1/workspace/search?q=workbench')
  assert.equal(searchRes.status, 200)
  const search = await searchRes.json()
  assert.equal(search.matches.length, 2)
  assert.equal(
    search.matches.some((item) => item.path === 'src/index.ts'),
    true,
  )

  const exactSearchRes = await request(
    '/projects/proj-1/workspace/search?q=workbench&caseSensitive=true',
  )
  assert.equal(exactSearchRes.status, 200)
  const exactSearch = await exactSearchRes.json()
  assert.equal(exactSearch.matches.length, 1)
  assert.equal(exactSearch.matches[0].path, 'src/index.ts')

  // Git status + diff endpoints
  const gitStatusRes = await request('/projects/proj-1/workspace/git/status')
  assert.equal(gitStatusRes.status, 200)
  const gitStatus = await gitStatusRes.json()
  assert.equal(gitStatus.available, true)
  assert.equal(gitStatus.branch, 'main')
  assert.equal(
    gitStatus.entries.some((entry) => entry.path === '.env.local'),
    false,
  )
  assert.equal(
    gitStatus.entries.some((entry) => entry.path === 'src/index.ts'),
    true,
  )

  const gitDiffRes = await request(
    '/projects/proj-1/workspace/git/diff?path=src%2Findex.ts&scope=unstaged',
  )
  assert.equal(gitDiffRes.status, 200)
  const gitDiff = await gitDiffRes.json()
  assert.match(gitDiff.diff, /-export const hello = "ashore"/)
  assert.match(gitDiff.diff, /\+export const hello = "workbench"/)
})
