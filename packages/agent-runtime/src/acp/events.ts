import { isAbsolute, relative } from 'node:path'
import {
  isObject,
  MAX_ACP_TOOL_INPUT_PREVIEW_BYTES,
  type AcpConfigOption,
  type AcpConfigOptionChoice,
  type AcpPermissionOption,
  type AcpToolStepMeta,
  type EngineRunInput,
} from '../contracts/index.ts'
import {
  boundPatchText,
  createUnifiedPatch,
  DEFAULT_MAX_PATCH_BYTES,
  sliceUtf8Bytes,
} from '../diff/index.ts'

export interface AcpPermissionRequest {
  sessionId: string
  toolCallId: string
  meta: AcpToolStepMeta
  options: AcpPermissionOption[]
  diff?: string
  diffTruncated?: boolean
}

const CONFIG_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/
const FORBIDDEN_KEYS = /^(?:__proto__|constructor|prototype)$/i
const MAX_CONFIG_OPTIONS = 16
const MAX_CONFIG_CHOICES = 100
const MAX_PERMISSION_OPTIONS = 8

function nonEmptyString(value: unknown, maxLength?: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return maxLength !== undefined && trimmed.length > maxLength
    ? trimmed.slice(0, maxLength)
    : trimmed
}

function isValidConfigId(value: string): boolean {
  return CONFIG_ID_PATTERN.test(value) && !FORBIDDEN_KEYS.test(value)
}

function parseConfigChoices(raw: unknown, valueKey = 'value'): AcpConfigOptionChoice[] {
  if (!Array.isArray(raw)) return []
  const choices: AcpConfigOptionChoice[] = []
  const seen = new Set<string>()
  const pushChoice = (item: unknown) => {
    if (!isObject(item) || choices.length >= MAX_CONFIG_CHOICES) return
    const value = nonEmptyString(item[valueKey], 256)
    if (!value || seen.has(value)) return
    seen.add(value)
    const name = nonEmptyString(item.name, 120) ?? value.slice(0, 120)
    const description = nonEmptyString(item.description, 400)
    choices.push({ value, name, ...(description ? { description } : {}) })
  }
  for (const entry of raw) {
    if (!isObject(entry)) continue
    if (valueKey === 'value' && Array.isArray(entry.options)) {
      for (const nested of entry.options) pushChoice(nested)
    } else {
      pushChoice(entry)
    }
  }
  return choices
}

function parseLegacyConfigOption(
  rawGroup: unknown,
  spec: { id: string; name: string; listKey: string; valueKey: string; currentKey: string },
): AcpConfigOption | undefined {
  if (!isObject(rawGroup)) return undefined
  const options = parseConfigChoices(rawGroup[spec.listKey], spec.valueKey)
  if (!options.length) return undefined
  const current = nonEmptyString(rawGroup[spec.currentKey], 256)
  return {
    id: spec.id,
    name: spec.name,
    category: spec.id,
    currentValue:
      current && options.some((choice) => choice.value === current) ? current : options[0]!.value,
    options,
  }
}

export function parseSessionConfigOptions(raw: unknown): AcpConfigOption[] | undefined {
  if (!isObject(raw)) return undefined
  const result: AcpConfigOption[] = []
  const seenIds = new Set<string>()

  if (Array.isArray(raw.configOptions)) {
    for (const entry of raw.configOptions) {
      if (!isObject(entry) || result.length >= MAX_CONFIG_OPTIONS) continue
      if (entry.type !== undefined && entry.type !== 'select') continue
      const id = nonEmptyString(entry.id, 128)
      if (!id || !isValidConfigId(id) || seenIds.has(id)) continue
      const options = parseConfigChoices(entry.options)
      if (!options.length) continue
      const rawCurrent = nonEmptyString(entry.currentValue, 256)
      const currentValue =
        rawCurrent && options.some((choice) => choice.value === rawCurrent)
          ? rawCurrent
          : options[0]!.value
      const name = nonEmptyString(entry.name, 120) ?? id
      const category = nonEmptyString(entry.category, 64)
      const description = nonEmptyString(entry.description, 400)
      seenIds.add(id)
      result.push({
        id,
        name,
        ...(category ? { category } : {}),
        ...(description ? { description } : {}),
        currentValue,
        options,
      })
    }
  }

  if (!result.length) {
    const legacyModel = parseLegacyConfigOption(raw.models, {
      id: 'model',
      name: 'Model',
      listKey: 'availableModels',
      valueKey: 'modelId',
      currentKey: 'currentModelId',
    })
    const legacyMode = parseLegacyConfigOption(raw.modes, {
      id: 'mode',
      name: 'Mode',
      listKey: 'availableModes',
      valueKey: 'id',
      currentKey: 'currentModeId',
    })
    if (legacyModel) result.push(legacyModel)
    if (legacyMode) result.push(legacyMode)
  }

  return result.length ? result : undefined
}

