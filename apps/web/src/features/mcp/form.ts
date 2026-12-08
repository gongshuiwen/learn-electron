import {
  CredentialHeaders,
  httpConstraints,
  McpEnvVars,
  type McpApprovalPolicy,
  type McpServerStatus,
  type McpServerView,
  type SaveMcpServerRequest,
} from '@/api'

export type McpNotice = {
  text: string
  kind: 'neutral' | 'pending' | 'success' | 'error'
}

export type SecretEntryDraft = {
  id: string
  key: string
  value: string
}

export type McpFormDraft = {
  name: string
  description: string
  enabled: boolean
  transportType: 'http' | 'stdio'
  url: string
  command: string
  argsText: string
  cwd: string
  secretEntries: SecretEntryDraft[]
  clearSecrets: boolean
  timeoutSeconds: number
  approvalPolicy: McpApprovalPolicy
}

export type McpFieldErrors = Partial<
  Record<
    'name' | 'description' | 'url' | 'command' | 'args' | 'cwd' | 'secrets' | 'timeout',
    string
  >
>

export const mcpFieldIds: Record<keyof McpFieldErrors, string> = {
  name: 'setting-mcp-name',
  description: 'setting-mcp-description',
  url: 'setting-mcp-url',
  command: 'setting-mcp-command',
  args: 'setting-mcp-args',
  cwd: 'setting-mcp-cwd',
  secrets: 'setting-mcp-secrets',
  timeout: 'setting-mcp-timeout',
}

export const mcpStatusMeta: Record<
  McpServerStatus,
  { label: string; kind: 'ok' | 'warn' | 'pending' | 'muted' }
> = {
  connected: { label: '已连接', kind: 'ok' },
  connecting: { label: '连接中', kind: 'pending' },
  idle: { label: '未连接', kind: 'muted' },
  disconnected: { label: '已断开', kind: 'warn' },
  failed: { label: '连接失败', kind: 'warn' },
  disabled: { label: '已停用', kind: 'muted' },
}

export const mcpApprovalPolicyOptions: readonly {
  value: McpApprovalPolicy
  label: string
  description: string
  tone?: 'warning'
}[] = [
  {
    value: 'always',
    label: '逐次审批',
    description: '每次工具调用前均需你核对参数并确认',
  },
  {
    value: 'read_only_auto',
    label: '只读免审批',
    description: '仅声明 readOnlyHint 且非破坏性的工具自动执行，其余仍需审批',
  },
  {
    value: 'auto',
    label: '自动执行',
    description: '所有启用工具均直接调用，无需逐次确认',
    tone: 'warning',
  },
]

export const mcpApprovalPolicyLabels = Object.fromEntries(
  mcpApprovalPolicyOptions.map(({ value, label }) => [value, label]),
) as Record<McpApprovalPolicy, string>

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function exceedsTextLimit(value: string, maxLength: number): boolean {
  return value.length > maxLength || hasControlCharacter(value)
}

export function countEnabledTools(server: Pick<McpServerView, 'tools' | 'disabledTools'>): number {
  if (!server.tools.length) return 0
  const disabled = new Set(server.disabledTools)
  return server.tools.filter((tool) => !disabled.has(tool.name)).length
}

export function newSecretEntry(key = '', value = ''): SecretEntryDraft {
  return { id: crypto.randomUUID(), key, value }
}

export function initialMcpFormDraft(server: McpServerView | null): McpFormDraft {
  if (!server) {
    return {
      name: '',
      description: '',
      enabled: true,
      transportType: 'http',
      url: '',
      command: '',
      argsText: '',
      cwd: '',
      secretEntries: [],
      clearSecrets: false,
      timeoutSeconds: 60,
      approvalPolicy: 'always',
    }
  }
  return {
    name: server.name,
    description: server.description ?? '',
    enabled: server.enabled,
    transportType: server.transport.type,
    url: server.transport.type === 'http' ? server.transport.url : '',
    command: server.transport.type === 'stdio' ? server.transport.command : '',
    argsText: server.transport.type === 'stdio' ? server.transport.args.join('\n') : '',
    cwd: server.transport.type === 'stdio' ? (server.transport.cwd ?? '') : '',
    secretEntries: [],
    clearSecrets: false,
    timeoutSeconds: server.timeoutSeconds,
    approvalPolicy: server.approvalPolicy,
  }
}

