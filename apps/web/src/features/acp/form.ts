import {
  AcpEnvVars,
  httpConstraints,
  type AcpAgentView,
  type AcpPresetKind,
  type SaveAcpAgentRequest,
} from '@/api'
import type { SecretEntryDraft } from '@/components'

export type AcpNotice = {
  text: string
  kind: 'neutral' | 'pending' | 'success' | 'error'
}

export type AcpPresetSpec = {
  preset: AcpPresetKind
  label: string
  shortLabel: string
  defaultName: string
  command: string
  args: readonly string[]
}

export const acpPresetMeta: Record<AcpPresetKind, AcpPresetSpec> = {
  agy: {
    preset: 'agy',
    label: 'Antigravity',
    shortLabel: 'agy',
    defaultName: 'Antigravity (agy)',
    command: 'agy',
    args: ['acp'],
  },
  codex: {
    preset: 'codex',
    label: 'OpenAI Codex',
    shortLabel: 'codex',
    defaultName: 'OpenAI Codex',
    command: 'npx',
    args: ['-y', '@agentclientprotocol/codex-acp'],
  },
  custom: {
    preset: 'custom',
    label: '自定义',
    shortLabel: '自定义',
    defaultName: '',
    command: '',
    args: [],
  },
}

export const acpPresetList: readonly AcpPresetSpec[] = [
  acpPresetMeta.agy,
  acpPresetMeta.codex,
  acpPresetMeta.custom,
]

export const codexQuickCommands: readonly {
  id: 'npx' | 'pnpm' | 'global'
  label: string
  command: string
  args: readonly string[]
}[] = [
  {
    id: 'npx',
    label: 'npx（默认）',
    command: 'npx',
    args: ['-y', '@agentclientprotocol/codex-acp'],
  },
  {
    id: 'pnpm',
    label: 'pnpm dlx（Windows 推荐）',
    command: 'pnpm',
    args: ['dlx', '@agentclientprotocol/codex-acp'],
  },
  { id: 'global', label: '本地 codex-acp', command: 'codex-acp', args: [] },
]

const acpStatusMeta = {
  running: { label: '运行中', kind: 'running' },
  testing: { label: '测试中', kind: 'pending' },
  connected: { label: '已连通', kind: 'ok' },
  idle: { label: '空闲', kind: 'muted' },
  untested: { label: '未测试', kind: 'muted' },
  error: { label: '连接异常', kind: 'warn' },
  disabled: { label: '已停用', kind: 'muted' },
} as const

const acpFeatures = [
  { key: 'supportsLoadSession', label: '续聊', text: '支持续聊' },
  { key: 'supportsImages', label: '图片', text: '支持图片' },
  { key: 'supportsMcpHttp', label: 'HTTP MCP', text: '支持 HTTP MCP' },
] as const

export const acpTimeoutRange = {
  minSeconds: Math.ceil(httpConstraints.SaveAcpAgentRequest.timeoutMs.minimum / 1000),
  maxSeconds: Math.floor(httpConstraints.SaveAcpAgentRequest.timeoutMs.maximum / 1000),
  defaultSeconds: 30,
} as const

export type AcpFormDraft = {
  preset: AcpPresetKind
  name: string
  command: string
  argsText: string
  envEntries: SecretEntryDraft[]
  clearEnv: boolean
  timeoutSeconds: number
  enabled: boolean
}

export type AcpFieldErrors = Partial<
  Record<'name' | 'command' | 'args' | 'env' | 'timeout', string>
>