export function cloneConfigOptions(
  options: readonly AcpConfigOption[] | undefined,
): AcpConfigOption[] | undefined {
  if (!options?.length) return undefined
  return options.map((option) => ({
    ...option,
    options: option.options.map((choice) => ({ ...choice })),
  }))
}

export function applyConfigOptionValue(
  options: readonly AcpConfigOption[] | undefined,
  configId: string,
  value: string,
): AcpConfigOption[] | undefined {
  if (!options?.length) return undefined
  let changed = false
  const next = options.map((option) => {
    if (option.id !== configId) return option
    if (!option.options.some((choice) => choice.value === value)) return option
    changed = true
    return { ...option, currentValue: value }
  })
  return changed ? next : [...options]
}

export function overlayConfigOptions(
  options: readonly AcpConfigOption[] | undefined,
  overrides: Record<string, string> | undefined,
): AcpConfigOption[] | undefined {
  const cloned = cloneConfigOptions(options)
  if (!cloned || !overrides) return cloned
  return cloned.map((option) => {
    const override = overrides[option.id]
    if (!override || !option.options.some((choice) => choice.value === override)) return option
    return { ...option, currentValue: override }
  })
}

export function applyCurrentModeUpdate(
  options: readonly AcpConfigOption[] | undefined,
  modeId: string,
): AcpConfigOption[] | undefined {
  if (!options?.length) return undefined
  const target = options.find((option) => option.category === 'mode' || option.id === 'mode')
  return target ? applyConfigOptionValue(options, target.id, modeId) : undefined
}

function normalizeDiffPath(filePath: string, workspaceRoot?: string): string {
  const trimmed = filePath.trim()
  if (workspaceRoot && isAbsolute(trimmed)) {
    const rel = relative(workspaceRoot, trimmed)
    if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
      return rel.replaceAll('\\', '/')
    }
  }
  return trimmed.replaceAll('\\', '/')
}

interface RawDiffBlock {
  path: string
  oldText: string | null | undefined
  newText: string
}

function collectDiffBlocks(content: unknown, out: RawDiffBlock[]): void {
  if (Array.isArray(content)) {
    for (const item of content) collectDiffBlocks(item, out)
    return
  }
  if (!isObject(content)) return
  if (content.type === 'content' && content.content !== undefined) {
    collectDiffBlocks(content.content, out)
    return
  }
  if (
    content.type === 'diff' &&
    typeof content.path === 'string' &&
    content.path.trim() &&
    typeof content.newText === 'string'
  ) {
    out.push({
      path: content.path.trim(),
      oldText: typeof content.oldText === 'string' ? content.oldText : null,
      newText: content.newText,
    })
  }
}

export function extractDiffFromContent(
  content: unknown,
  workspaceRoot?: string,
): { diff: string; truncated: boolean } | undefined {
  const blocks: RawDiffBlock[] = []
  collectDiffBlocks(content, blocks)
  if (!blocks.length) return undefined

  const patches: string[] = []
  for (const block of blocks) {
    const displayPath = normalizeDiffPath(block.path, workspaceRoot)
    const mode = block.oldText == null ? 'create' : 'edit'
    const patch = createUnifiedPatch(displayPath, block.oldText ?? '', block.newText, {
      mode,
      gitPrefixes: true,
    })
    if (patch) patches.push(patch.trimEnd())
  }
  const full = patches.join('\n').trimEnd()
  if (!full) return undefined
  return boundPatchText(full, DEFAULT_MAX_PATCH_BYTES)
}

