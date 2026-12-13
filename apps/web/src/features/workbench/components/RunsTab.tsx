import { useMemo, useState } from 'react'
import { ChevronDown, Crosshair } from 'lucide-react'
import type { Run } from '@/api'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  SegmentedControl,
  StatusDot,
} from '@/components'
import { cn } from '@/lib'
import type { ApprovalDecision, ExecutionArtifact } from '../state/artifacts'
import { formatDuration } from '../state/command-format'
import {
  buildRunTurnGroups,
  type InspectorNavEntry,
  type RunTurnGroup,
} from '../state/inspector-nav'
import type { WorkbenchQuoteRef } from '../state/quote'
import { useArtifactReviewControls, type WorkbenchController } from '../state/use-workbench'
import { ExecutionArtifactDetail } from './ExecutionArtifactDetail'
import {
  ArtifactFilePager,
  ArtifactRevisionBar,
  EntryKindIcon,
  EntryStatusDot,
  TurnMenuRadioItem,
} from './InspectorArtifactNav'

type RunFilter = 'all' | 'failed' | 'active'

const ALL_RUN_TURNS = 'all'

function matchesRunFilter(item: ExecutionArtifact, filter: RunFilter): boolean {
  if (filter === 'failed') return item.status === 'failed'
  if (filter === 'active') {
    return (
      item.status === 'applying' || item.status === 'running' || item.status === 'waiting_approval'
    )
  }
  return true
}

