import { copyFile, mkdir, chmod, writeFile, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

export function assertRuntimeVersion(versions, expectedVersion) {
  if (versions.electron) throw new Error('Prepare the server runtime using Node.js')
  if (!/^\d+\.\d+\.\d+$/.test(expectedVersion)) {
    throw new Error('Expected .nvmrc to pin an exact Node.js version (major.minor.patch)')
  }
  if (versions.node !== expectedVersion) {
    throw new Error(
      `Runtime preparation requires Node.js ${expectedVersion} from .nvmrc; current version is ${versions.node}. Switch Node.js versions before packaging.`,
    )
  }
}

export async function prepareRuntime(root = repoRoot) {
  // Validate before copying the executable or removing any deployment artifacts.
  const expectedVersion = (await readFile(join(root, '.nvmrc'), 'utf8')).trim()
  assertRuntimeVersion(process.versions, expectedVersion)

  const directory = join(root, 'out/runtime')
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
  await rm(join(root, 'out/server'), { recursive: true, force: true })
}

if (import.meta.main) {
  await prepareRuntime()
}