function stringifyValue(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return ''
  }
}

function formatInputPreview(rawInput: unknown): { preview?: string; truncated?: boolean } {
  if (rawInput === undefined || rawInput === null) return {}
  const serialized = stringifyValue(rawInput)
  if (!serialized || serialized === '{}') return {}
  if (Buffer.byteLength(serialized, 'utf8') <= MAX_ACP_TOOL_INPUT_PREVIEW_BYTES) {
    return { preview: serialized }
  }
  const suffix = '…'
  const limit = MAX_ACP_TOOL_INPUT_PREVIEW_BYTES - Buffer.byteLength(suffix, 'utf8')
  return { preview: sliceUtf8Bytes(serialized, limit) + suffix, truncated: true }
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map(extractTextFromContent).filter(Boolean).join('')
  if (!isObject(content)) return ''
  if (content.type === 'text' && typeof content.text === 'string') return content.text
  if (content.type === 'content' && content.content !== undefined) {
    return extractTextFromContent(content.content)
  }
  if (
    content.type === 'resource' &&
    isObject(content.resource) &&
    typeof content.resource.text === 'string'
  ) {
    return content.resource.text
  }
  return ''
}

function extractLocations(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const locations: string[] = []
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      locations.push(item.trim())
    } else if (isObject(item) && typeof item.path === 'string' && item.path.trim()) {
      const line =
        typeof item.line === 'number' && Number.isFinite(item.line) ? `:${item.line}` : ''
      locations.push(`${item.path.trim()}${line}`)
    }
  }
  return locations.length ? [...new Set(locations)].slice(0, 12) : undefined
}

function extractToolOutput(raw: Record<string, unknown>): string | undefined {
  const parts: string[] = []
  const contentText = extractTextFromContent(raw.content).trim()
  if (contentText) parts.push(contentText)
  if (raw.rawOutput !== undefined && raw.rawOutput !== null) {
    const formatted = stringifyValue(raw.rawOutput)
    if (formatted && formatted !== contentText) parts.push(formatted)
  }
  return parts.length ? parts.join('\n\n') : undefined
}

function mergeToolMeta(
  previous: AcpToolStepMeta | undefined,
  profile: { id: string; name: string },
  raw: Record<string, unknown>,
): AcpToolStepMeta {
  const rawTitle = nonEmptyString(raw.title)
  const kind = nonEmptyString(raw.kind) ?? previous?.kind
  const toolName = nonEmptyString(raw.toolName) ?? kind ?? rawTitle ?? previous?.toolName ?? 'tool'
  const locations = extractLocations(raw.locations) ?? previous?.locations
  const input = formatInputPreview(raw.rawInput)
  const inputPreview = input.preview ?? previous?.inputPreview
  const inputTruncated = input.preview !== undefined ? input.truncated : previous?.inputTruncated
  return {
    profileId: profile.id,
    profileName: profile.name,
    toolName,
    title: rawTitle ?? previous?.title ?? toolName,
    ...(kind ? { kind } : {}),
    ...(locations?.length ? { locations } : {}),
    ...(inputPreview !== undefined ? { inputPreview } : {}),
    ...(inputTruncated ? { inputTruncated: true } : {}),
  }
}

export function parsePermissionRequest(
  params: unknown,
  profile: { id: string; name: string },
  workspaceRoot?: string,
): AcpPermissionRequest | undefined {
  if (!isObject(params)) return undefined
  const sessionId = nonEmptyString(params.sessionId)
  if (!sessionId) return undefined
  const toolCall = isObject(params.toolCall) ? params.toolCall : {}
  const toolCallId = nonEmptyString(toolCall.toolCallId) ?? `acp-perm-${Date.now()}`
  const options: AcpPermissionOption[] = []
  const seenOptionIds = new Set<string>()
  for (const item of Array.isArray(params.options) ? params.options : []) {
    if (!isObject(item) || options.length >= MAX_PERMISSION_OPTIONS) continue
    const optionId = nonEmptyString(item.optionId, 128)
    if (!optionId || seenOptionIds.has(optionId)) continue
    seenOptionIds.add(optionId)
    const kind = nonEmptyString(item.kind, 64)
    options.push({
      optionId,
      name: nonEmptyString(item.name, 120) ?? optionId.slice(0, 120),
      ...(kind ? { kind } : {}),
    })
  }
  const diff = extractDiffFromContent(toolCall.content, workspaceRoot)
  return {
    sessionId,
    toolCallId,
    meta: mergeToolMeta(undefined, profile, toolCall),
    options,
    ...(diff ? { diff: diff.diff, ...(diff.truncated ? { diffTruncated: true } : {}) } : {}),
  }
}