export function parseArgsText(raw: string): string[] {
  if (!raw) return []
  return raw
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function formatMcpTransportTarget(server: McpServerView): string {
  if (server.transport.type === 'http') return server.transport.url
  const parts = [server.transport.command, ...server.transport.args]
  return parts.join(' ')
}

export function matchesMcpQuery(query: string, ...fields: Array<string | undefined>): boolean {
  const words = query.normalize('NFKC').trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean)
  if (!words.length) return true
  const haystack = fields.filter(Boolean).join(' ').normalize('NFKC').toLocaleLowerCase()
  return words.every((word) => haystack.includes(word))
}

export function validateMcpForm(
  draft: McpFormDraft,
  options: { stdioEnabled: boolean },
):
  | {
      ok: true
      parsedArgs: string[]
      parsedSecrets?: Record<string, string> | undefined
    }
  | {
      ok: false
      errors: McpFieldErrors
      firstField: keyof McpFieldErrors
    } {
  const errors: McpFieldErrors = {}
  const name = draft.name.trim()
  if (!name) errors.name = '请输入服务器名称'
  else if (
    name.length > httpConstraints.SaveMcpServerRequest.name['x-trimmed-utf16-maxLength'] ||
    hasControlCharacter(draft.name)
  ) {
    errors.name = '服务器名称过长或包含非法字符'
  }

  if (
    exceedsTextLimit(
      draft.description,
      httpConstraints.SaveMcpServerRequest.description['x-utf16-maxLength'],
    )
  ) {
    errors.description = '说明过长或包含非法字符'
  }

  let parsedArgs: string[] = []
  if (draft.transportType === 'http') {
    const rawUrl = draft.url.trim()
    if (!rawUrl) errors.url = '请输入 MCP HTTP 地址'
    else if (
      exceedsTextLimit(rawUrl, httpConstraints.McpHttpTransportInput.url['x-utf16-maxLength'])
    ) {
      errors.url = 'MCP HTTP 地址过长或包含非法字符'
    } else {
      try {
        const parsed = new URL(rawUrl)
        if (
          (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
          parsed.username ||
          parsed.password ||
          parsed.hash
        ) {
          errors.url = '必须是不含用户名、密码和片段的 http/https 地址'
        }
      } catch {
        errors.url = '请输入有效的 http/https 地址'
      }
    }
  } else {
    if (!options.stdioEnabled) {
      errors.command = '当前服务已禁用本地 Stdio MCP 服务器'
    } else {
      const command = draft.command.trim()
      if (!command) errors.command = '请输入启动命令（例如 npx、uvx 或 node）'
      else if (
        command.length > httpConstraints.McpStdioTransportInput.command['x-utf16-maxLength'] ||
        hasControlCharacter(draft.command)
      ) {
        errors.command = '启动命令过长或包含非法字符'
      }
    }

    parsedArgs = parseArgsText(draft.argsText)
    if (parsedArgs.length > httpConstraints.McpStdioTransportInput.args.maxItems) {
      errors.args = `启动参数最多 ${httpConstraints.McpStdioTransportInput.args.maxItems} 项`
    } else if (parsedArgs.some((item) => item.length > 4096 || item.includes('\0'))) {
      errors.args = '启动参数过长或包含非法空字符'
    }

    if (
      draft.cwd.trim() &&
      exceedsTextLimit(draft.cwd, httpConstraints.McpStdioTransportInput.cwd['x-utf16-maxLength'])
    ) {
      errors.cwd = '工作目录路径过长或包含非法字符'
    }
  }

  let parsedSecrets: Record<string, string> | undefined
  const activeRows = draft.secretEntries.filter((row) => row.key.trim() || row.value)
  if (!draft.clearSecrets && activeRows.length > 0) {
    const map: Record<string, string> = {}
    const seen = new Set<string>()
    let rowError: string | null = null
    for (const row of activeRows) {
      const key = row.key.trim()
      if (!key) {
        rowError = draft.transportType === 'http' ? '请求头名称不能为空' : '环境变量名不能为空'
        break
      }
      const dedupeKey = draft.transportType === 'http' ? key.toLocaleLowerCase() : key
      if (seen.has(dedupeKey)) {
        rowError =
          draft.transportType === 'http' ? `请求头「${key}」重复` : `环境变量「${key}」重复`
        break
      }
      seen.add(dedupeKey)
      map[key] = row.value
    }
    if (rowError) {
      errors.secrets = rowError
    } else {
      const schema = draft.transportType === 'http' ? CredentialHeaders : McpEnvVars
      const parsed = schema.safeParse(map)
      if (!parsed.success) {
        errors.secrets =
          draft.transportType === 'http'
            ? '请求头名称无效、包含保留头（如 Host）或值含非法字符（最多 20 项）'
            : '环境变量名须符合标识符规则，值不能含控制字符（最多 50 项）'
      } else {
        parsedSecrets = parsed.data
      }
    }
  }

  const { minimum, maximum } = httpConstraints.SaveMcpServerRequest.timeoutSeconds
  if (
    !Number.isInteger(draft.timeoutSeconds) ||
    draft.timeoutSeconds < minimum ||
    draft.timeoutSeconds > maximum
  ) {
    errors.timeout = `超时时间须为 ${minimum} 至 ${maximum} 秒的整数`
  }

  const firstField = Object.keys(errors)[0] as keyof McpFieldErrors | undefined
  if (firstField) return { ok: false, errors, firstField }
  return { ok: true, parsedArgs, parsedSecrets }
}

export function buildSaveMcpServerRequest({
  draft,
  existing,
  parsedArgs,
  parsedSecrets,
}: {
  draft: McpFormDraft
  existing: McpServerView | null
  parsedArgs: string[]
  parsedSecrets?: Record<string, string> | undefined
}): SaveMcpServerRequest {
  const description = draft.description.trim()
  const sameTransport = existing?.transport.type === draft.transportType
  const secretsPayload = draft.clearSecrets
    ? {}
    : parsedSecrets !== undefined
      ? parsedSecrets
      : sameTransport
        ? undefined
        : {}

  const transport: SaveMcpServerRequest['transport'] =
    draft.transportType === 'http'
      ? {
          type: 'http',
          url: draft.url.trim(),
          ...(secretsPayload !== undefined ? { headers: secretsPayload } : {}),
        }
      : {
          type: 'stdio',
          command: draft.command.trim(),
          args: parsedArgs,
          ...(draft.cwd.trim() ? { cwd: draft.cwd.trim() } : {}),
          ...(secretsPayload !== undefined ? { env: secretsPayload } : {}),
        }

  return {
    name: draft.name.trim(),
    ...(description ? { description } : {}),
    enabled: draft.enabled,
    transport,
    timeoutSeconds: draft.timeoutSeconds,
    approvalPolicy: draft.approvalPolicy,
    ...(existing ? { disabledTools: [...existing.disabledTools] } : {}),
  }
}

/** 基于已有 MCP 服务器构造仅更新启停或禁用工具列表的请求体，省略敏感字段以保留已保存凭据 */
export function patchMcpServerMeta(
  server: McpServerView,
  patch: { enabled?: boolean; disabledTools?: readonly string[] },
): SaveMcpServerRequest {
  const transport: SaveMcpServerRequest['transport'] =
    server.transport.type === 'http'
      ? { type: 'http', url: server.transport.url }
      : {
          type: 'stdio',
          command: server.transport.command,
          args: [...server.transport.args],
          ...(server.transport.cwd ? { cwd: server.transport.cwd } : {}),
        }
  return {
    name: server.name,
    ...(server.description ? { description: server.description } : {}),
    enabled: patch.enabled ?? server.enabled,
    transport,
    timeoutSeconds: server.timeoutSeconds,
    approvalPolicy: server.approvalPolicy,
    disabledTools: patch.disabledTools ? [...patch.disabledTools] : [...server.disabledTools],
  }
}

export function sameIdList(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined,
): boolean {
  const a = [...new Set(left ?? [])]
  const b = [...new Set(right ?? [])]
  return a.length === b.length && a.every((item, index) => item === b[index])
}
