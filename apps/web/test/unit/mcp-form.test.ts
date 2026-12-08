import { expect, test, vi } from 'vitest'

vi.mock('@/platform', () => ({
  platform: { apiBaseUrl: '' },
}))

import type { McpServerView } from '@/api'
import {
  buildSaveMcpServerRequest,
  countEnabledTools,
  initialMcpFormDraft,
  newSecretEntry,
  parseArgsText,
  patchMcpServerMeta,
  sameIdList,
  validateMcpForm,
} from '@/features/mcp/form'

const existingHttp: McpServerView = {
  id: 'srv-http',
  revision: 2,
  name: 'Docs MCP',
  description: 'Internal docs',
  enabled: true,
  transport: {
    type: 'http',
    url: 'https://docs.example/mcp',
    hasHeaders: true,
    headerNames: ['Authorization'],
  },
  timeoutSeconds: 45,
  approvalPolicy: 'read_only_auto',
  disabledTools: ['dangerous_write'],
  status: 'connected',
  tools: [{ name: 'search_docs' }, { name: 'dangerous_write' }],
}

const existingStdio: McpServerView = {
  id: 'srv-stdio',
  revision: 1,
  name: 'Local FS',
  enabled: true,
  transport: {
    type: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem'],
    cwd: 'E:\\docs',
    hasEnv: true,
    envKeys: ['FS_TOKEN'],
  },
  timeoutSeconds: 60,
  approvalPolicy: 'always',
  disabledTools: [],
  status: 'idle',
  tools: [],
}

test('validateMcpForm validates HTTP URLs, forbidden headers, Stdio commands, env names, and timeout bounds', () => {
  const base = initialMcpFormDraft(null)
  const missing = validateMcpForm(base, { stdioEnabled: true })
  expect(missing.ok).toBe(false)
  if (!missing.ok) expect(missing.firstField).toBe('name')

  // Rejects non-http(s), embedded credentials, and URL fragments.
  for (const badUrl of [
    'ftp://example.com/mcp',
    'https://user:pass@example.com/mcp',
    'https://example.com/mcp#frag',
  ]) {
    const res = validateMcpForm({ ...base, name: 'Bad HTTP', url: badUrl }, { stdioEnabled: true })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.firstField).toBe('url')
  }

  // Rejects forbidden headers such as Host and duplicate header names (case-insensitive).
  const badHeader = validateMcpForm(
    {
      ...base,
      name: 'Docs',
      url: 'https://docs.example/mcp',
      secretEntries: [newSecretEntry('Host', 'evil.invalid')],
    },
    { stdioEnabled: true },
  )
  expect(badHeader.ok).toBe(false)
  if (!badHeader.ok) expect(badHeader.firstField).toBe('secrets')

  const dupHeader = validateMcpForm(
    {
      ...base,
      name: 'Docs',
      url: 'https://docs.example/mcp',
      secretEntries: [newSecretEntry('X-Key', '1'), newSecretEntry('x-key', '2')],
    },
    { stdioEnabled: true },
  )
  expect(dupHeader.ok).toBe(false)
  if (!dupHeader.ok) expect(dupHeader.firstField).toBe('secrets')

  // Rejects Stdio when stdioEnabled=false, and validates env identifier rules.
  const disabledStdio = validateMcpForm(
    { ...base, name: 'Local', transportType: 'stdio', command: 'node' },
    { stdioEnabled: false },
  )
  expect(disabledStdio.ok).toBe(false)
  if (!disabledStdio.ok) expect(disabledStdio.firstField).toBe('command')

  const badEnv = validateMcpForm(
    {
      ...base,
      name: 'Local',
      transportType: 'stdio',
      command: 'node',
      secretEntries: [newSecretEntry('123INVALID', 'val')],
    },
    { stdioEnabled: true },
  )
  expect(badEnv.ok).toBe(false)
  if (!badEnv.ok) expect(badEnv.firstField).toBe('secrets')

  // Rejects out-of-range timeouts.
  const badTimeout = validateMcpForm(
    { ...base, name: 'Docs', url: 'https://docs.example/mcp', timeoutSeconds: 500 },
    { stdioEnabled: true },
  )
  expect(badTimeout.ok).toBe(false)
  if (!badTimeout.ok) expect(badTimeout.firstField).toBe('timeout')

  expect(parseArgsText(' -y \n\n @scope/pkg \r\n --flag ')).toEqual(['-y', '@scope/pkg', '--flag'])
})