export function pickPermissionOptionId(
  options: readonly AcpPermissionOption[],
  decision: 'approve' | 'reject',
): string | undefined {
  const preferredKinds =
    decision === 'approve' ? ['allow_once', 'allow_always'] : ['reject_once', 'reject_always']
  for (const kind of preferredKinds) {
    const match = options.find((option) => option.kind === kind)
    if (match) return match.optionId
  }
  return options.find((option) =>
    decision === 'approve'
      ? !option.kind?.startsWith('reject')
      : Boolean(option.kind?.startsWith('reject')),
  )?.optionId
}

interface TrackedToolCall {
  meta: AcpToolStepMeta
  started: boolean
  settled: boolean
  rejected: boolean
  output?: string
  diff?: string
  diffTruncated?: boolean
}

export class AcpRunEventMapper {
  private readonly profile: { id: string; name: string }
  private readonly input: EngineRunInput
  private readonly callbacks:
    | {
        onConfigOptions?: (options: AcpConfigOption[]) => void
        onModeUpdate?: (modeId: string) => void
      }
    | undefined
  private readonly tools = new Map<string, TrackedToolCall>()
  private text = ''
  private thinking = ''
  private thinkingSegment = 0
  private activeThinkingEntry: { entryId: string; startedAt: string } | undefined
  private planCounter = 0

  constructor(
    profile: { id: string; name: string },
    input: EngineRunInput,
    callbacks?: {
      onConfigOptions?: (options: AcpConfigOption[]) => void
      onModeUpdate?: (modeId: string) => void
    },
  ) {
    this.profile = profile
    this.input = input
    this.callbacks = callbacks
  }

  result(): { text: string; thinking?: string } {
    return { text: this.text, ...(this.thinking ? { thinking: this.thinking } : {}) }
  }

  ensureToolStarted(
    toolCallId: string,
    incoming: AcpToolStepMeta,
    initialDiff?: { diff: string; truncated?: boolean },
  ): AcpToolStepMeta {
    const existing = this.tools.get(toolCallId)
    const meta: AcpToolStepMeta = existing
      ? {
          ...existing.meta,
          ...incoming,
          ...(incoming.locations?.length
            ? { locations: incoming.locations }
            : existing.meta.locations?.length
              ? { locations: existing.meta.locations }
              : {}),
          ...(incoming.inputPreview !== undefined
            ? {
                inputPreview: incoming.inputPreview,
                ...(incoming.inputTruncated ? { inputTruncated: true } : {}),
              }
            : existing.meta.inputPreview !== undefined
              ? {
                  inputPreview: existing.meta.inputPreview,
                  ...(existing.meta.inputTruncated ? { inputTruncated: true } : {}),
                }
              : {}),
        }
      : incoming
    const record: TrackedToolCall = existing ?? {
      meta,
      started: false,
      settled: false,
      rejected: false,
    }
    record.meta = meta
    if (initialDiff) {
      record.diff = initialDiff.diff
      record.diffTruncated = Boolean(initialDiff.truncated)
    }
    this.tools.set(toolCallId, record)
    if (!record.started) {
      record.started = true
      this.activeThinkingEntry = undefined
      this.input.agent?.onToolEvent({
        type: 'started',
        callId: toolCallId,
        tool: 'acp_tool',
        ...(meta.locations?.[0] ? { path: meta.locations[0] } : {}),
        acp: meta,
      })
    }
    return meta
  }

