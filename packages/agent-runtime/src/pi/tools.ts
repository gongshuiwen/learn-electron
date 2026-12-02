import { defineTool } from '@earendil-works/pi-coding-agent'
import { Type, type Static, type TSchema } from 'typebox'
import type {
  EngineRunInput,
  ReadOnlyToolName,
  ToolApproval,
  ToolName,
} from '../contracts/index.ts'
import {
  applyWorkspaceCreate,
  applyWorkspaceDelete,
  applyWorkspaceEdit,
  CREATE_CONFLICT,
  DELETE_CONFLICT,
  isWorkspacePath,
  listFiles,
  prepareWorkspaceCommand,
  prepareWorkspaceCreate,
  prepareWorkspaceDelete,
  prepareWorkspaceEdit,
  readFileLines,
  RESULT_BYTES,
  runWorkspaceCommand,
  searchText,
  WorkspaceError,
  type FileWriteOutcome,
} from '../workspace/index.ts'

const fileMessages = {
  edit_file: {
    done: '已写入',
    rejected: '用户拒绝了此补丁。',
    conflict: '文件已变化，请重新生成补丁',
    failed: '无法访问或替换文件，请检查文件权限和占用情况',
    uncertain: '写入结果待核对',
  },
  create_file: {
    done: '已创建',
    rejected: '用户拒绝了创建文件。',
    conflict: CREATE_CONFLICT,
    failed: '无法创建文件，请检查目录权限和占用情况',
    uncertain: '写入结果待核对',
  },
  delete_file: {
    done: '已删除',
    rejected: '用户拒绝了删除文件。',
    conflict: DELETE_CONFLICT,
    failed: '无法删除文件，请检查文件权限和占用情况',
    uncertain: '删除结果待核对',
  },
}

function textResult(text: string) {
  return { content: [{ type: 'text' as const, text }], details: {} }
}

function workspaceMessage(error: unknown): string {
  return error instanceof WorkspaceError ? error.message : '无法访问工作区条目'
}

export function createWorkspaceTools(
  { workspaceRoot, onToolEvent, requestApproval }: NonNullable<EngineRunInput['agent']>,
  runSignal: AbortSignal,
) {
  function startTool(tool: ToolName, path: string, signal?: AbortSignal) {
    const combined = signal ? AbortSignal.any([runSignal, signal]) : runSignal
    const base = { tool, ...(isWorkspacePath(path) ? { path } : {}) }
    combined.throwIfAborted()
    onToolEvent({ type: 'started', ...base })
    combined.throwIfAborted()
    return { base, signal: combined }
  }

  function failAction(
    base: { tool: ToolName; path?: string },
    error: unknown,
    signal: AbortSignal,
    fallback: string,
  ): never {
    if (signal.aborted) {
      onToolEvent({ type: 'finished', ...base, status: 'interrupted' })
      signal.throwIfAborted()
    }
    const message = error instanceof WorkspaceError ? error.message : fallback
    onToolEvent({ type: 'finished', ...base, status: 'failed', summary: message })
    throw new WorkspaceError(message)
  }

  function readTool<T extends TSchema>(
    name: ReadOnlyToolName,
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
        const { base, signal: combined } = startTool(name, path, signal)
        let result
        try {
          result = await execute(params, path, combined)
        } catch (error) {
          combined.throwIfAborted()
          const message = workspaceMessage(error)
          onToolEvent({ type: 'finished', ...base, status: 'failed', summary: message })
          throw new WorkspaceError(message)
        }
        combined.throwIfAborted()
        onToolEvent({ type: 'finished', ...base, status: 'completed', summary: result.summary })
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
      const messages = fileMessages[tool]
      const { base, signal: combined } = startTool(tool, path, signal)
      let candidate
      let outcome: FileWriteOutcome | undefined
      try {
        candidate = await prepare(combined)
        if (await approve({ tool, path, preview: { diff: candidate.diff } }, combined))
          outcome = await candidate.apply()
      } catch (error) {
        failAction(base, error, combined, '无法访问工作区条目')
      }

      if (!outcome) {
        combined.throwIfAborted()
        return textResult(messages.rejected)
      }
      // The filesystem operation may finish after cancellation.
      if (outcome !== 'applied') {
        const message = messages[outcome]
        onToolEvent({
          type: 'finished',
          ...base,
          status: outcome === 'uncertain' ? 'interrupted' : 'failed',
          summary: message,
        })
        throw new WorkspaceError(message)
      }
      onToolEvent({
        type: 'finished',
        ...base,
        status: 'completed',
        summary: messages.done + '文件',
        appliedDiff: candidate.diff,
      })
      combined.throwIfAborted()
      return textResult(messages.done + ' ' + path)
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
        name: 'delete_file',
        label: 'delete_file',
        description:
          'Propose permanently deleting one existing UTF-8 file. Use a forward-slash workspace relative path. The tool shows the complete deletion patch and waits for user approval.',
        parameters: Type.Object({ path: filePath }),
        executionMode: 'sequential',
        execute(_id, { path }, signal) {
          return writeApprovedFile('delete_file', path, signal, async (combined) => {
            const candidate = await prepareWorkspaceDelete(workspaceRoot, path, combined)
            return { diff: candidate.diff, apply: () => applyWorkspaceDelete(candidate, combined) }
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
          const { base, signal: combined } = startTool('run_command', cwd, signal)
          let candidate
          let result
          try {
            candidate = await prepareWorkspaceCommand(workspaceRoot, cwd, program, args, combined)
            if (
              await requestApproval(
                { tool: 'run_command', path: cwd, preview: candidate.preview },
                combined,
              )
            )
              result = await runWorkspaceCommand(candidate, combined)
          } catch (error) {
            failAction(base, error, combined, '无法启动命令')
          }
          if (!result || !candidate) {
            combined.throwIfAborted()
            return textResult('用户拒绝了此命令。')
          }
          const { status, summary, stdout, stderr, truncated } = result
          const outputParts = [
            ...(stdout ? [stdout.trimEnd()] : []),
            ...(stderr ? [stdout ? `[stderr]\n${stderr.trimEnd()}` : stderr.trimEnd()] : []),
            ...(truncated ? ['[输出已截断]'] : []),
          ].filter(Boolean)
          const output = outputParts.length ? outputParts.join('\n\n') : undefined
          onToolEvent({
            type: 'finished',
            ...base,
            status,
            summary: summary + (truncated ? '（输出已截断）' : ''),
            command: candidate.preview,
            ...(output ? { output } : {}),
          })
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