test('buildSaveMcpServerRequest and patchMcpServerMeta preserve, replace, or clear secrets accurately', () => {
  // Editing existing HTTP server without touching secrets omits headers so server keeps stored values.
  const keepDraft = initialMcpFormDraft(existingHttp)
  const keepCheck = validateMcpForm(keepDraft, { stdioEnabled: true })
  expect(keepCheck.ok).toBe(true)
  if (keepCheck.ok) {
    const payload = buildSaveMcpServerRequest({
      draft: { ...keepDraft, name: ' Docs v2 ' },
      existing: existingHttp,
      parsedArgs: keepCheck.parsedArgs,
      parsedSecrets: keepCheck.parsedSecrets,
    })
    expect(payload.name).toBe('Docs v2')
    expect(payload.disabledTools).toEqual(['dangerous_write'])
    expect(payload.transport).toEqual({ type: 'http', url: 'https://docs.example/mcp' })
    expect('headers' in payload.transport).toBe(false)
  }

  // Checking clearSecrets sends explicit empty object `{}` to wipe stored headers.
  const clearDraft = { ...keepDraft, clearSecrets: true }
  const clearCheck = validateMcpForm(clearDraft, { stdioEnabled: true })
  expect(clearCheck.ok).toBe(true)
  if (clearCheck.ok) {
    const payload = buildSaveMcpServerRequest({
      draft: clearDraft,
      existing: existingHttp,
      parsedArgs: clearCheck.parsedArgs,
      parsedSecrets: clearCheck.parsedSecrets,
    })
    expect(payload.transport).toEqual({
      type: 'http',
      url: 'https://docs.example/mcp',
      headers: {},
    })
  }

  // Replacing Stdio env sends the new literal map and preserves trimmed args/cwd.
  const stdioDraft = {
    ...initialMcpFormDraft(existingStdio),
    secretEntries: [newSecretEntry('NEW_FLAG', 'value-1')],
  }
  const stdioCheck = validateMcpForm(stdioDraft, { stdioEnabled: true })
  expect(stdioCheck.ok).toBe(true)
  if (stdioCheck.ok) {
    const payload = buildSaveMcpServerRequest({
      draft: stdioDraft,
      existing: existingStdio,
      parsedArgs: stdioCheck.parsedArgs,
      parsedSecrets: stdioCheck.parsedSecrets,
    })
    expect(payload.transport).toEqual({
      type: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem'],
      cwd: 'E:\\docs',
      env: { NEW_FLAG: 'value-1' },
    })
  }

  // patchMcpServerMeta never sends headers/env when toggling enabled or disabledTools.
  const patched = patchMcpServerMeta(existingHttp, {
    enabled: false,
    disabledTools: ['search_docs'],
  })
  expect(patched.enabled).toBe(false)
  expect(patched.disabledTools).toEqual(['search_docs'])
  expect('headers' in patched.transport).toBe(false)

  expect(sameIdList(['a', 'b'], ['a', 'b'])).toBe(true)
  expect(sameIdList(['a', 'a'], ['a'])).toBe(true)
  expect(sameIdList([], undefined)).toBe(true)
  expect(sameIdList(['a'], ['b'])).toBe(false)
  expect(countEnabledTools(existingHttp)).toBe(1)
  expect(countEnabledTools(existingStdio)).toBe(0)
})
