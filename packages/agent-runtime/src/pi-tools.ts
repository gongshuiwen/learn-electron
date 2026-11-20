import { defineTool } from '@earendil-works/pi-coding-agent'
import { Type, type Static, type TSchema } from 'typebox'
import type { EngineRunInput, ToolApproval, ToolStep } from './index.ts'
import {
  isWorkspacePath,
  listFiles,
  readFileLines,
  RESULT_BYTES,
  searchText,
  WorkspaceError,
} from './workspace.ts'
import { applyWorkspaceEdit, prepareWorkspaceEdit } from './workspace-edit.ts'
import { prepareWorkspaceCommand, runWorkspaceCommand } from './workspace-command.ts'
import {
  applyWorkspaceCreate,
  CREATE_CONFLICT,
  prepareWorkspaceCreate,
} from './workspace-create.ts'
import type { FileWriteOutcome } from './windows-write.ts'

function textResult(text: string) {
  return { content: [{ type: 'text' as const, text }], details: {} }
}

function workspaceMessage(error: unknown): string {
  return error instanceof WorkspaceError ? error.message : '无法访问工作区条目'
}

export function createWorkspaceTools(
  { workspaceRoot, onToolStep, requestApproval }: NonNullable<EngineRunInput['agent']>,
  runSignal: AbortSignal,
) {
  function startStep(tool: ToolStep['tool'], path: string, signal?: AbortSignal) {
    const combined = signal ? AbortSignal.any([runSignal, signal]) : runSignal
    const step = { tool, ...(isWorkspacePath(path) ? { path } : {}) }
    combined.throwIfAborted()
    onToolStep({ ...step, status: 'running' })
    combined.throwIfAborted()
    return { step, signal: combined }
  }

  function failAction(
    step: Pick<ToolStep, 'tool' | 'path'>,
    error: unknown,
    signal: AbortSignal,
    fallback: string,
  ): never {
    if (signal.aborted) {
      onToolStep({ ...step, status: 'interrupted' })
      signal.throwIfAborted()
    }
    const message = error instanceof WorkspaceError ? error.message : fallback
    onToolStep({ ...step, status: 'failed', summary: message })
    throw new WorkspaceError(message)
  }

  function readTool<T extends TSchema>(
    name: Exclude<ToolStep['tool'], ToolApproval['tool']>,
    description: string,
    parameters: T,
    execute: (
      params: Static<T>,
      path: string,
      signal: AbortSignal,
    ) => Promise<{ text: string; summary: string }>,
  ) {
    return defineTool({
      name,
      label: name,
      description,
      parameters,
      executionMode: 'sequential',
      async execute(_id, params, signal) {
        const requestedPath = (params as { path?: string }).path ?? '.'
        const path = name === 'read_file' ? requestedPath : requestedPath.replace(/\/$/, '')
        const { step, signal: combined } = startStep(name, path, signal)
        let result
        try {
          result = await execute(params, path, combined)
        } catch (error) {
          combined.throwIfAborted()
          const message = workspaceMessage(error)
          onToolStep({ ...step, status: 'failed', summary: message })
          throw new WorkspaceError(message)
        }
        combined.throwIfAborted()
        onToolStep({ ...step, status: 'completed', summary: result.summary })
        combined.throwIfAborted()
        return textResult(result.text)
      },
    })
  }
  const directory = Type.Optional(Type.String({ maxLength: 1024 }))
  const tools = [
    readTool(
      'list_files',
      'List direct children of a workspace directory. Use "." for the workspace root.',
      Type.Object({ path: directory }),
      (_params, path, signal) => listFiles(workspaceRoot, path, signal),
    ),
    readTool(
      'search_text',
      'Find case-sensitive literal text in workspace UTF-8 files. Returns relative paths and line numbers. Use "." for the workspace root.',
      Type.Object({
        path: directory,
        query: Type.String({ minLength: 1, maxLength: 256, pattern: '^[^\\r\\n]+$' }),
      }),
      ({ query }, path, signal) => searchText(workspaceRoot, path, query, signal),
    ),
    readTool(
      'read_file',
      'Read lines of a UTF-8 workspace file. Use a forward-slash relative path, 1-based startLine (default 1), and up to 200 lines (default 120).',
      Type.Object({
        path: Type.String({ minLength: 1, maxLength: 1024 }),
        startLine: Type.Optional(Type.Integer({ minimum: 1, maximum: 262144 })),
        lineCount: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
      }),
      ({ startLine = 1, lineCount = 120 }, path, signal) =>
        readFileLines(workspaceRoot, path, startLine, lineCount, signal),
    ),
  ]
  if (process.platform === 'win32' && requestApproval) {
    const approve = requestApproval
    const filePath = Type.String({ minLength: 1, maxLength: 1024 })

    async function writeApprovedFile(
      tool: Exclude<ToolApproval['tool'], 'run_command'>,
      path: string,
      signal: AbortSignal | undefined,
      prepare: (
        signal: AbortSignal,
      ) => Promise<{ diff: string; apply: () => Promise<FileWriteOutcome> }>,
    ) {
      const creating = tool === 'create_file'
      const { step, signal: combined } = startStep(tool, path, signal)
      let candidate
      let outcome: FileWriteOutcome | undefined
      try {
        candidate = await prepare(combined)
        if (await approve({ tool, path, preview: { diff: candidate.diff } }, combined))
          outcome = await candidate.apply()
      } catch (error) {
        failAction(step, error, combined, '无法访问工作区条目')
      }

      if (!outcome) {
        combined.throwIfAborted()
        return textResult(creating ? '用户拒绝了创建文件。' : '用户拒绝了此补丁。')
      }
      // The filesystem operation may finish after cancellation.
      if (outcome !== 'applied') {
        const message = {
          conflict: creating ? CREATE_CONFLICT : '文件已变化，请重新生成补丁',
          failed: creating
            ? '无法创建文件，请检查目录权限和占用情况'
            : '无法访问或替换文件，请检查文件权限和占用情况',
          uncertain: '写入结果待核对',
        }[outcome]
        onToolStep({
          ...step,
          status: outcome === 'uncertain' ? 'interrupted' : 'failed',
          summary: message,
        })
        throw new WorkspaceError(message)
      }
      const result = creating ? '已创建' : '已写入'
      onToolStep({
        ...step,
        status: 'completed',
        summary: result + '文件',
        appliedDiff: candidate.diff,
      })
      combined.throwIfAborted()
      return textResult(result + ' ' + path)
    }

    tools.push(
      defineTool({
        name: 'edit_file',
        label: 'edit_file',
        description:
          'Propose one exact replacement in an existing UTF-8 file. Use a relative path and an oldText that occurs exactly once. The tool waits for the user to approve before writing.',
        parameters: Type.Object({
          path: filePath,
          oldText: Type.String({ minLength: 1, maxLength: RESULT_BYTES }),
          newText: Type.String({ maxLength: RESULT_BYTES }),
        }),
        executionMode: 'sequential',
        execute(_id, { path, oldText, newText }, signal) {
          return writeApprovedFile('edit_file', path, signal, async (combined) => {
            const candidate = await prepareWorkspaceEdit(
              workspaceRoot,
              path,
              oldText,
              newText,
              combined,
            )
            return { diff: candidate.diff, apply: () => applyWorkspaceEdit(candidate, combined) }
          })
        },
      }),
      defineTool({
        name: 'create_file',
        label: 'create_file',
        description:
          'Propose one new UTF-8 file with its full content. Use a forward-slash path in an existing workspace directory. An existing target is a conflict. Each creation requires user approval.',
        parameters: Type.Object({
          path: filePath,
          content: Type.String({ maxLength: RESULT_BYTES }),
        }),
        executionMode: 'sequential',
        execute(_id, { path, content }, signal) {
          return writeApprovedFile('create_file', path, signal, async (combined) => {
            const candidate = await prepareWorkspaceCreate(workspaceRoot, path, content, combined)
            return { diff: candidate.diff, apply: () => applyWorkspaceCreate(candidate, combined) }
          })
        },
      }),
      defineTool({
        name: 'run_command',
        label: 'run_command',
        description:
          'Propose one short, noninteractive Windows command. Pass a local .exe name or absolute path, an array of literal arguments, and an optional workspace-relative cwd (default "."). Each call requires user approval before execution.',
        parameters: Type.Object({
          program: Type.String({ minLength: 1, maxLength: 4096 }),
          args: Type.Array(Type.String({ maxLength: 4096 }), { maxItems: 64 }),
          cwd: directory,
        }),
        executionMode: 'sequential',
        async execute(_id, { program, args, cwd = '.' }, signal) {
          const { step, signal: combined } = startStep('run_command', cwd, signal)
          let result
          try {
            const candidate = await prepareWorkspaceCommand(
              workspaceRoot,
              cwd,
              program,
              args,
              combined,
            )
            if (
              await requestApproval(
                { tool: 'run_command', path: cwd, preview: candidate.preview },
                combined,
              )
            )
              result = await runWorkspaceCommand(candidate, combined)
          } catch (error) {
            failAction(step, error, combined, '无法启动命令')
          }
          if (!result) {
            combined.throwIfAborted()
            return textResult('用户拒绝了此命令。')
          }
          const { status, summary, stdout, stderr, truncated } = result
          onToolStep({ ...step, status, summary: summary + (truncated ? '（输出已截断）' : '') })
          combined.throwIfAborted()
          return textResult(
            [
              summary,
              ...(stdout ? ['stdout', stdout] : []),
              ...(stderr ? ['stderr', stderr] : []),
              ...(truncated ? ['[输出已截断]'] : []),
            ].join('\n'),
          )
        },
      }),
    )
  }
  return tools
}
