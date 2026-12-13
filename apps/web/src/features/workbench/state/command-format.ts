import { pathBaseName } from '@/lib'
import type { SessionArtifact, ToolStep } from './artifacts'

function formatSeconds(totalSeconds: number, minuteUnit: string, secondUnit: string): string {
  if (totalSeconds < 60) return `${totalSeconds}${secondUnit}`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return seconds > 0 ? `${minutes}${minuteUnit} ${seconds}${secondUnit}` : `${minutes}${minuteUnit}`
}

export function formatDuration(durationMs: number | undefined): string | undefined {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) return undefined
  if (durationMs < 1000) return '<1s'
  return formatSeconds(Math.round(durationMs / 1000), 'm', 's')
}

export function formatThinkingDuration(durationMs: number | undefined): string | undefined {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) return undefined
  return formatSeconds(Math.max(1, Math.round(durationMs / 1000)), ' 分', ' 秒')
}

function formatCommandArgs(args: readonly string[]): string {
  return args
    .map((arg) => (!arg ? '""' : /[\s"']/u.test(arg) ? JSON.stringify(arg) : arg))
    .join(' ')
}

export function formatCommandSummary(
  command: { program: string; args: readonly string[] } | undefined,
): string | undefined {
  if (!command) return undefined
  const program = pathBaseName(command.program)
  const args = formatCommandArgs(command.args)
  return args ? `${program} ${args}` : program
}

export function formatCommandChipLabel(
  step: ToolStep,
  artifact?: SessionArtifact,
): { label: string; title: string } {
  const command =
    artifact?.kind === 'command'
      ? artifact.command
      : step.approval && 'program' in step.approval
        ? step.approval
        : step.command
  if (command) {
    const args = formatCommandArgs(command.args)
    const program = pathBaseName(command.program)
    return {
      label: args ? `${program} ${args}` : program,
      title: args ? `${command.program} ${args}` : command.program,
    }
  }
  const fallback = artifact?.title ?? '执行命令'
  return { label: fallback, title: fallback }
}
