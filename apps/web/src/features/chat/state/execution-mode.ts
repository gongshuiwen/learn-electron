import type { ExecutionMode, ServiceMeta } from '@/api'

export const EXECUTION_MODES: readonly ExecutionMode[] = ['read_only', 'auto_edit', 'full_auto']

export const DEFAULT_EXECUTION_MODE: ExecutionMode = 'auto_edit'

export interface ExecutionModeMeta {
  label: string
  description: string
  tone: 'muted' | 'neutral' | 'warning'
  requiresConfirmation?: boolean
}

export const executionModeMeta: Record<ExecutionMode, ExecutionModeMeta> = {
  read_only: {
    label: '只读',
    description: '仅查看与搜索，不可修改',
    tone: 'muted',
  },
  auto_edit: {
    label: '自动编辑',
    description: '删除与命令仍需确认',
    tone: 'neutral',
  },
  full_auto: {
    label: '全自动',
    description: '所有操作均无需确认',
    tone: 'warning',
    requiresConfirmation: true,
  },
}

export function isExecutionMode(value: unknown): value is ExecutionMode {
  return typeof value === 'string' && EXECUTION_MODES.includes(value as ExecutionMode)
}

export function listSupportedExecutionModes(
  capabilities?: ServiceMeta['capabilities'] | null,
): readonly ExecutionMode[] {
  if (!capabilities?.editFiles) return ['read_only']
  if (!capabilities.runCommands) return ['read_only', 'auto_edit']
  return EXECUTION_MODES
}

export function clampExecutionMode(
  mode: ExecutionMode | undefined,
  supported: readonly ExecutionMode[],
): ExecutionMode {
  const requested = mode ?? DEFAULT_EXECUTION_MODE
  return supported.includes(requested) ? requested : (supported.at(-1) ?? 'read_only')
}

export function resolveExecutionMode(
  mode: ExecutionMode | undefined,
  capabilities?: ServiceMeta['capabilities'] | null,
): ExecutionMode {
  return clampExecutionMode(mode, listSupportedExecutionModes(capabilities))
}
