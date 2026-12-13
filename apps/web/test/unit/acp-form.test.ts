import { expect, test, vi } from 'vitest'

vi.mock('@/platform', () => ({
  platform: { apiBaseUrl: '' },
}))

import type { AcpAgentView } from '@/api'
import { newSecretEntry } from '@/components'
import {
  acpTimeoutRange,
  applyAcpPreset,
  buildSaveAcpAgentRequest,
  codexQuickCommands,
  formatAcpCapabilities,
  formatAcpCommand,
  initialAcpFormDraft,
  parseAcpArgsText,
  patchAcpAgentEnabled,
  validateAcpForm,
} from '@/features/acp/form'

const existingAgy: AcpAgentView = {
  id: 'acp-agy',
  name: 'Antigravity (agy)',
  preset: 'agy',
  enabled: true,
  command: 'agy',
  args: ['acp'],
  hasEnv: true,
  envKeys: ['AGY_PROFILE'],
  timeoutMs: 45_000,
  status: 'connected',
  agentName: 'Antigravity ACP Server',
  agentVersion: '1.5.18',
  supportsLoadSession: true,
  supportsImages: true,
}

test('presets populate defaults and preserve user-customized fields when switching presets', () => {
  const agy = initialAcpFormDraft(null, 'agy')
  expect(agy.name).toBe('Antigravity (agy)')
  expect(agy.command).toBe('agy')
  expect(agy.argsText).toBe('acp')

  const switchedToCodex = applyAcpPreset(agy, 'codex', true)
  expect(switchedToCodex.name).toBe('OpenAI Codex')
  expect(switchedToCodex.command).toBe('npx')
  expect(switchedToCodex.argsText).toBe('-y\n@agentclientprotocol/codex-acp')

  // Switching from a codex quick-command variant still treats command as preset default.
  const pnpmCodex = {
    ...switchedToCodex,
    command: codexQuickCommands[1]!.command,
    argsText: codexQuickCommands[1]!.args.join('\n'),
  }
  const switchedToCustom = applyAcpPreset(pnpmCodex, 'custom', true)
  expect(switchedToCustom.name).toBe('')
  expect(switchedToCustom.command).toBe('')
  expect(switchedToCustom.argsText).toBe('')

  // Custom user-entered name and command are preserved when switching preset.
  const customNamed = applyAcpPreset(
    { ...agy, name: '我的代理', command: '/opt/my-agent', argsText: '--stdio' },
    'codex',
    true,
  )
  expect(customNamed.preset).toBe('codex')
  expect(customNamed.name).toBe('我的代理')
  expect(customNamed.command).toBe('/opt/my-agent')
  expect(customNamed.argsText).toBe('--stdio')

  // Editing an existing profile only changes the preset label, never overwriting command.
  const editDraft = initialAcpFormDraft(existingAgy)
  expect(editDraft.timeoutSeconds).toBe(45)
  const editSwitched = applyAcpPreset(editDraft, 'codex', false)
  expect(editSwitched.preset).toBe('codex')
  expect(editSwitched.command).toBe('agy')
})

test('validateAcpForm checks required fields, args, env names, duplicates, and timeout bounds', () => {
  const emptyCustom = initialAcpFormDraft(null, 'custom')
  const missingName = validateAcpForm(emptyCustom)
  expect(missingName.ok).toBe(false)
  if (!missingName.ok) expect(missingName.firstField).toBe('name')

  const missingCommand = validateAcpForm({ ...emptyCustom, name: 'My ACP' })
  expect(missingCommand.ok).toBe(false)
  if (!missingCommand.ok) expect(missingCommand.firstField).toBe('command')

  const dupEnv = validateAcpForm({
    ...emptyCustom,
    name: 'My ACP',
    command: 'agy',
    envEntries: [newSecretEntry('FOO', '1'), newSecretEntry('FOO', '2')],
  })
  expect(dupEnv.ok).toBe(false)
  if (!dupEnv.ok) expect(dupEnv.firstField).toBe('env')

  const badEnvKey = validateAcpForm({
    ...emptyCustom,
    name: 'My ACP',
    command: 'agy',
    envEntries: [newSecretEntry('123BAD', 'val')],
  })
  expect(badEnvKey.ok).toBe(false)
  if (!badEnvKey.ok) expect(badEnvKey.firstField).toBe('env')

  const badTimeout = validateAcpForm({
    ...emptyCustom,
    name: 'My ACP',
    command: 'agy',
    timeoutSeconds: acpTimeoutRange.minSeconds - 1,
  })
  expect(badTimeout.ok).toBe(false)
  if (!badTimeout.ok) expect(badTimeout.firstField).toBe('timeout')

  const ok = validateAcpForm({
    ...emptyCustom,
    name: '  Codex Local  ',
    command: 'pnpm',
    argsText: ' dlx \n\n @agentclientprotocol/codex-acp \r\n',
    envEntries: [newSecretEntry('OPENAI_API_KEY', 'sk-demo')],
    timeoutSeconds: 60,
  })
  expect(ok).toEqual({
    ok: true,
    parsedArgs: ['dlx', '@agentclientprotocol/codex-acp'],
    parsedEnv: { OPENAI_API_KEY: 'sk-demo' },
  })
})

test('buildSaveAcpAgentRequest preserves secrets on edit, clears on clearEnv, and formats summaries', () => {
  const editDraft = initialAcpFormDraft(existingAgy)
  const keepEnvReq = buildSaveAcpAgentRequest({
    draft: editDraft,
    parsedArgs: parseAcpArgsText(editDraft.argsText),
  })
  expect(keepEnvReq).toEqual({
    name: 'Antigravity (agy)',
    preset: 'agy',
    enabled: true,
    command: 'agy',
    args: ['acp'],
    timeoutMs: 45_000,
  })
  expect('env' in keepEnvReq).toBe(false)

  const clearEnvReq = buildSaveAcpAgentRequest({
    draft: { ...editDraft, clearEnv: true },
    parsedArgs: ['acp'],
  })
  expect(clearEnvReq.env).toEqual({})

  const toggleReq = patchAcpAgentEnabled(existingAgy, false)
  expect(toggleReq.enabled).toBe(false)
  expect('env' in toggleReq).toBe(false)

  expect(formatAcpCommand(existingAgy)).toBe('agy acp')
  expect(formatAcpCapabilities(existingAgy)).toBe(
    'Antigravity ACP Server 1.5.18 · 支持续聊 · 支持图片',
  )
})
