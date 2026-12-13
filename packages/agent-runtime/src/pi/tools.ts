import { defineTool } from '@earendil-works/pi-coding-agent'
import { Type, type Static, type TSchema } from 'typebox'
import {
  DEFAULT_EXECUTION_MODE,
  normalizeApprovalOutcome,
  type EngineRunInput,
  type ReadOnlyToolInput,
  type ReadOnlyToolName,
  type ToolApprovalOutcome,
  type ToolName,
} from '../contracts/index.ts'
import {
  applyWorkspaceCreate,
  applyWorkspaceDelete,
  applyWorkspaceEdit,
  CREATE_CONFLICT,
  DELETE_CONFLICT,
  EDIT_SEGMENT_BYTES,
  FILE_BYTES,
  findFiles,
  isWorkspacePath,
  listFiles,
  MAX_EDITS_PER_CALL,
  prepareWorkspaceCommand,
  prepareWorkspaceCreate,
  prepareWorkspaceDelete,
  prepareWorkspaceEdits,
  readFileLines,
  runWorkspaceCommand,
  searchText,
  WorkspaceError,
  type FileWriteOutcome,
  type WorkspaceEditItem,
} from '../workspace/index.ts'
import type { ConcurrencyLimiter } from './concurrency.ts'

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
  {
    workspaceRoot,
    executionMode = DEFAULT_EXECUTION_MODE,
    onToolEvent,
    requestApproval,
  }: NonNullable<EngineRunInput['agent']> & { workspaceRoot: string },
  runSignal: AbortSignal,
  limiter?: ConcurrencyLimiter,
  onActiveCommandAbort?: (abort: (() => void) | undefined) => void,
) {
  function startTool(
    callId: string,
    tool: ToolName,
    path: string,
    signal?: AbortSignal,
    input?: ReadOnlyToolInput,
  ) {
    const combined = signal ? AbortSignal.any([runSignal, signal]) : runSignal
    const base = {
      callId,
      tool,
      ...(isWorkspacePath(path) ? { path } : {}),
      ...(input && Object.keys(input).length ? { input } : {}),
    }
    combined.throwIfAborted()
    onToolEvent({ type: 'started', ...base })
    combined.throwIfAborted()
    return { base, signal: combined }
  }

  function failAction(
    base: { callId: string; tool: ToolName; path?: string },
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
    describeInput?: (params: Static<T>) => ReadOnlyToolInput | undefined,
  ) {
    return defineTool({
      name,
      label: name,
      description,
      parameters,
      executionMode: 'parallel',
      async execute(callId, params, signal) {
        const requestedPath = (params as { path?: string }).path ?? '.'
        const path = name === 'read_file' ? requestedPath : requestedPath.replace(/\/$/, '')
        const input = describeInput?.(params)
        const { base, signal: combined } = startTool(callId, name, path, signal, input)
        let result
        try {
          result = await (limiter
            ? limiter.run(combined, () => execute(params, path, combined))
            : execute(params, path, combined))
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
      'find_files',
      'Recursively list or find files in the workspace. Automatically skips build/cache directories and .gitignore entries unless explicitly targeted. Supports glob patterns (e.g. "*.ts", "src/**/*.test.ts", "*.{ts,tsx}").',
      Type.Object({
        path: directory,
        pattern: Type.Optional(Type.String({ minLength: 1, maxLength: 256 })),
        maxDepth: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
        maxResults: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
      }),
      ({ pattern, maxDepth, maxResults }, path, signal) =>
        findFiles(
          workspaceRoot,
          path,
          {
            ...(pattern !== undefined ? { pattern } : {}),
            ...(maxDepth !== undefined ? { maxDepth } : {}),
            ...(maxResults !== undefined ? { maxResults } : {}),
          },
          signal,
        ),
      ({ pattern }) => (pattern !== undefined ? { pattern } : undefined),
    ),
    readTool(
      'search_text',
      'Search text in workspace UTF-8 files. Returns relative paths and line numbers. Supports literal or regex search, optional case-insensitive mode, and optional include file glob (e.g. "*.ts", "src/**/*.tsx").',
      Type.Object({
        path: directory,
        query: Type.String({ minLength: 1, maxLength: 256, pattern: '^[^\\r\\n]+$' }),
        regex: Type.Optional(Type.Boolean()),
        caseSensitive: Type.Optional(Type.Boolean()),
        include: Type.Optional(Type.String({ minLength: 1, maxLength: 256 })),
      }),
      ({ query, regex, caseSensitive, include }, path, signal) =>
        searchText(workspaceRoot, path, query, signal, {
          ...(regex !== undefined ? { regex } : {}),
          ...(caseSensitive !== undefined ? { caseSensitive } : {}),
          ...(include !== undefined ? { include } : {}),
        }),
      ({ query, regex, include }) => ({
        query,
        ...(regex ? { regex } : {}),
        ...(include !== undefined ? { include } : {}),
      }),
    ),
    readTool(
      'read_file',
      'Read lines of a UTF-8 workspace file. Use a forward-slash relative path, 1-based startLine (default 1), and up to 400 lines (default 120).',
      Type.Object({
        path: Type.String({ minLength: 1, maxLength: 1024 }),
        startLine: Type.Optional(Type.Integer({ minimum: 1, maximum: 262144 })),
        lineCount: Type.Optional(Type.Integer({ minimum: 1, maximum: 400 })),
      }),
      ({ startLine = 1, lineCount = 120 }, path, signal) =>
        readFileLines(workspaceRoot, path, startLine, lineCount, signal),
      ({ startLine = 1, lineCount = 120 }) => ({ startLine, lineCount }),
    ),
  ]
  if (process.platform === 'win32' && executionMode !== 'read_only' && requestApproval) {
    const askApproval = requestApproval
    const filePath = Type.String({ minLength: 1, maxLength: 1024 })

    async function writeApprovedFile(
      callId: string,
      tool: 'edit_file' | 'create_file' | 'delete_file',
      path: string,
      signal: AbortSignal | undefined,
      prepare: (signal: AbortSignal) => Promise<{
        diff: string
        truncated?: boolean
        createDirs?: string[]
        apply: () => Promise<FileWriteOutcome>
      }>,
    ) {
      const messages = fileMessages[tool]
      const { base, signal: combined } = startTool(callId, tool, path, signal)
      let candidate
      let outcome: FileWriteOutcome | undefined
      let approvalOutcome: ToolApprovalOutcome = 'reject'
      try {
        candidate = await prepare(combined)
        const preview = {
          diff: candidate.diff,
          ...(candidate.truncated ? { truncated: true } : {}),
          ...(candidate.createDirs?.length ? { createDirs: candidate.createDirs } : {}),
        }
        approvalOutcome = normalizeApprovalOutcome(
          await askApproval({ callId, tool, path, preview }, combined),
        )
        if (approvalOutcome === 'approve') outcome = await candidate.apply()
      } catch (error) {
        failAction(base, error, combined, '无法访问工作区条目')
      }

      if (!outcome) {
        combined.throwIfAborted()
        return textResult(
          approvalOutcome === 'superseded'
            ? '用户已通过插话调整要求，此待审批操作已取代取消且未写入，请按最新插话继续。'
            : messages.rejected,
        )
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
        ...(candidate.truncated ? { diffTruncated: true } : {}),
        ...(candidate.createDirs?.length ? { createDirs: candidate.createDirs } : {}),
      })
      combined.throwIfAborted()
      return textResult(messages.done + ' ' + path)
    }

    const editItemSchema = Type.Object({
      oldText: Type.String({ minLength: 1, maxLength: EDIT_SEGMENT_BYTES }),
      newText: Type.String({ maxLength: EDIT_SEGMENT_BYTES }),
    })

    tools.push(
      defineTool({
        name: 'edit_file',
        label: 'edit_file',
        description:
          'Propose one or more exact non-overlapping replacements in an existing UTF-8 file (up to 256 KiB). Pass either oldText+newText for a single edit, or edits[] to batch multiple edits in the same file in one approval.',
        parameters: Type.Object({
          path: filePath,
          oldText: Type.Optional(Type.String({ minLength: 1, maxLength: EDIT_SEGMENT_BYTES })),
          newText: Type.Optional(Type.String({ maxLength: EDIT_SEGMENT_BYTES })),
          edits: Type.Optional(
            Type.Array(editItemSchema, { minItems: 1, maxItems: MAX_EDITS_PER_CALL }),
          ),
        }),
        executionMode: 'sequential',
        execute(callId, { path, oldText, newText, edits }, signal) {
          return writeApprovedFile(callId, 'edit_file', path, signal, async (combined) => {
            let items: WorkspaceEditItem[]
            if (edits?.length) {
              if (oldText !== undefined || newText !== undefined)
                throw new WorkspaceError('请仅传入 edits 或 oldText/newText 之一')
              items = edits
            } else if (oldText !== undefined && newText !== undefined) {
              items = [{ oldText, newText }]
            } else {
              throw new WorkspaceError('请提供 oldText 与 newText，或提供 edits 数组')
            }
            const candidate = await prepareWorkspaceEdits(workspaceRoot, path, items, combined)
            return {
              diff: candidate.diff,
              truncated: candidate.truncated,
              apply: () => applyWorkspaceEdit(candidate, combined),
            }
          })
        },
      }),
      defineTool({
        name: 'create_file',
        label: 'create_file',
        description:
          'Propose one new UTF-8 file (up to 256 KiB) with its full content. Missing parent directories inside the workspace are created automatically upon approval. An existing target is a conflict.',
        parameters: Type.Object({
          path: filePath,
          content: Type.String({ maxLength: FILE_BYTES }),
        }),
        executionMode: 'sequential',
        execute(callId, { path, content }, signal) {
          return writeApprovedFile(callId, 'create_file', path, signal, async (combined) => {
            const candidate = await prepareWorkspaceCreate(workspaceRoot, path, content, combined)
            return {
              diff: candidate.diff,
              truncated: candidate.truncated,
              createDirs: candidate.createDirs,
              apply: () => applyWorkspaceCreate(candidate, combined),
            }
          })
        },
      }),
      defineTool({
        name: 'delete_file',
        label: 'delete_file',
        description:
          'Propose permanently deleting one existing UTF-8 file (up to 256 KiB). Use a forward-slash workspace relative path. The tool shows a deletion diff preview and waits for user approval.',
        parameters: Type.Object({ path: filePath }),
        executionMode: 'sequential',
        execute(callId, { path }, signal) {
          return writeApprovedFile(callId, 'delete_file', path, signal, async (combined) => {
            const candidate = await prepareWorkspaceDelete(workspaceRoot, path, combined)
            return {
              diff: candidate.diff,
              truncated: candidate.truncated,
              apply: () => applyWorkspaceDelete(candidate, combined),
            }
          })
        },
      }),
      defineTool({
        name: 'run_command',
        label: 'run_command',
        description:
          'Propose one noninteractive Windows command. Pass a local .exe/.cmd/.bat command name (such as git, node, pnpm, npm) or absolute path, an array of literal arguments, an optional workspace-relative cwd (default "."), and optional timeoutSeconds (1-600, default 120). Subject to session execution permission.',
        parameters: Type.Object({
          program: Type.String({ minLength: 1, maxLength: 4096 }),
          args: Type.Array(Type.String({ maxLength: 4096 }), { maxItems: 64 }),
          cwd: directory,
          timeoutSeconds: Type.Optional(Type.Integer({ minimum: 1, maximum: 600 })),
        }),
        executionMode: 'sequential',
        async execute(callId, { program, args, cwd = '.', timeoutSeconds }, signal) {
          const { base, signal: combined } = startTool(callId, 'run_command', cwd, signal)
          let candidate
          let result
          let approvalOutcome: ToolApprovalOutcome = 'reject'
          const commandAbort = new AbortController()
          try {
            candidate = await prepareWorkspaceCommand(workspaceRoot, cwd, program, args, combined)
            approvalOutcome = normalizeApprovalOutcome(
              await requestApproval(
                { callId, tool: 'run_command', path: cwd, preview: candidate.preview },
                combined,
              ),
            )
            if (approvalOutcome === 'approve') {
              const commandSignal = AbortSignal.any([combined, commandAbort.signal])
              onActiveCommandAbort?.(() => commandAbort.abort())
              try {
                result = await runWorkspaceCommand(
                  candidate,
                  commandSignal,
                  timeoutSeconds !== undefined ? timeoutSeconds * 1000 : undefined,
                  (outputTail) => {
                    if (!combined.aborted) {
                      onToolEvent({ type: 'output', ...base, tool: 'run_command', outputTail })
                    }
                  },
                )
              } finally {
                onActiveCommandAbort?.(undefined)
              }
            }
          } catch (error) {
            failAction(base, error, combined, '无法启动命令')
          }
          if (!result || !candidate) {
            combined.throwIfAborted()
            return textResult(
              approvalOutcome === 'superseded'
                ? '用户已通过插话调整要求，此待审批命令已取代取消且未执行，请按最新插话继续。'
                : '用户拒绝了此命令。',
            )
          }
          const cutInStopped = commandAbort.signal.aborted && !combined.aborted
          const { status, summary: rawSummary, stdout, stderr, truncated } = result
          const summary =
            cutInStopped && status === 'interrupted' ? '已按插话中止当前命令' : rawSummary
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
          if (cutInStopped) {
            return textResult('用户已通过插话提前中止了当前命令，请按最新插话继续。')
          }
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
