import { createHash } from 'node:crypto'
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, relative, resolve, sep } from 'node:path'
import { performance } from 'node:perf_hooks'

const CACHE_VERSION = 1
const DEFAULT_CACHE_RELATIVE_PATH = '.cache/check-fingerprints.json'

/**
 * Checks whose results are fully determined by a closed set of workspace paths
 * (inputs + generated outputs) and tool package versions.
 */
export const CHECK_CACHE_SPECS = {
  'lint:api': {
    paths: ['api'],
    packages: ['@stoplight/spectral-cli'],
  },
  'check:server-api': {
    paths: [
      'api',
      'scripts/openapi.mjs',
      'scripts/generate-server-api.mjs',
      '.oxfmtrc.json',
      'apps/server/src/contracts/generated/types.ts',
      'apps/server/src/contracts/generated/validators.js',
      'apps/server/src/contracts/generated/validators.d.ts',
      'apps/server/src/contracts/generated/http.ts',
    ],
    packages: [
      '@apidevtools/swagger-parser',
      'ajv',
      'esbuild',
      'json-schema-to-typescript',
      'oxfmt',
    ],
  },
  'check:client': {
    paths: [
      'api',
      'scripts/openapi.mjs',
      'scripts/generate-client.mjs',
      'orval.config.mjs',
      '.oxfmtrc.json',
      'apps/web/tsconfig.json',
      'tsconfig.base.json',
      'apps/web/package.json',
      'apps/web/src/api/generated/client.ts',
      'apps/web/src/api/generated/schemas.ts',
      'apps/web/src/api/generated/metadata.ts',
    ],
    packages: ['orval', 'oxfmt', '@apidevtools/swagger-parser'],
  },
}

function toPosixPath(filePath) {
  return filePath.split(sep).join('/')
}

function resolvePackageVersion(repoRequire, packageName) {
  try {
    const manifestPath = repoRequire.resolve(`${packageName}/package.json`)
    const { version } = JSON.parse(readFileSync(manifestPath, 'utf8'))
    return typeof version === 'string' ? version : null
  } catch {
    return null
  }
}

/**
 * Compute a deterministic SHA-256 fingerprint covering all declared files/directories
 * and tool package versions. Returns null if any required path or package is missing.
 */
export function computeTaskFingerprint(repoRoot, spec, { resolveVersion } = {}) {
  if (!spec) return null

  const files = new Set()
  for (const relPath of spec.paths ?? []) {
    const absPath = resolve(repoRoot, relPath)
    let stat
    try {
      stat = statSync(absPath)
    } catch {
      return null
    }
    if (stat.isDirectory()) {
      for (const entry of readdirSync(absPath, { recursive: true, withFileTypes: true })) {
        if (entry.isFile()) {
          files.add(toPosixPath(relative(repoRoot, resolve(entry.parentPath, entry.name))))
        }
      }
    } else if (stat.isFile()) {
      files.add(toPosixPath(relPath))
    } else {
      return null
    }
  }

  const hash = createHash('sha256')
  hash.update(`v${CACHE_VERSION}\0`)

  for (const relPath of [...files].sort()) {
    let content
    try {
      content = readFileSync(resolve(repoRoot, relPath))
    } catch {
      return null
    }
    hash.update(`${relPath}:${content.byteLength}\0`)
    hash.update(content)
    hash.update('\0')
  }

  const packages = [...(spec.packages ?? [])].sort()
  if (packages.length > 0) {
    const repoRequire = resolveVersion ? null : createRequire(resolve(repoRoot, 'package.json'))
    for (const pkg of packages) {
      const version = resolveVersion ? resolveVersion(pkg) : resolvePackageVersion(repoRequire, pkg)
      if (!version) return null
      hash.update(`pkg:${pkg}@${version}\0`)
    }
  }

  return hash.digest('hex')
}

function readCache(cachePath) {
  try {
    const raw = JSON.parse(readFileSync(cachePath, 'utf8'))
    if (raw?.version !== CACHE_VERSION || typeof raw.entries !== 'object' || raw.entries === null) {
      return {}
    }
    return { ...raw.entries }
  } catch {
    return {}
  }
}

function writeCache(cachePath, entries) {
  mkdirSync(dirname(cachePath), { recursive: true })
  const tempPath = `${cachePath}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(
      tempPath,
      `${JSON.stringify({ version: CACHE_VERSION, entries }, null, 2)}\n`,
      'utf8',
    )
    renameSync(tempPath, cachePath)
  } catch {
    rmSync(tempPath, { force: true })
  }
}

export function createCachedExecutor({
  root,
  cachePath = resolve(root, DEFAULT_CACHE_RELATIVE_PATH),
  useCache = true,
  specs = CHECK_CACHE_SPECS,
  execute,
  resolveVersion,
}) {
  const entries = useCache ? readCache(cachePath) : null
  let dirty = false

  async function run(task) {
    const spec = useCache ? specs[task.name] : null
    if (!spec) return execute(task)

    const start = performance.now()
    const preFingerprint = computeTaskFingerprint(root, spec, { resolveVersion })
    if (preFingerprint && entries[task.name] === preFingerprint) {
      return {
        name: task.name,
        ok: true,
        code: 0,
        durationMs: performance.now() - start,
        output: '',
        cached: true,
      }
    }

    const result = await execute(task)
    if (result.ok && preFingerprint) {
      // Re-verify fingerprint after execution to avoid caching mid-run edits (TOCTOU).
      if (computeTaskFingerprint(root, spec, { resolveVersion }) === preFingerprint) {
        entries[task.name] = preFingerprint
        dirty = true
      }
    } else if (!result.ok && task.name in entries) {
      delete entries[task.name]
      dirty = true
    }
    return result
  }

  function flush() {
    if (useCache && dirty) {
      writeCache(cachePath, entries)
      dirty = false
    }
  }

  return { execute: run, flush }
}
