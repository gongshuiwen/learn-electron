const FORBIDDEN_ENV_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const WINDOWS_BASE_ENV_KEYS = [
  'SystemDrive',
  'WINDIR',
  'COMSPEC',
  'PATHEXT',
  'OS',
  'PROCESSOR_ARCHITECTURE',
  'NUMBER_OF_PROCESSORS',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'ProgramData',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'CommonProgramFiles',
  'TEMP',
  'TMP',
  'PNPM_HOME',
  'CARGO_HOME',
  'RUSTUP_HOME',
  'GOPATH',
  'GOROOT',
  'JAVA_HOME',
  'PYTHONUTF8',
] as const

const POSIX_BASE_ENV_KEYS = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_CACHE_HOME',
  'XDG_RUNTIME_DIR',
  'PNPM_HOME',
  'CARGO_HOME',
  'RUSTUP_HOME',
  'GOPATH',
  'GOROOT',
  'JAVA_HOME',
  'PYTHONUTF8',
] as const

const NETWORK_AND_CERT_ENV_KEYS = [
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
] as const

export interface IsolatedEnvOptions {
  extraEnv?: Readonly<Record<string, string>>
  baseEnv?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  /** Include proxy and custom CA certificate variables. Defaults to true. */
  includeProxyAndCerts?: boolean
}

/**
 * Builds an isolated child-process environment from an explicit allowlist.
 * Host secrets (such as APP_API_TOKEN or model provider API keys) are never inherited.
 */
export function buildIsolatedEnv(options: IsolatedEnvOptions = {}): Record<string, string> {
  const {
    extraEnv,
    baseEnv = process.env,
    platform = process.platform,
    includeProxyAndCerts = true,
  } = options
  const env: Record<string, string> = {}

  if (platform === 'win32') {
    env.SystemRoot = baseEnv.SystemRoot?.trim() || 'C:\\Windows'
    const rawPath = baseEnv.Path ?? baseEnv.PATH ?? ''
    const pathEntries = rawPath
      .split(';')
      .map((entry) => entry.trim().replace(/^"(.+)"$/, '$1'))
      .filter(Boolean)
    if (pathEntries.length) env.Path = pathEntries.join(';')
    for (const key of WINDOWS_BASE_ENV_KEYS) {
      const value = baseEnv[key]
      if (value) env[key] = value
    }
  } else {
    for (const key of POSIX_BASE_ENV_KEYS) {
      const value = baseEnv[key]
      if (value) env[key] = value
    }
  }

  if (includeProxyAndCerts) {
    for (const key of NETWORK_AND_CERT_ENV_KEYS) {
      const value = baseEnv[key]
      if (value) env[key] = value
    }
  }

  if (extraEnv) {
    for (const [key, value] of Object.entries(extraEnv)) {
      if (FORBIDDEN_ENV_KEYS.has(key.toLowerCase())) continue
      env[key] = value
    }
  }

  return env
}
