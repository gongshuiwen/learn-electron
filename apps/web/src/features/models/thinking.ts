import type { ThinkingFormat, ThinkingLevel } from '@/api'

const storageKey = 'ashore.thinking-level'

export const thinkingLevelOrder: readonly ThinkingLevel[] = [
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]

export const defaultThinkingLevel: ThinkingLevel = 'medium'

export const defaultReasoningLevels: readonly ThinkingLevel[] = [
  'off',
  'minimal',
  'low',
  'medium',
  'high',
]

export const thinkingLevelMeta: Record<
  ThinkingLevel,
  { label: string; shortLabel: string; hint: string }
> = {
  off: { label: '关闭', shortLabel: '关闭', hint: '直接回复' },
  minimal: { label: '极低', shortLabel: '极低', hint: '极简推理' },
  low: { label: '低', shortLabel: '低', hint: '快速思考' },
  medium: { label: '中', shortLabel: '中', hint: '均衡推荐' },
  high: { label: '高', shortLabel: '高', hint: '深入分析' },
  xhigh: { label: '极高', shortLabel: '极高', hint: '深度推演' },
  max: { label: '最大', shortLabel: '最大', hint: '极限思考' },
}

export const thinkingFormatOptions: readonly { value: ThinkingFormat; label: string }[] = [
  { value: 'openai', label: 'OpenAI (reasoning_effort)' },
  { value: 'deepseek', label: 'DeepSeek (thinking)' },
  { value: 'qwen', label: 'Qwen (enable_thinking)' },
  { value: 'qwen-chat-template', label: 'Qwen / vLLM (chat_template_kwargs)' },
  { value: 'openrouter', label: 'OpenRouter (reasoning.effort)' },
  { value: 'zai', label: 'GLM / Z.AI (thinking)' },
]

function isThinkingLevel(value: unknown): value is ThinkingLevel {
  return typeof value === 'string' && (thinkingLevelOrder as readonly string[]).includes(value)
}

export function clampThinkingLevel(
  supported: readonly ThinkingLevel[] | undefined,
  requested: ThinkingLevel = defaultThinkingLevel,
): ThinkingLevel {
  const available = supported?.length
    ? thinkingLevelOrder.filter((level) => supported.includes(level))
    : []
  if (!available.length || (available.length === 1 && available[0] === 'off')) return 'off'
  if (available.includes(requested)) return requested
  const index = thinkingLevelOrder.indexOf(requested)
  if (index < 0) return available[0]!
  for (let cursor = index + 1; cursor < thinkingLevelOrder.length; cursor++) {
    const candidate = thinkingLevelOrder[cursor]!
    if (available.includes(candidate)) return candidate
  }
  for (let cursor = index - 1; cursor >= 0; cursor--) {
    const candidate = thinkingLevelOrder[cursor]!
    if (available.includes(candidate)) return candidate
  }
  return available[0]!
}

export function savedThinkingLevel(): ThinkingLevel {
  try {
    const saved = window.localStorage.getItem(storageKey)
    return isThinkingLevel(saved) ? saved : defaultThinkingLevel
  } catch {
    return defaultThinkingLevel
  }
}

export function rememberThinkingLevel(level: ThinkingLevel): void {
  try {
    window.localStorage.setItem(storageKey, level)
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
}
