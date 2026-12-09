import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { generate } from 'orval'
import { format } from 'oxfmt'
import config from '../../orval.config.mjs'
import { clientMetadata } from './openapi.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const output = new URL('../../apps/web/src/api/generated/client.ts', import.meta.url)

export function renderClientMetadata(document) {
  const banner =
    '// Generated from api/openapi.yaml. DO NOT EDIT.\n// Run pnpm run generate:client.\n'
  const content = Object.entries(clientMetadata(document))
    .map(([name, value]) => `export const ${name} = ${JSON.stringify(value, null, 2)} as const`)
    .join('\n')
  return `${banner}\n${content}\n`
}

export async function renderClientFiles() {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-client-'))
  if (
    dirname(resolve(directory)) !== resolve(tmpdir()) ||
    !basename(directory).startsWith('ashore-client-')
  )
    throw new Error('Unexpected client generation temporary directory')
  try {
    const staged = join(directory, 'client.ts')
    const { web } = await config()
    const metadata = renderClientMetadata(web.input.target)
    web.output.schemas.path = join(directory, 'schemas.ts')
    await generate(web, root, { output: staged, throwOnError: true })
    const options = JSON.parse(await readFile(join(root, '.oxfmtrc.json'), 'utf8'))
    const formattedEntries = await Promise.all(
      ['client.ts', 'schemas.ts', 'metadata.ts'].map(async (name) => {
        const result = await format(
          name,
          name === 'metadata.ts' ? metadata : await readFile(join(directory, name), 'utf8'),
          options,
        )
        if (result.errors.length) throw new Error('Cannot format generated HTTP client')
        return [name, result.code]
      }),
    )
    return Object.fromEntries(formattedEntries)
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
}

export async function syncClientFiles(files, { check = false, target = output } = {}) {
  for (const [name, code] of Object.entries(files)) {
    const destination =
      name === 'client.ts'
        ? target
        : new URL(name, target instanceof URL ? target : pathToFileURL(target))
    if (check) {
      const existing = await readFile(destination, 'utf8').catch((error) => {
        if (error.code === 'ENOENT') return ''
        throw error
      })
      if (existing !== code) throw new Error('HTTP client is stale; run pnpm run generate:client')
    } else {
      await mkdir(dirname(destination instanceof URL ? fileURLToPath(destination) : destination), {
        recursive: true,
      })
      await writeFile(destination, code)
    }
  }
}

export async function generateClient({ check = false, target = output } = {}) {
  const files = await renderClientFiles()
  await syncClientFiles(files, { check, target })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const check = process.argv.includes('--check')
  await generateClient({ check })
  console.log(check ? 'HTTP client is up to date' : 'Generated HTTP client')
}