function DockedRunRow({
  entry,
  active,
  recovering,
  onSelect,
}: {
  entry: InspectorNavEntry
  active: boolean
  recovering?: Run['status'] | undefined
  onSelect: (id: string) => void
}) {
  const duration = formatDuration(entry.artifact.step.durationMs)
  return (
    <button
      type="button"
      className={cn(
        'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-start text-xs transition-colors',
        active
          ? 'bg-selected font-medium text-foreground'
          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
      aria-current={active ? 'true' : undefined}
      title={`${entry.detail} · 第 ${entry.turnNumber} 轮`}
      onClick={() => onSelect(entry.id)}
    >
      <EntryStatusDot artifact={entry.artifact} recovering={recovering} />
      <EntryKindIcon artifact={entry.artifact} />
      <span className="min-w-0 flex-1 truncate font-mono">{entry.label}</span>
      {entry.revisionCount > 1 ? (
        <span className="shrink-0 rounded-sm bg-accent px-1 font-mono text-[11px] leading-4 text-muted-foreground tabular-nums">
          ×{entry.revisionCount}
        </span>
      ) : null}
      {duration ? (
        <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
          {duration}
        </span>
      ) : null}
    </button>
  )
}

function RunTurnPicker({
  turns,
  value,
  totalCount,
  onSelect,
}: {
  turns: readonly RunTurnGroup[]
  value: string
  totalCount: number
  onSelect: (next: string) => void
}) {
  const activeTurn =
    value === ALL_RUN_TURNS ? undefined : turns.find((turn) => turn.messageId === value)
  const hasAnyPending = turns.some((turn) => turn.hasPending)
  const hasAnyFailed = turns.some((turn) => turn.hasFailed)
  const showPendingDot = activeTurn ? activeTurn.hasPending : hasAnyPending
  const showFailedDot = !showPendingDot && (activeTurn ? activeTurn.hasFailed : hasAnyFailed)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-slot="run-turn-trigger"
        aria-label="筛选运行轮次"
        title={
          activeTurn
            ? `当前：第 ${activeTurn.turnNumber} 轮（${activeTurn.items.length} 项）`
            : `全部轮次（共 ${turns.length} 轮 · ${totalCount} 项）`
        }
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border/80 bg-background px-2 text-xs font-medium text-foreground tabular-nums transition-colors duration-100 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-ring aria-expanded:border-input aria-expanded:bg-selected pointer-coarse:h-9"
      >
        {showPendingDot ? (
          <StatusDot kind="warn" pulse />
        ) : showFailedDot ? (
          <StatusDot kind="danger" />
        ) : null}
        <span>{activeTurn ? `第 ${activeTurn.turnNumber} 轮` : '全部轮次'}</span>
        <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-[min(320px,calc(100vw-24px))] max-w-[min(320px,calc(100vw-24px))]"
      >
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => onSelect(String(next))}>
          <DropdownMenuGroup>
            <DropdownMenuRadioItem value="all" closeOnClick className="gap-2 py-1.5 text-xs">
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                <span className="font-medium text-foreground">全部轮次</span>
                <span className="ms-auto shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                  {totalCount} 项
                </span>
              </span>
            </DropdownMenuRadioItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>按轮次筛选（共 {turns.length} 轮）</DropdownMenuLabel>
            {turns.map((turn) => (
              <TurnMenuRadioItem
                key={turn.messageId}
                value={turn.messageId}
                turnNumber={turn.turnNumber}
                countLabel={`${turn.items.length} 项`}
                prompt={turn.prompt}
                hasPending={turn.hasPending}
                hasFailed={turn.hasFailed}
              />
            ))}
          </DropdownMenuGroup>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function RunDetailStage({
  artifacts,
  turnGroups,
  showDockedList,
  selected,
  recovering,
  decideApproval,
  onSelectArtifact,
  onQuote,
}: {
  artifacts: readonly ExecutionArtifact[]
  turnGroups: readonly RunTurnGroup[]
  showDockedList: boolean
  selected: ExecutionArtifact
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
  onSelectArtifact: (id: string) => void
  onQuote?: ((ref: WorkbenchQuoteRef) => void) | undefined
}) {
  const { onKeyDown } = useArtifactReviewControls({
    artifacts,
    selected,
    onSelectArtifact,
  })

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden" onKeyDown={onKeyDown}>
      {showDockedList ? (
        <aside
          data-slot="runs-docked-list"
          aria-label="运行与工具列表"
          className="thin-scroll hidden w-[224px] shrink-0 flex-col gap-2 overflow-y-auto border-e border-border bg-card/50 p-2 @min-[700px]/workbench:flex"
        >
          {turnGroups.map((group) => (
            <div key={group.messageId} className="flex flex-col gap-0.5">
              <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground tabular-nums">
                第 {group.turnNumber} 轮 · 运行 ({group.items.length})
              </div>
              {group.items.map((entry) => (
                <DockedRunRow
                  key={entry.id}
                  entry={entry}
                  active={entry.artifactIds.includes(selected.id)}
                  recovering={recovering}
                  onSelect={onSelectArtifact}
                />
              ))}
            </div>
          ))}
        </aside>
      ) : null}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <ExecutionArtifactDetail
          selected={selected}
          recovering={recovering}
          decideApproval={decideApproval}
          onQuote={onQuote}
        />
      </div>
    </div>
  )
}

export function RunsTab({
  workbench,
  recovering,
  decideApproval,
  onLocateTurn,
  onQuote,
}: {
  workbench: WorkbenchController
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
  onLocateTurn: (turnNumber: number) => void
  onQuote?: ((ref: WorkbenchQuoteRef) => void) | undefined
}) {
  const [filter, setFilter] = useState<RunFilter>('all')
  const [turnFilter, setTurnFilter] = useState<string | null>(null)
  const allRuns = workbench.runArtifacts

  const allTurnGroups = useMemo(
    () => buildRunTurnGroups(allRuns, workbench.selectedRun?.id),
    [allRuns, workbench.selectedRun?.id],
  )
  const totalDeduplicatedCount = useMemo(
    () => allTurnGroups.reduce((sum, group) => sum + group.items.length, 0),
    [allTurnGroups],
  )

  // 当外部（对话芯片点击或新待审批聚焦）把 selectedRun 切到其他轮次时自动释放单轮筛选，防止目标被隐藏。
  const effectiveTurnFilter: string =
    turnFilter &&
    allTurnGroups.length > 1 &&
    allTurnGroups.some((group) => group.messageId === turnFilter) &&
    (!workbench.selectedRun || workbench.selectedRun.messageId === turnFilter)
      ? turnFilter
      : ALL_RUN_TURNS

  const turnScopedRuns = useMemo(
    () =>
      effectiveTurnFilter === ALL_RUN_TURNS
        ? allRuns
        : allRuns.filter((item) => item.messageId === effectiveTurnFilter),
    [allRuns, effectiveTurnFilter],
  )

  const failedCount = useMemo(
    () => turnScopedRuns.filter((item) => item.status === 'failed').length,
    [turnScopedRuns],
  )
  const activeCount = useMemo(
    () => turnScopedRuns.filter((item) => matchesRunFilter(item, 'active')).length,
    [turnScopedRuns],
  )
  const runFilterOptions = useMemo(
    () =>
      [
        {
          value: 'all',
          label: turnScopedRuns.length > 0 ? `全部 (${turnScopedRuns.length})` : '全部',
        },
        { value: 'failed', label: failedCount > 0 ? `失败 (${failedCount})` : '失败' },
        { value: 'active', label: activeCount > 0 ? `进行中 (${activeCount})` : '进行中' },
      ] as const,
    [turnScopedRuns.length, failedCount, activeCount],
  )

  const filteredRuns = useMemo(
    () =>
      filter === 'all'
        ? turnScopedRuns
        : turnScopedRuns.filter((item) => matchesRunFilter(item, filter)),
    [turnScopedRuns, filter],
  )

  const activeRun = useMemo(() => {
    if (!filteredRuns.length) return undefined
    if (
      workbench.selectedRun &&
      filteredRuns.some((item) => item.id === workbench.selectedRun?.id)
    ) {
      return workbench.selectedRun
    }
    return filteredRuns.find((item) => item.pending) ?? filteredRuns.at(-1)
  }, [filteredRuns, workbench.selectedRun])

  const filteredTurnGroups = useMemo(
    () => buildRunTurnGroups(filteredRuns, activeRun?.id),
    [filteredRuns, activeRun?.id],
  )

  function handleSelectTurn(next: string) {
    if (next === ALL_RUN_TURNS) {
      setTurnFilter(null)
      return
    }
    const target = allTurnGroups.find((group) => group.messageId === next)
    if (!target) return
    setTurnFilter(target.messageId)
    workbench.openArtifact(target.defaultArtifactId)
  }

  const showDockedList = totalDeduplicatedCount > 1

  if (!allRuns.length) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <EmptyState
          title="暂无运行记录"
          hint="Agent 执行命令、调用 MCP 或外部 ACP 代理后，这里会汇总执行详情、审批与日志输出。"
        />
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-muted px-2.5 py-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="flex shrink-0 items-center gap-0.5">
            {allTurnGroups.length > 1 ? (
              <RunTurnPicker
                turns={allTurnGroups}
                value={effectiveTurnFilter}
                totalCount={totalDeduplicatedCount}
                onSelect={handleSelectTurn}
              />
            ) : (
              <span className="px-1 text-xs font-medium text-muted-foreground tabular-nums">
                第 {allTurnGroups[0]!.turnNumber} 轮
              </span>
            )}
            {activeRun ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                aria-label={`定位到第 ${activeRun.turnNumber} 轮`}
                title={`在对话中定位到第 ${activeRun.turnNumber} 轮`}
                onClick={() => onLocateTurn(activeRun.turnNumber)}
              >
                <Crosshair className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
          {activeRun ? (
            <>
              <span className="h-3.5 w-px shrink-0 bg-border" aria-hidden="true" />
              <ArtifactFilePager
                artifacts={filteredRuns}
                selected={activeRun}
                recovering={recovering}
                onSelectArtifact={workbench.openArtifact}
                triggerLabel="切换运行项"
                singleUnitLabel="项"
                stepLabel="运行项"
              />
              <ArtifactRevisionBar
                artifacts={filteredRuns}
                selected={activeRun}
                onSelectArtifact={workbench.openArtifact}
                inline
              />
            </>
          ) : null}
        </div>

        {workbench.isProjectWorkspace ? (
          <div className="ms-auto flex shrink-0 items-center gap-1.5">
            <SegmentedControl
              compact
              aria-label="运行记录筛选"
              options={runFilterOptions}
              value={filter}
              onChange={setFilter}
              className="h-7 border border-border/80"
            />
          </div>
        ) : null}
      </div>

      {activeRun ? (
        <RunDetailStage
          artifacts={filteredRuns}
          turnGroups={filteredTurnGroups}
          showDockedList={showDockedList}
          selected={activeRun}
          recovering={recovering}
          decideApproval={decideApproval}
          onSelectArtifact={workbench.openArtifact}
          onQuote={onQuote}
        />
      ) : (
        <EmptyState
          title="当前筛选无匹配记录"
          hint={
            effectiveTurnFilter !== 'all'
              ? '所选轮次在该状态下没有运行记录，可重置状态或切回全部轮次。'
              : '当前状态筛选下暂无匹配记录。'
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {filter !== 'all' ? (
                <Button variant="outline" size="sm" onClick={() => setFilter('all')}>
                  查看全部状态
                </Button>
              ) : null}
              {effectiveTurnFilter !== 'all' ? (
                <Button variant="ghost" size="sm" onClick={() => setTurnFilter(null)}>
                  查看全部轮次
                </Button>
              ) : null}
            </div>
          }
        />
      )}
    </div>
  )
}
