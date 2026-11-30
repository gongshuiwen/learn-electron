import { readFile, rm, writeFile } from 'node:fs/promises'

const server = new URL('../out/server/', import.meta.url)
const manifestPath = new URL('package.json', server)
const { name, type } = JSON.parse(await readFile(manifestPath, 'utf8'))
if (name !== '@learn-electron/server' || type !== 'module') {
  throw new Error('Expected a deployed ESM server in out/server')
}

const metadata = [
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'node_modules/.modules.yaml',
  'node_modules/.pnpm-workspace-state-v1.json',
]
await Promise.all([
  ...metadata.map((path) => rm(new URL(path, server), { force: true })),
  rm(new URL('node_modules/.bin', server), { recursive: true, force: true }),
  rm(new URL('node_modules/.pnpm', server), { recursive: true, force: true }),
])
await writeFile(manifestPath, `${JSON.stringify({ name, private: true, type }, null, 2)}\n`)
