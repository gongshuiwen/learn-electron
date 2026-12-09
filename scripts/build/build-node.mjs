import { rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const entryPoints = {
  'apps/server': ['src/entry/cli.ts', 'src/entry/desktop-child.ts', 'src/server.ts'],
  'packages/agent-runtime': ['src/index.ts'],
  'packages/chatgpt-auth': ['src/index.ts', 'src/links.ts'],
}
const target = process.argv[2]
if (target && !Object.hasOwn(entryPoints, target)) {
  throw new Error(`Unknown Node build target: ${target}`)
}

await Promise.all(
  (target ? [target] : Object.keys(entryPoints)).map(async (directory) => {
    const workspace = new URL(`../../${directory}/`, import.meta.url)
    await rm(new URL('out', workspace), { recursive: true, force: true })
    await build({
      absWorkingDir: fileURLToPath(workspace),
      entryPoints: entryPoints[directory],
      outbase: 'src',
      outdir: 'out',
      bundle: true,
      packages: 'external',
      platform: 'node',
      format: 'esm',
      target: 'node24',
      sourcemap: 'external',
    })
  }),
)