  markToolRejected(toolCallId: string): void {
    const record = this.tools.get(toolCallId)
    if (!record) return
    record.rejected = true
    record.settled = true
  }

  handleUpdate(update: unknown): void {
    if (!isObject(update) || typeof update.sessionUpdate !== 'string') return
    this.input.onActivity?.()

    const kind = update.sessionUpdate
    if (kind === 'agent_message_chunk') {
      const chunk = extractTextFromContent(update.content)
      if (!chunk) return
      this.activeThinkingEntry = undefined
      this.text += chunk
      this.input.onDelta(chunk)
      return
    }

    if (kind === 'agent_thought_chunk') {
      const chunk = extractTextFromContent(update.content)
      if (!chunk) return
      if (!this.activeThinkingEntry) {
        this.thinkingSegment++
        this.activeThinkingEntry = {
          entryId: `acp-t-${this.thinkingSegment}`,
          startedAt: new Date().toISOString(),
        }
        if (this.thinking) this.thinking += '\n\n'
      }
      this.thinking += chunk
      this.input.onThinkingDelta?.(chunk, this.activeThinkingEntry)
      return
    }

    if (kind === 'plan' && Array.isArray(update.entries)) {
      const lines = update.entries
        .filter(isObject)
        .map((entry) => {
          const content = nonEmptyString(entry.content)
          if (!content) return ''
          const marker =
            entry.status === 'completed' ? '[x]' : entry.status === 'in_progress' ? '[~]' : '[ ]'
          return `${marker} ${content}`
        })
        .filter(Boolean)
      if (lines.length) {
        this.planCounter++
        this.input.onProcessNote?.({ id: `acp-plan-${this.planCounter}`, text: lines.join('\n') })
      }
      return
    }

    if (kind === 'config_option_update') {
      const options = parseSessionConfigOptions(update)
      if (options) this.callbacks?.onConfigOptions?.(options)
      return
    }

    if (kind === 'current_mode_update') {
      const modeId = nonEmptyString(update.currentModeId, 256)
      if (modeId) this.callbacks?.onModeUpdate?.(modeId)
      return
    }

    if (kind === 'tool_call' || kind === 'tool_call_update') {
      const toolCallId = nonEmptyString(update.toolCallId)
      if (!toolCallId) return
      const existing = this.tools.get(toolCallId)
      const meta = mergeToolMeta(existing?.meta, this.profile, update)
      if (existing?.rejected) {
        existing.meta = meta
        return
      }
      this.ensureToolStarted(toolCallId, meta)
      const record = this.tools.get(toolCallId)!
      record.meta = meta
      const output = extractToolOutput(update)
      if (output !== undefined) record.output = output
      const extractedDiff = extractDiffFromContent(update.content, this.input.agent?.workspaceRoot)
      if (extractedDiff) {
        record.diff = extractedDiff.diff
        record.diffTruncated = extractedDiff.truncated
      }

      if ((update.status === 'completed' || update.status === 'failed') && !record.settled) {
        this.emitToolFinished(
          toolCallId,
          record,
          update.status,
          update.status === 'failed' ? '执行失败' : '执行完成',
        )
      }
    }
  }

  private emitToolFinished(
    toolCallId: string,
    record: TrackedToolCall,
    status: 'completed' | 'failed' | 'interrupted',
    summary: string,
  ): void {
    record.settled = true
    this.input.agent?.onToolEvent({
      type: 'finished',
      callId: toolCallId,
      tool: 'acp_tool',
      ...(record.meta.locations?.[0] ? { path: record.meta.locations[0] } : {}),
      acp: record.meta,
      status,
      ...(record.output ? { output: record.output } : {}),
      ...(record.diff ? { appliedDiff: record.diff } : {}),
      ...(record.diffTruncated ? { diffTruncated: true } : {}),
      summary,
    })
  }

  settlePendingTools(status: 'completed' | 'interrupted'): void {
    for (const [toolCallId, record] of this.tools) {
      if (!record.started || record.settled || record.rejected) continue
      this.emitToolFinished(
        toolCallId,
        record,
        status,
        status === 'completed' ? '执行完成' : '已中断',
      )
    }
  }
}
