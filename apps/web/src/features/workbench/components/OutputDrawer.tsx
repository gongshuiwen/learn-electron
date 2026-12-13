import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { AlertCircle, AlertTriangle, ChevronDown, Terminal } from 'lucide-react'
import { Button, StatusBadge, StatusDot } from '@/components'
import { cn } from '@/lib'
import { resolveArtifactStatus, type CommandArtifact } from '../state/artifacts'
import { formatCommandSummary } from '../state/command-format'
import type { WorkbenchQuoteRef } from '../state/quote'
import {
  MAX_OUTPUT_DRAWER_HEIGHT,
  MIN_OUTPUT_DRAWER_HEIGHT,
  type WorkbenchController,
} from '../state/use-workbench'
import { QuoteFailureButton } from './InspectorArtifactNav'

export function OutputDrawer({
  workbench,
  onQuote,
}: {
  workbench: WorkbenchController
  onQuote?: ((ref: WorkbenchQuoteRef) => void) | undefined
}) {
  const {
    outputDrawerOpen: open,
    outputDrawerTab: tab,
    outputDrawerHeight: height,
    artifacts,
    diagnostics,
  } = workbench
  const dragRef = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null)

  if (!open) return null

  const commandArtifacts = artifacts.filter(
    (item): item is CommandArtifact => item.kind === 'command',
  )
  const latestCommand =
    commandArtifacts.find((item) => item.status === 'applying' || item.status === 'running') ??
    commandArtifacts.at(-1)
  const latestCommandLabel = latestCommand
    ? (formatCommandSummary(latestCommand.command) ?? latestCommand.title)
    : undefined
  const latestCommandStatus = latestCommand ? resolveArtifactStatus(latestCommand) : undefined

  function onResizePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: height,
    }
  }

  function onResizePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    workbench.setOutputDrawerHeight(drag.startHeight + (drag.startY - event.clientY))
  }

  function onResizePointerUp(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  function onResizeKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      workbench.setOutputDrawerHeight(height + 24)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      workbench.setOutputDrawerHeight(height - 24)
    }
  }

  const canQuoteFailure = Boolean(
    onQuote && latestCommand?.output && latestCommand.status === 'failed',
  )

  return (
    <section
      data-slot="workbench-output-drawer"
      aria-label="底部输出抽屉"
      className="flex shrink-0 flex-col border-t border-border bg-card"
      style={{ height: `${height}px` }}
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="调整输出抽屉高度"
        aria-valuemin={MIN_OUTPUT_DRAWER_HEIGHT}
        aria-valuemax={MAX_OUTPUT_DRAWER_HEIGHT}
        aria-valuenow={height}
        tabIndex={0}
        className="h-1.5 shrink-0 cursor-row-resize touch-none bg-transparent transition-colors hover:bg-primary-text/30 focus-visible:bg-primary-text/50 focus-visible:outline-none"
        onPointerDown={onResizePointerDown}
        onPointerMove={onResizePointerMove}
        onPointerUp={onResizePointerUp}
        onPointerCancel={onResizePointerUp}
        onKeyDown={onResizeKeyDown}
      />
      <header className="flex h-9 min-h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-muted px-2.5">
        <div className="flex min-w-0 items-center gap-1" role="tablist" aria-label="输出视图">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'output'}
            className={cn(
              'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors',
              tab === 'output'
                ? 'bg-background text-foreground shadow-2xs'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
            onClick={() => workbench.setOutputDrawerTab('output')}
          >
            <Terminal className="size-3.5 shrink-0" aria-hidden="true" />
            <span>任务输出</span>
            {latestCommand ? (
              <StatusDot
                kind={
                  latestCommand.status === 'failed'
                    ? 'danger'
                    : latestCommand.status === 'applying' || latestCommand.status === 'running'
                      ? 'active'
                      : 'ok'
                }
                pulse={latestCommand.status === 'applying' || latestCommand.status === 'running'}
              />
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'problems'}
            className={cn(
              'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors',
              tab === 'problems'
                ? 'bg-background text-foreground shadow-2xs'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
            onClick={() => workbench.setOutputDrawerTab('problems')}
          >
            <span>问题</span>
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-secondary px-1 font-mono text-[11px] leading-none text-muted-foreground tabular-nums">
              {diagnostics.length}
            </span>
          </button>
        </div>

        <div className="flex min-w-0 shrink-0 items-center gap-1.5">
          {latestCommandLabel ? (
            <code
              title={latestCommandLabel}
              className="hidden max-w-[140px] truncate font-mono text-xs text-muted-foreground @min-[420px]/workbench:inline"
            >
              {latestCommandLabel}
            </code>
          ) : null}
          {canQuoteFailure && onQuote && latestCommand?.output ? (
            <QuoteFailureButton
              path={latestCommand.path}
              label={latestCommandLabel ?? '失败命令输出'}
              output={latestCommand.output}
              onQuote={onQuote}
            />
          ) : null}
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label="收起输出抽屉"
            title="收起输出抽屉 (Ctrl+`)"
            onClick={() => workbench.setOutputDrawerOpen(false)}
          >
            <ChevronDown aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div className="thin-scroll min-h-0 flex-1 overflow-auto bg-background">
        {tab === 'output' ? (
          latestCommand ? (
            <div className="flex flex-col gap-1.5 p-2.5">
              <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground @min-[420px]/workbench:hidden">
                <code className="min-w-0 truncate font-mono text-foreground">
                  {latestCommandLabel}
                </code>
                {latestCommandStatus ? (
                  <StatusBadge compact tone={latestCommandStatus.tone}>
                    {latestCommandStatus.label}
                  </StatusBadge>
                ) : null}
              </div>
              {latestCommand.output ? (
                <pre className="m-0 font-mono text-xs leading-5 whitespace-pre-wrap break-all text-foreground">
                  <code>{latestCommand.output}</code>
                </pre>
              ) : (
                <p className="text-xs text-muted-foreground">暂无命令输出。</p>
              )}
            </div>
          ) : (
            <div className="flex h-full items-center justify-center px-4 text-xs text-muted-foreground">
              当前会话尚无命令执行输出。
            </div>
          )
        ) : diagnostics.length > 0 ? (
          <ul className="divide-y divide-border/60" aria-label="解析出的问题列表">
            {diagnostics.map((diag) => (
              <li key={diag.id}>
                <button
                  type="button"
                  className="flex w-full items-baseline gap-2 px-3 py-1.5 text-start text-xs transition-colors hover:bg-accent"
                  onClick={() => workbench.openFile(diag.path, { line: diag.line })}
                >
                  {diag.severity === 'warning' ? (
                    <AlertTriangle
                      className="size-3.5 shrink-0 translate-y-0.5 text-warning-text"
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertCircle
                      className="size-3.5 shrink-0 translate-y-0.5 text-destructive-text"
                      aria-hidden="true"
                    />
                  )}
                  <span className="shrink-0 font-mono text-foreground tabular-nums">
                    {diag.path}:{diag.line}
                    {diag.column ? `:${diag.column}` : ''}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {diag.message}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex h-full items-center justify-center px-4 text-xs text-muted-foreground">
            未从近期命令输出中发现报错或警告行。
          </div>
        )}
      </div>
    </section>
  )
}
