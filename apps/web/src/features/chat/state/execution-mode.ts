import type { ExecutionMode, ServiceMeta } from '@/api'
import type { ArtifactTool } from './artifacts'

export const EXECUTION_MODES: readonly ExecutionMode[] = [
  'read_only',
  'approve',
  'auto_edit',
  'full_auto',
]

export const DEFAULT_EXECUTION_MODE: ExecutionMode = 'approve'

export interface ExecutionModeMeta {
  label: string
  description: string
  badge?: string
  tone: 'muted' | 'neutral' | 'action' | 'warning'
  requiresConfirmation?: boolean
}

export const executionModeMeta: Record<ExecutionMode, ExecutionModeMeta> = {
  read_only: {
    label: '只读',
    description: '仅浏览与搜索项目，禁止修改文件或运行命令',
    tone: 'muted',
  },
  approve: {
    label: '逐次审批',
    description: '文件改动与本机命令均需你审阅后执行',
    badge: '默认',
    tone: 'neutral',
  },
  auto_edit: {
    label: '自动改文件',
    description: '创建与编辑文件自动生效；删除文件与命令仍需审批',
    tone: 'action',
  },
  full_auto: {
    label: '完全自动',
    description: '写入、删除与本机命令均自动执行，不再逐次确认',
    badge: '高风险',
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
  if (!capabilities.runCommands) return ['read_only', 'approve', 'auto_edit']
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

export function canUpgradeApprovalToAutoEdit(
  tool: ArtifactTool | undefined,
  mode: ExecutionMode | undefined,
  supportedModes: readonly ExecutionMode[],
): boolean {
  return Boolean(
    (tool === 'edit_file' || tool === 'create_file') &&
    mode !== 'auto_edit' &&
    mode !== 'full_auto' &&
    supportedModes.includes('auto_edit'),
  )
}
