import { copyFile, mkdir, chmod, writeFile, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.versions.electron) throw new Error('Prepare the server runtime using Node.js')
const directory = fileURLToPath(new URL('../out/runtime/', import.meta.url))
await mkdir(directory, { recursive: true })
const target = join(directory, process.platform === 'win32' ? 'node.exe' : 'node')
await copyFile(process.execPath, target)
if (process.platform !== 'win32') await chmod(target, 0o755)

let license
try {
  license = await readFile(join(dirname(process.execPath), 'LICENSE'), 'utf8')
} catch {
  const response = await fetch(
    `https://raw.githubusercontent.com/nodejs/node/v${process.versions.node}/LICENSE`,
  )
  if (!response.ok) throw new Error('Unable to obtain the bundled Node.js license')
  license = await response.text()
}
await writeFile(join(directory, 'LICENSE'), license)

// Deploy needs an empty destination on every packaging run.
await rm(new URL('../out/server', import.meta.url), { recursive: true, force: true })
