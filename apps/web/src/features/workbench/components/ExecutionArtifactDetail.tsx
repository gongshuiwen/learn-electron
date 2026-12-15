import { FileText, FolderOpen, ShieldAlert, Terminal } from 'lucide-react'
import type { Run } from '@/api'
import {
  CopyButton,
  InlineBanner,
  ProcessCommandIcon,
  ProcessMcpIcon,
  ProjectPath,
  Spinner,
} from '@/components'
import { cn, highlightCode } from '@/lib'
import {
  resolveArtifactStatus,
  type ApprovalDecision,
  type ExecutionArtifact,
} from '../state/artifacts'
import { formatCommandSummary, formatDuration } from '../state/command-format'
import type { WorkbenchQuoteRef } from '../state/quote'
import {
  ArtifactApprovalFooter,
  ArtifactStatusPill,
  QuoteFailureButton,
} from './InspectorArtifactNav'

type OutputLineTone = 'pass' | 'fail' | 'info' | 'plain'

function classifyOutputLine(line: string): OutputLineTone {
  const trimmed = line.trimStart()
  if (/^(?:✔|✓|PASS\b|ok\b)/u.test(trimmed)) return 'pass'
  if (
    /^(?:✖|✗|×|FAIL\b|ERR\b|Error:|AssertionError)/u.test(trimmed) ||
    /\berror\s+TS\d+:/u.test(trimmed)
  ) {
    return 'fail'
  }
  if (/^(?:ℹ|Tests\b|Test Files\b|Duration\b|Start at\b)/u.test(trimmed)) return 'info'
  return 'plain'
}

function emptyOutputMessage(selected: ExecutionArtifact): string {
  const noun = selected.kind === 'acp' ? '代理操作' : selected.kind === 'mcp' ? '工具调用' : '命令'
  if (selected.status === 'rejected') {
    if (selected.kind === 'acp') return '该代理操作已被拒绝，未允许继续执行。'
    if (selected.kind === 'mcp') return '该工具调用已被拒绝，未发送至 MCP 服务器。'
    return '该命令已被拒绝，未启动进程。'
  }
  if (selected.status === 'superseded') {
    return `该${noun}已被后续追问取代，未${selected.kind === 'command' ? '启动进程' : '执行'}。`
  }
  return selected.kind === 'command' ? '命令未产生额外终端输出。' : '工具未返回额外文本输出。'
}

function HighlightedJson({ text }: { text: string }) {
  const lines = text.split('\n')
  return (
    <pre className="thin-scroll m-0 overflow-x-auto bg-background px-3 py-2 font-mono text-xs leading-5 text-foreground">
      <code>
        {lines.map((line, lineIndex) => {
          const tokens = line.length <= 2048 ? highlightCode(line, 'json') : null
          return (
            <span key={lineIndex} className="block min-h-5">
              {tokens
                ? tokens.map((token, tokenIndex) => (
                    <span
                      key={tokenIndex}
                      className={token.kind !== 'plain' ? `tok-${token.kind}` : undefined}
                    >
                      {token.text}
                    </span>
                  ))
                : line}
            </span>
          )
        })}
      </code>
    </pre>
  )
}

function ConsoleOutputBody({ output }: { output: string }) {
  const lines = output.replace(/\r\n/gu, '\n').split('\n')
  return (
    <div className="thin-scroll overflow-x-auto bg-background py-1.5 font-mono text-xs leading-[1.65]">
      {lines.map((line, index) => {
        const tone = classifyOutputLine(line)
        return (
          <div
            key={index}
            className={cn(
              'min-h-[1.65em] px-3 whitespace-pre',
              tone === 'pass' && 'text-foreground',
              tone === 'fail' &&
                'bg-destructive-soft text-destructive-text inset-shadow-[2px_0_var(--destructive-text)]',
              tone === 'info' && 'text-muted-foreground',
              tone === 'plain' && 'text-foreground',
            )}
          >
            {tone === 'pass' && /^\s*(?:✔|✓)/u.test(line) ? (
              <>
                <span className="text-success">{line.slice(0, line.search(/\S/u) + 1)}</span>
                <span>{line.slice(line.search(/\S/u) + 1)}</span>
              </>
            ) : (
              line
            )}
          </div>
        )
      })}
    </div>
  )
}