export const acpFieldIds: Record<keyof AcpFieldErrors, string> = {
  name: 'setting-acp-name',
  command: 'setting-acp-command',
  args: 'setting-acp-args',
  env: 'setting-acp-env',
  timeout: 'setting-acp-timeout',
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export function parseAcpArgsText(raw: string): string[] {
  return raw
    ? raw
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter(Boolean)
    : []
}

export function formatAcpCommand(profile: Pick<AcpAgentView, 'command' | 'args'>): string {
  return [profile.command, ...profile.args].join(' ')
}

export function getAcpSummary(profile: AcpAgentView, activity?: 'running' | 'testing') {
  const { agentName, agentVersion } = profile
  const features = acpFeatures.filter(({ key }) => profile[key])
  const server = agentName && agentVersion ? `${agentName} ${agentVersion}` : agentName
  const status = activity ?? (profile.enabled ? profile.status : 'disabled')
  // 探测成功后也可能处于 idle。能力为 false 表示已探测，仅缺失字段才算未知。
  const untested =
    status === 'idle' &&
    !agentName &&
    !agentVersion &&
    !profile.configOptions?.length &&
    acpFeatures.every(({ key }) => profile[key] === undefined)
  return {
    preset: acpPresetMeta[profile.preset],
    status: acpStatusMeta[untested ? 'untested' : status],
    features,
    text: [server, ...features.map((feature) => feature.text)].filter(Boolean).join(' · '),
  }
}

export function initialAcpFormDraft(
  existing: AcpAgentView | null,
  preset?: AcpPresetKind,
): AcpFormDraft {
  if (!existing) {
    const spec = acpPresetMeta[preset ?? 'agy']
    return {
      preset: spec.preset,
      name: spec.defaultName,
      command: spec.command,
      argsText: spec.args.join('\n'),
      envEntries: [],
      clearEnv: false,
      timeoutSeconds: acpTimeoutRange.defaultSeconds,
      enabled: true,
    }
  }
  return {
    preset: existing.preset,
    name: existing.name,
    command: existing.command,
    argsText: existing.args.join('\n'),
    envEntries: [],
    clearEnv: false,
    timeoutSeconds: Math.round(existing.timeoutMs / 1000),
    enabled: existing.enabled,
  }
}

function isPresetCommandPair(preset: AcpPresetKind, command: string, argsText: string): boolean {
  const spec = acpPresetMeta[preset]
  const cmd = command.trim()
  const args = argsText.trim()
  if (cmd === spec.command && args === spec.args.join('\n')) return true
  return (
    preset === 'codex' &&
    codexQuickCommands.some((item) => cmd === item.command && args === item.args.join('\n'))
  )
}

export function applyAcpPreset(
  draft: AcpFormDraft,
  nextPreset: AcpPresetKind,
  isNew: boolean,
): AcpFormDraft {
  if (nextPreset === draft.preset) return draft
  if (!isNew) return { ...draft, preset: nextPreset }
  const prevSpec = acpPresetMeta[draft.preset]
  const nextSpec = acpPresetMeta[nextPreset]
  const keepCustomName = draft.name.trim() !== '' && draft.name.trim() !== prevSpec.defaultName
  const keepCustomCmd =
    (draft.command.trim() !== '' || draft.argsText.trim() !== '') &&
    !isPresetCommandPair(draft.preset, draft.command, draft.argsText)

  return {
    ...draft,
    preset: nextPreset,
    name: keepCustomName ? draft.name : nextSpec.defaultName,
    command: keepCustomCmd ? draft.command : nextSpec.command,
    argsText: keepCustomCmd ? draft.argsText : nextSpec.args.join('\n'),
  }
}

export function validateAcpForm(
  draft: AcpFormDraft,
):
  | { ok: true; parsedArgs: string[]; parsedEnv?: Record<string, string> | undefined }
  | { ok: false; errors: AcpFieldErrors; firstField: keyof AcpFieldErrors } {
  const errors: AcpFieldErrors = {}
  const name = draft.name.trim()
  if (!name) errors.name = '请输入代理名称'
  else if (
    name.length > httpConstraints.SaveAcpAgentRequest.name['x-trimmed-utf16-maxLength'] ||
    hasControlChar(draft.name)
  ) {
    errors.name = '代理名称过长或包含非法字符'
  }

  const command = draft.command.trim()
  if (!command) errors.command = '请输入启动命令（例如 agy、npx 或 pnpm）'
  else if (
    command.length > httpConstraints.SaveAcpAgentRequest.command['x-utf16-maxLength'] ||
    hasControlChar(draft.command)
  ) {
    errors.command = '启动命令过长或包含非法字符'
  }

  const parsedArgs = parseAcpArgsText(draft.argsText)
  if (parsedArgs.length > httpConstraints.SaveAcpAgentRequest.args.maxItems) {
    errors.args = `启动参数最多 ${httpConstraints.SaveAcpAgentRequest.args.maxItems} 项`
  } else if (parsedArgs.some((item) => item.length > 4096 || item.includes('\0'))) {
    errors.args = '启动参数过长或包含非法空字符'
  }

  let parsedEnv: Record<string, string> | undefined
  const activeRows = draft.envEntries.filter((row) => row.key.trim() || row.value)
  if (!draft.clearEnv && activeRows.length > 0) {
    const map: Record<string, string> = {}
    for (const row of activeRows) {
      const key = row.key.trim()
      if (!key) {
        errors.env = '环境变量名不能为空'
        break
      }
      if (Object.hasOwn(map, key)) {
        errors.env = `环境变量「${key}」重复`
        break
      }
      map[key] = row.value
    }
    if (!errors.env) {
      const parsed = AcpEnvVars.safeParse(map)
      if (!parsed.success) {
        errors.env = '环境变量名须符合标识符规则，值不能含控制字符（最多 50 项）'
      } else {
        parsedEnv = parsed.data
      }
    }
  }

  if (
    !Number.isInteger(draft.timeoutSeconds) ||
    draft.timeoutSeconds < acpTimeoutRange.minSeconds ||
    draft.timeoutSeconds > acpTimeoutRange.maxSeconds
  ) {
    errors.timeout = `超时时间须为 ${acpTimeoutRange.minSeconds} 至 ${acpTimeoutRange.maxSeconds} 秒的整数`
  }

  const firstField = Object.keys(errors)[0] as keyof AcpFieldErrors | undefined
  return firstField ? { ok: false, errors, firstField } : { ok: true, parsedArgs, parsedEnv }
}

export function buildSaveAcpAgentRequest({
  draft,
  parsedArgs,
  parsedEnv,
}: {
  draft: AcpFormDraft
  parsedArgs: string[]
  parsedEnv?: Record<string, string> | undefined
}): SaveAcpAgentRequest {
  const envPayload = draft.clearEnv ? {} : parsedEnv
  return {
    name: draft.name.trim(),
    preset: draft.preset,
    enabled: draft.enabled,
    command: draft.command.trim(),
    args: parsedArgs,
    ...(envPayload !== undefined ? { env: envPayload } : {}),
    timeoutMs: draft.timeoutSeconds * 1000,
  }
}

/** 基于已有 ACP 代理构造仅更新启停的请求体，省略 env 字段以保留已保存环境变量 */
export function patchAcpAgentEnabled(profile: AcpAgentView, enabled: boolean): SaveAcpAgentRequest {
  return {
    name: profile.name,
    preset: profile.preset,
    enabled,
    command: profile.command,
    args: [...profile.args],
    timeoutMs: profile.timeoutMs,
  }
}