export function ExecutionArtifactDetail({
  selected,
  recovering,
  decideApproval,
  onQuote,
}: {
  selected: ExecutionArtifact
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
  onQuote?: ((ref: WorkbenchQuoteRef) => void) | undefined
}) {
  const status = resolveArtifactStatus(selected, recovering)
  const isCommand = selected.kind === 'command'
  const isCommandPresentation = selected.presentation === 'command'
  const isMcp = selected.kind === 'mcp'
  const isAcp = selected.kind === 'acp'
  const commandSummary = isCommand ? formatCommandSummary(selected.command) : undefined
  const durationLabel = formatDuration(selected.step.durationMs)
  const heading = selected.pending
    ? isCommand
      ? '审批命令执行'
      : isAcp
        ? '审批代理工具调用'
        : '审批工具调用'
    : isMcp
      ? selected.path || selected.title
      : isAcp
        ? selected.acp
          ? `${selected.acp.profileName} / ${selected.acp.title}`
          : selected.title
        : (commandSummary ?? selected.title)
  const regionLabel = isCommandPresentation
    ? selected.pending
      ? '命令预览'
      : '命令记录'
    : selected.pending
      ? '工具调用预览'
      : '工具调用记录'
  const approveLabel = isCommandPresentation ? '批准并执行' : isAcp ? '批准并继续' : '批准并调用'
  const toolArgs =
    isMcp && selected.mcp?.argsPreview
      ? { text: selected.mcp.argsPreview, truncated: Boolean(selected.mcp.argsTruncated) }
      : isAcp && selected.acp?.inputPreview
        ? { text: selected.acp.inputPreview, truncated: Boolean(selected.acp.inputTruncated) }
        : undefined
  const canQuoteFailure = Boolean(onQuote && selected.status === 'failed' && selected.output)
  const fullCommandText =
    isCommand && selected.command
      ? [selected.command.program, ...selected.command.args].join(' ')
      : ''
  const commandVia = isCommand ? selected.command?.via : undefined
  const viaLabel =
    commandVia === 'node_shim'
      ? '本机 Node 入口直接执行（无 shell）'
      : commandVia === 'cmd_script'
        ? '通过 Windows cmd.exe 受控执行批处理脚本'
        : undefined
  const outputLineCount = selected.output
    ? selected.output.replace(/\r\n/gu, '\n').split('\n').length
    : 0

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={regionLabel}>
      <div className="flex min-h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-2.5 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {isCommandPresentation ? (
            <ProcessCommandIcon className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ProcessMcpIcon className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <h3
            className="min-w-0 truncate font-mono text-xs leading-5 font-medium text-foreground"
            title={heading}
          >
            {heading}
          </h3>
          <ArtifactStatusPill tone={status.tone} label={status.label} />
          {durationLabel ? (
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
              {durationLabel}
            </span>
          ) : null}
        </div>

        {canQuoteFailure && onQuote && selected.output ? (
          <div className="flex shrink-0 items-center gap-1">
            <QuoteFailureButton
              path={selected.path}
              label={heading}
              output={selected.output}
              onQuote={onQuote}
            />
          </div>
        ) : null}
      </div>

      <div className="thin-scroll flex min-h-0 flex-1 flex-col overflow-auto">
        <div className="flex flex-col gap-2.5 p-3">
          {isCommand ? (
            <div className="overflow-hidden rounded-lg border border-border bg-card">
              <div className="flex min-h-7 flex-wrap items-center justify-between gap-2 border-b border-border bg-muted px-2.5 py-1 text-[11px] text-muted-foreground">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span
                    className="inline-flex min-w-0 items-center gap-1 font-mono"
                    title={`工作目录：${selected.path}`}
                  >
                    <FolderOpen className="size-3 shrink-0 opacity-75" aria-hidden="true" />
                    <ProjectPath path={selected.path} className="truncate text-foreground/85" />
                  </span>
                  {selected.summary ? (
                    <>
                      <span aria-hidden="true" className="opacity-50">
                        ·
                      </span>
                      <span className="truncate">{selected.summary}</span>
                    </>
                  ) : null}
                  {viaLabel ? (
                    <>
                      <span aria-hidden="true" className="opacity-50">
                        ·
                      </span>
                      <span className="truncate">{viaLabel}</span>
                    </>
                  ) : null}
                </div>
                {fullCommandText ? <CopyButton text={fullCommandText} subject="代码" /> : null}
              </div>
              {selected.command ? (
                <div className="flex flex-wrap items-center gap-1.5 bg-background px-3 py-2 font-mono text-xs leading-5">
                  <span
                    className="font-semibold text-muted-foreground/70 select-none"
                    aria-hidden="true"
                  >
                    $
                  </span>
                  <span aria-label="程序" className="font-semibold text-foreground">
                    <ProjectPath path={selected.command.program} />
                  </span>
                  {selected.command.args.length ? (
                    <ol
                      aria-label="命令参数"
                      className="inline-flex flex-wrap items-center gap-1.5"
                    >
                      {selected.command.args.map((argument, index) => (
                        <li
                          key={index}
                          className={cn(
                            'rounded-md border px-1.5 py-0.5 text-xs leading-4',
                            argument.startsWith('-')
                              ? 'border-info-border bg-info-soft text-info'
                              : 'border-border/80 bg-secondary text-foreground',
                          )}
                        >
                          {argument}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <span className="font-sans text-[11px] text-muted-foreground">无参数</span>
                  )}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border bg-card">
              <div className="flex min-h-7 flex-wrap items-center gap-1.5 border-b border-border bg-muted px-2.5 py-1 text-xs">
                <span className="font-medium text-foreground">
                  {isMcp && selected.mcp
                    ? selected.mcp.serverName
                    : isAcp && selected.acp
                      ? selected.acp.profileName
                      : '工具调用'}
                </span>
                {isMcp && selected.mcp ? (
                  <code className="rounded-md border border-border/80 bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                    {selected.mcp.toolName}
                  </code>
                ) : isAcp && selected.acp ? (
                  <>
                    <code className="rounded-md border border-border/80 bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                      {selected.acp.toolName}
                    </code>
                    {selected.acp.kind ? (
                      <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[11px] leading-none text-muted-foreground">
                        {selected.acp.kind}
                      </span>
                    ) : null}
                  </>
                ) : null}
              </div>
              {selected.summary || (isAcp && selected.acp?.locations?.length) ? (
                <div className="flex flex-col gap-1.5 bg-background px-3 py-2 text-xs text-muted-foreground">
                  {selected.summary ? (
                    <p className="leading-5 text-foreground/85">{selected.summary}</p>
                  ) : null}
                  {isAcp && selected.acp?.locations?.length ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="shrink-0 text-[11px] text-muted-foreground">涉及位置</span>
                      {selected.acp.locations.map((loc, index) => (
                        <ProjectPath
                          key={index}
                          path={loc}
                          className="rounded-md border border-border/80 bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-foreground"
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}

          {toolArgs ? (
            <div
              className="overflow-hidden rounded-lg border border-border bg-card"
              role="region"
              aria-label="调用参数"
              tabIndex={0}
            >
              <div className="flex min-h-7 items-center justify-between gap-2 border-b border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <FileText className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                  <span className="font-medium">调用参数</span>
                  {toolArgs.truncated ? (
                    <span className="rounded-full border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[10px] leading-none text-warning-text">
                      已截断
                    </span>
                  ) : null}
                </div>
                <CopyButton text={toolArgs.text} subject="代码" />
              </div>
              <HighlightedJson text={toolArgs.text} />
            </div>
          ) : null}

          {selected.pending ? (
            <InlineBanner kind="warn" flush className="leading-[1.6]">
              <ShieldAlert aria-hidden="true" />
              <span>
                {isAcp
                  ? '外部 ACP 代理请求执行该操作；可能修改项目文件、执行命令或访问网络，请核对详情后确认。'
                  : isMcp
                    ? '将向 MCP 服务器发起工具调用；外部工具可能访问网络或产生副作用，请核对参数后确认。'
                    : selected.command?.via === 'cmd_script'
                      ? '将通过 Windows cmd.exe 以当前用户权限执行批处理脚本，可访问项目目录之外的文件和网络。'
                      : '正式执行使用当前 Windows 用户权限，可访问项目目录之外的文件和网络。'}
              </span>
            </InlineBanner>
          ) : null}

          {selected.status === 'applying' ? (
            <p
              className="inline-flex items-center gap-2 px-1 text-xs font-medium text-muted-foreground"
              role="status"
            >
              {!recovering ? <Spinner aria-hidden="true" /> : null}
              <span>{status.label}</span>
            </p>
          ) : null}

          {selected.output ? (
            <div
              className="overflow-hidden rounded-lg border border-border bg-card"
              role="region"
              aria-label={isCommandPresentation ? '命令输出' : '工具输出'}
              tabIndex={0}
            >
              <div className="flex min-h-7 items-center justify-between gap-2 border-b border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <Terminal className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                  <span className="font-medium">
                    {isCommandPresentation ? '命令输出' : '工具输出'}
                  </span>
                  <span className="font-mono text-[11px] opacity-75 tabular-nums">
                    {outputLineCount} 行
                  </span>
                </div>
                <CopyButton text={selected.output} subject="内容" />
              </div>
              <ConsoleOutputBody output={selected.output} />
            </div>
          ) : !selected.pending && selected.status !== 'applying' ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
              {emptyOutputMessage(selected)}
            </div>
          ) : null}
        </div>
      </div>

      {selected.pending ? (
        <ArtifactApprovalFooter
          hint="不满意也可直接在左侧提修改意见"
          approveLabel={approveLabel}
          acpOptions={isAcp ? selected.approvalOptions : undefined}
          recovering={recovering}
          decideApproval={decideApproval}
        />
      ) : null}
    </section>
  )
}
