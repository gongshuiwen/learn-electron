import { Fragment, useMemo } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileCode2,
  List,
  MessageSquareQuote,
  ShieldAlert,
} from 'lucide-react'
import type { AcpPermissionOption, Run } from '@/api'
import {
  Button,
  DiffStatsBadges,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FileActionIcon,
  InlineBanner,
  ProcessCommandIcon,
  ProcessMcpIcon,
  ProjectPath,
  SegmentedControl,
  SmartPath,
  StatusBadge,
  StatusDot,
  type StatusDotKind,
} from '@/components'
import { cn } from '@/lib'
import {
  decisionForPermissionOption,
  formatAcpPermissionOptionLabel,
  isFileChangeArtifact,
  isRejectPermissionOption,
  partitionAcpApprovalOptions,
  resolveArtifactStatus,
  type ApprovalDecision,
  type SessionArtifact,
  type StepStatusTone,
} from '../state/artifacts'
import {
  buildInspectorNav,
  findSameTargetRevisions,
  type InspectorNavEntry,
} from '../state/inspector-nav'
import { createWorkbenchQuoteRef, type WorkbenchQuoteRef } from '../state/quote'

const revisionSuffixByStatus: Partial<Record<SessionArtifact['status'], string>> = {
  failed: '（失败）',
  rejected: '（已拒绝）',
  superseded: '（已取代）',
  interrupted: '（已中断）',
  waiting_approval: '（待审批）',
}

const statusDotKindByTone: Record<ReturnType<typeof resolveArtifactStatus>['tone'], StatusDotKind> =
  {
    active: 'active',
    danger: 'danger',
    success: 'ok',
    warning: 'warn',
    neutral: 'muted',
  }

const statusBadgeBorderByTone: Record<StepStatusTone, string> = {
  success: 'border-success/25',
  warning: 'border-warning-border',
  danger: 'border-destructive-border',
  active: 'border-info-border',
  neutral: 'border-border',
}

export function ArtifactStatusPill({ tone, label }: { tone: StepStatusTone; label: string }) {
  return (
    <StatusBadge
      tone={tone}
      compact
      className={cn(
        'h-5 shrink-0 rounded-full border px-2 text-[11px]',
        statusBadgeBorderByTone[tone],
      )}
    >
      {label}
    </StatusBadge>
  )
}

export function TurnMenuRadioItem({
  value,
  turnNumber,
  countLabel,
  prompt,
  hasPending,
  hasFailed,
}: {
  value: string
  turnNumber: number
  countLabel: string
  prompt?: string | undefined
  hasPending: boolean
  hasFailed: boolean
}) {
  return (
    <DropdownMenuRadioItem value={value} closeOnClick className="items-start gap-2 py-1.5 text-xs">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-1.5">
          <span className="font-medium text-foreground tabular-nums">第 {turnNumber} 轮</span>
          {hasPending ? (
            <StatusDot kind="warn" pulse />
          ) : hasFailed ? (
            <StatusDot kind="danger" />
          ) : null}
          <span className="ms-auto shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
            {countLabel}
          </span>
        </span>
        {prompt ? (
          <span className="truncate text-[11px] text-muted-foreground">{prompt}</span>
        ) : null}
      </span>
    </DropdownMenuRadioItem>
  )
}

export function DiffFileBarActions({
  canOpenSource,
  onOpenSource,
  diffPath,
  diffSnippet,
  quoteLabel,
  onQuote,
}: {
  canOpenSource: boolean
  onOpenSource: () => void
  diffPath?: string | undefined
  diffSnippet?: string | undefined
  quoteLabel: string
  onQuote?: ((ref: WorkbenchQuoteRef) => void) | undefined
}) {
  if (!canOpenSource && !(onQuote && diffPath && diffSnippet)) return null
  return (
    <div className="flex shrink-0 items-center gap-1">
      {canOpenSource ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="shrink-0 text-muted-foreground hover:text-foreground"
          aria-label="在文件视图打开完整源码"
          title="在文件视图打开完整源码"
          onClick={onOpenSource}
        >
          <FileCode2 aria-hidden="true" />
        </Button>
      ) : null}
      {onQuote && diffPath && diffSnippet ? (
        <Button
          variant="secondary"
          size="xs"
          className="h-6 shrink-0 gap-1 border border-border bg-secondary px-1.5 text-xs font-medium text-foreground hover:bg-selected @min-[420px]/workbench:px-2"
          aria-label={quoteLabel}
          title={quoteLabel}
          onClick={() =>
            onQuote(
              createWorkbenchQuoteRef({
                kind: 'diff',
                path: diffPath,
                snippet: diffSnippet,
              }),
            )
          }
        >
          <MessageSquareQuote className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden @min-[420px]/workbench:inline">引用</span>
        </Button>
      ) : null}
    </div>
  )
}

export function QuoteFailureButton({
  path,
  label,
  output,
  onQuote,
}: {
  path: string
  label: string
  output: string
  onQuote: (ref: WorkbenchQuoteRef) => void
}) {
  return (
    <Button
      variant="ghost"
      size="xs"
      className="h-6 shrink-0 border border-destructive-border bg-destructive-soft px-2 text-xs font-medium text-destructive-text hover:bg-destructive/15 hover:text-destructive-text"
      onClick={() =>
        onQuote(
          createWorkbenchQuoteRef({
            kind: 'output',
            path,
            label,
            snippet: output.split(/\r?\n/u).slice(-40).join('\n'),
          }),
        )
      }
    >
      将报错发给 AI
    </Button>
  )
}

export function EntryStatusDot({
  artifact,
  recovering,
}: {
  artifact: SessionArtifact
  recovering?: Run['status'] | undefined
}) {
  const status = resolveArtifactStatus(artifact, recovering)
  return (
    <StatusDot
      kind={statusDotKindByTone[status.tone]}
      pulse={Boolean(artifact.pending || artifact.status === 'applying')}
      data-tone={status.tone}
    />
  )
}

export function EntryKindIcon({ artifact }: { artifact: SessionArtifact }) {
  if (isFileChangeArtifact(artifact)) {
    return <FileActionIcon action={artifact.fileChangeKind} className="size-3.5 shrink-0" />
  }
  if (artifact.presentation === 'command') {
    return <ProcessCommandIcon className="size-3.5 shrink-0 text-muted-foreground" />
  }
  return <ProcessMcpIcon className="size-3.5 shrink-0 text-muted-foreground" />
}

function EntryMenuItem({
  entry,
  showTurn,
  recovering,
}: {
  entry: InspectorNavEntry
  showTurn: boolean
  recovering?: Run['status'] | undefined
}) {
  return (
    <DropdownMenuRadioItem
      value={entry.id}
      closeOnClick
      className="gap-1.5 py-1 text-xs"
      title={`${entry.detail} · 第 ${entry.turnNumber} 轮`}
    >
      <EntryStatusDot artifact={entry.artifact} recovering={recovering} />
      <EntryKindIcon artifact={entry.artifact} />
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        {entry.artifact.presentation === 'file_change' ? (
          <SmartPath path={entry.artifact.path} />
        ) : (
          <span className="min-w-0 truncate font-mono text-xs text-foreground">{entry.label}</span>
        )}
        {entry.revisionCount > 1 ? (
          <span className="shrink-0 rounded-sm bg-accent px-1 font-mono text-xs leading-4 text-muted-foreground tabular-nums">
            ×{entry.revisionCount}
          </span>
        ) : null}
      </span>
      {entry.diffStats ? (
        <DiffStatsBadges stats={entry.diffStats} truncated={Boolean(entry.diffTruncated)} />
      ) : null}
      {showTurn ? (
        <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
          #{entry.turnNumber}
        </span>
      ) : null}
    </DropdownMenuRadioItem>
  )
}

function ArtifactNavMenu({
  artifacts,
  selected,
  recovering,
  onSelectArtifact,
  triggerSlot = 'inspector-file-trigger',
  triggerLabel = '切换审阅项',
  triggerVariant = 'pill',
  singleUnitLabel = '文件',
}: {
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact
  recovering?: Run['status'] | undefined
  onSelectArtifact: (id: string) => void
  triggerSlot?: string
  triggerLabel?: string
  triggerVariant?: 'pill' | 'counter'
  singleUnitLabel?: string
}) {
  const nav = useMemo(() => buildInspectorNav(artifacts, selected), [artifacts, selected])
  const groups = [
    {
      key: 'files',
      label: `第 ${selected.turnNumber} 轮 · 文件变更 (${nav.currentTurnFiles.length})`,
      items: nav.currentTurnFiles,
      showTurn: false,
    },
    {
      key: 'tools',
      label: `第 ${selected.turnNumber} 轮 · 命令与工具 (${nav.currentTurnTools.length})`,
      items: nav.currentTurnTools,
      showTurn: false,
    },
    {
      key: 'other',
      label: `其他轮次记录 (${nav.otherTurnEntries.length})`,
      items: nav.otherTurnEntries,
      showTurn: true,
    },
  ].filter((group) => group.items.length > 0)
  const isCounter = triggerVariant === 'counter'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-slot={triggerSlot}
        aria-label={triggerLabel}
        title={
          isCounter
            ? `${triggerLabel}（当前：${nav.active.detail} · 第 ${nav.active.turnNumber} 轮）`
            : `${nav.active.detail} · 第 ${nav.active.turnNumber} 轮`
        }
        className={
          isCounter
            ? 'inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-transparent px-1.5 text-xs font-medium text-muted-foreground tabular-nums transition-colors duration-100 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-ring aria-expanded:border-input aria-expanded:bg-selected aria-expanded:text-foreground pointer-coarse:h-9'
            : 'flex min-h-7 max-w-full min-w-0 flex-1 items-center gap-1.5 rounded-md border border-transparent px-1.5 py-1 text-start text-xs text-foreground transition-colors duration-100 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-ring aria-expanded:border-input aria-expanded:bg-selected pointer-coarse:min-h-9'
        }
      >
        {isCounter ? (
          <>
            <List className="size-3.5 shrink-0" aria-hidden="true" />
            {nav.stepperEntries.length > 1 ? (
              <span data-slot="inspector-nav-counter" className="font-mono text-xs tabular-nums">
                {nav.stepperIndex + 1}/{nav.stepperEntries.length}
              </span>
            ) : (
              <span className="text-xs tabular-nums">1 {singleUnitLabel}</span>
            )}
          </>
        ) : (
          <>
            <EntryStatusDot artifact={selected} recovering={recovering} />
            <EntryKindIcon artifact={selected} />
            <span className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-foreground">
              {nav.active.label}
            </span>
            {nav.active.revisionCount > 1 ? (
              <span className="shrink-0 rounded-sm bg-accent px-1 font-mono text-xs leading-4 text-muted-foreground tabular-nums">
                ×{nav.active.revisionCount}
              </span>
            ) : null}
            <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
              #{selected.turnNumber}
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-[min(340px,calc(100vw-24px))] max-w-[min(340px,calc(100vw-24px))]"
      >
        <DropdownMenuRadioGroup
          value={nav.active.id}
          onValueChange={(next) => {
            if (next) onSelectArtifact(String(next))
          }}
        >
          {groups.map((group, index) => (
            <Fragment key={group.key}>
              {index > 0 ? <DropdownMenuSeparator /> : null}
              <DropdownMenuGroup>
                <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
                {group.items.map((entry) => (
                  <EntryMenuItem
                    key={entry.id}
                    entry={entry}
                    showTurn={group.showTurn}
                    recovering={recovering}
                  />
                ))}
              </DropdownMenuGroup>
            </Fragment>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ArtifactNavStepper({
  artifacts,
  selected,
  onSelectArtifact,
}: {
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact
  onSelectArtifact: (id: string) => void
}) {
  const nav = useMemo(() => buildInspectorNav(artifacts, selected), [artifacts, selected])
  if (nav.stepperEntries.length <= 1) return null
  const stepUnitLabel = nav.stepperScope === 'turn-files' ? '文件' : '审阅项'

  return (
    <div
      className="flex shrink-0 items-center gap-0.5"
      role="group"
      aria-label={`${stepUnitLabel}步进`}
    >
      <Button
        variant="ghost"
        size="icon-xs"
        className="h-7 w-6 text-muted-foreground hover:text-foreground"
        aria-label={`上一个${stepUnitLabel}`}
        title={`上一个${stepUnitLabel} ([)`}
        onClick={() => {
          if (nav.previousId) onSelectArtifact(nav.previousId)
        }}
      >
        <ChevronLeft className="size-3.5" aria-hidden="true" />
      </Button>
      <span
        data-slot="inspector-nav-counter"
        className="min-w-7 text-center font-mono text-xs text-muted-foreground tabular-nums"
      >
        {nav.stepperIndex + 1}/{nav.stepperEntries.length}
      </span>
      <Button
        variant="ghost"
        size="icon-xs"
        className="h-7 w-6 text-muted-foreground hover:text-foreground"
        aria-label={`下一个${stepUnitLabel}`}
        title={`下一个${stepUnitLabel} (])`}
        onClick={() => {
          if (nav.nextId) onSelectArtifact(nav.nextId)
        }}
      >
        <ChevronRight className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  )
}

export function ArtifactFilePager({
  artifacts,
  selected,
  recovering,
  onSelectArtifact,
  triggerSlot = 'inspector-file-trigger',
  triggerLabel = '切换审阅项',
  singleUnitLabel = '文件',
  stepLabel,
}: {
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact
  recovering?: Run['status'] | undefined
  onSelectArtifact: (id: string) => void
  triggerSlot?: string
  triggerLabel?: string
  singleUnitLabel?: string
  stepLabel?: string
}) {
  const nav = useMemo(() => buildInspectorNav(artifacts, selected), [artifacts, selected])
  const canStep = nav.stepperEntries.length > 1
  const stepUnitLabel = stepLabel ?? (nav.stepperScope === 'turn-files' ? '文件' : '审阅项')

  return (
    <div
      className="flex shrink-0 items-center gap-0.5"
      role="group"
      aria-label={`${stepUnitLabel}导航`}
    >
      {canStep ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="h-7 w-6 text-muted-foreground hover:text-foreground"
          aria-label={`上一个${stepUnitLabel}`}
          title={`上一个${stepUnitLabel} ([)`}
          onClick={() => {
            if (nav.previousId) onSelectArtifact(nav.previousId)
          }}
        >
          <ChevronLeft className="size-3.5" aria-hidden="true" />
        </Button>
      ) : null}
      <ArtifactNavMenu
        artifacts={artifacts}
        selected={selected}
        recovering={recovering}
        onSelectArtifact={onSelectArtifact}
        triggerSlot={triggerSlot}
        triggerLabel={triggerLabel}
        triggerVariant="counter"
        singleUnitLabel={singleUnitLabel}
      />
      {canStep ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="h-7 w-6 text-muted-foreground hover:text-foreground"
          aria-label={`下一个${stepUnitLabel}`}
          title={`下一个${stepUnitLabel} (])`}
          onClick={() => {
            if (nav.nextId) onSelectArtifact(nav.nextId)
          }}
        >
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  )
}

export function InspectorArtifactNav({
  artifacts,
  selected,
  recovering,
  onSelectArtifact,
  triggerSlot = 'inspector-file-trigger',
  triggerLabel = '切换审阅项',
}: {
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact
  recovering?: Run['status'] | undefined
  onSelectArtifact: (id: string) => void
  triggerSlot?: string
  triggerLabel?: string
}) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <ArtifactNavMenu
        artifacts={artifacts}
        selected={selected}
        recovering={recovering}
        onSelectArtifact={onSelectArtifact}
        triggerSlot={triggerSlot}
        triggerLabel={triggerLabel}
      />
      <ArtifactNavStepper
        artifacts={artifacts}
        selected={selected}
        onSelectArtifact={onSelectArtifact}
      />
    </div>
  )
}

export function ArtifactRevisionBar({
  artifacts,
  selected,
  onSelectArtifact,
  inline = false,
  className,
}: {
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact
  onSelectArtifact: (id: string) => void
  inline?: boolean | undefined
  className?: string | undefined
}) {
  const revisions = findSameTargetRevisions(artifacts, selected)
  if (revisions.length <= 1) return null

  const options = revisions.map((rev, revIndex) => {
    const revSuffix =
      revisionSuffixByStatus[rev.status] ??
      (rev.status === 'completed' && rev.presentation === 'command' ? '（通过）' : '')
    return {
      value: rev.id,
      label: `第 ${revIndex + 1} 次${revSuffix}`,
      ...(rev.summary ? { title: rev.summary } : {}),
    }
  })

  if (inline) {
    if (revisions.length > 3) {
      const activeIndex = Math.max(
        0,
        revisions.findIndex((rev) => rev.id === selected.id),
      )
      return (
        <>
          <span className="h-3.5 w-px shrink-0 bg-border" aria-hidden="true" />
          <DropdownMenu>
            <DropdownMenuTrigger
              data-slot="artifact-revision-trigger"
              aria-label="本轮同项记录"
              title={`本轮同项第 ${activeIndex + 1}/${revisions.length} 次记录`}
              className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border/80 bg-background px-2 text-xs font-medium text-foreground tabular-nums transition-colors duration-100 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-ring aria-expanded:border-input aria-expanded:bg-selected pointer-coarse:h-9',
                className,
              )}
            >
              <EntryStatusDot artifact={selected} />
              <span>
                第 {activeIndex + 1}/{revisions.length} 次
              </span>
              <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-[min(300px,calc(100vw-24px))] max-w-[min(300px,calc(100vw-24px))]"
            >
              <DropdownMenuGroup>
                <DropdownMenuLabel>本轮同项记录（共 {revisions.length} 次）</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={selected.id}
                  onValueChange={(next) => {
                    if (next) onSelectArtifact(String(next))
                  }}
                >
                  {revisions.map((rev, revIndex) => (
                    <DropdownMenuRadioItem
                      key={rev.id}
                      value={rev.id}
                      closeOnClick
                      className="items-start gap-2 py-1.5 text-xs"
                    >
                      <span className="inline-flex h-4 shrink-0 items-center">
                        <EntryStatusDot artifact={rev} />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="font-medium text-foreground">
                          {options[revIndex]!.label}
                        </span>
                        {rev.summary ? (
                          <span className="truncate text-[11px] text-muted-foreground">
                            {rev.summary}
                          </span>
                        ) : null}
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )
    }

    return (
      <>
        <span className="h-3.5 w-px shrink-0 bg-border" aria-hidden="true" />
        <SegmentedControl
          compact
          aria-label="本轮同项记录"
          options={options}
          value={selected.id}
          onChange={onSelectArtifact}
          className={cn('h-7 shrink-0 border border-border/80', className)}
        />
      </>
    )
  }

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <span className="text-xs text-muted-foreground">本轮同项记录：</span>
      <SegmentedControl
        compact
        aria-label="本轮同项记录"
        options={options}
        value={selected.id}
        onChange={onSelectArtifact}
        className="h-7 border border-border/80"
      />
    </div>
  )
}

export function CreateDirsNotice({
  dirs,
  pending,
  className,
}: {
  dirs: readonly string[] | undefined
  pending: boolean
  className?: string | undefined
}) {
  if (!dirs?.length) return null
  return (
    <p
      className={cn(
        'text-xs leading-5 text-muted-foreground wrap-anywhere [&_code]:font-mono [&_code]:text-xs [&_code]:text-foreground',
        className,
      )}
    >
      {pending ? '将新建目录：' : '新建目录：'}
      <ProjectPath path={dirs.at(-1)!} />
      {dirs.length > 1 ? `（共 ${dirs.length} 级）` : null}
    </p>
  )
}

export function TruncatedDiffBanner({
  pending,
  limitLabel = '16 KiB',
}: {
  pending: boolean
  limitLabel?: string
}) {
  return (
    <InlineBanner kind="warn" strip role="note" className="shrink-0 px-3.5">
      <ShieldAlert aria-hidden="true" />
      <span>
        {pending
          ? `补丁内容超过 ${limitLabel}，当前仅展示截断预览；批准后将按完整内容执行。`
          : `原补丁超过 ${limitLabel}，仅保留截断预览。`}
      </span>
    </InlineBanner>
  )
}

export function ApprovalActionButtons({
  approveLabel,
  acpOptions,
  decideApproval,
  compact = false,
  buttonClassName,
}: {
  approveLabel: string
  acpOptions?: readonly AcpPermissionOption[] | undefined
  decideApproval: ApprovalDecision
  compact?: boolean
  buttonClassName?: string | undefined
}) {
  const rejectClass = cn(
    buttonClassName,
    'text-muted-foreground hover:bg-destructive-soft hover:text-destructive-text',
  )
  if (!acpOptions?.length) {
    return (
      <>
        <Button
          variant="ghost"
          size="sm"
          className={rejectClass}
          disabled={!decideApproval}
          onClick={() => void decideApproval?.('reject')}
        >
          拒绝
        </Button>
        <Button
          size="sm"
          className={buttonClassName}
          disabled={!decideApproval}
          onClick={() => void decideApproval?.('approve')}
        >
          {approveLabel}
        </Button>
      </>
    )
  }

  const partition = partitionAcpApprovalOptions(acpOptions)
  const rejects = compact
    ? partition.primaryReject
      ? [partition.primaryReject]
      : []
    : acpOptions.filter(isRejectPermissionOption)
  const extraAllows = compact
    ? partition.secondaryApprove
      ? [partition.secondaryApprove]
      : []
    : acpOptions.filter(
        (option) =>
          !isRejectPermissionOption(option) &&
          option.optionId !== partition.primaryApprove?.optionId,
      )
  const overflow = compact ? partition.extraOptions : []
  const maxWidthClass = compact ? 'max-w-[140px]' : 'max-w-[180px]'

  return (
    <>
      {overflow.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={!decideApproval}
            render={
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  buttonClassName,
                  'text-muted-foreground hover:bg-foreground/7 hover:text-foreground',
                )}
                disabled={!decideApproval}
                aria-label="更多审批选项"
              />
            }
          >
            <span>更多</span>
            <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" sideOffset={6}>
            {overflow.map((option) => (
              <DropdownMenuItem
                key={option.optionId}
                disabled={!decideApproval}
                onClick={() =>
                  void decideApproval?.(decisionForPermissionOption(option), option.optionId)
                }
              >
                {formatAcpPermissionOptionLabel(option)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {rejects.length ? (
        rejects.map((option) => (
          <Button
            key={option.optionId}
            variant="ghost"
            size="sm"
            className={cn(rejectClass, maxWidthClass, 'truncate')}
            title={option.name}
            disabled={!decideApproval}
            onClick={() =>
              void decideApproval?.(decisionForPermissionOption(option), option.optionId)
            }
          >
            {formatAcpPermissionOptionLabel(option)}
          </Button>
        ))
      ) : (
        <Button
          variant="ghost"
          size="sm"
          className={rejectClass}
          disabled={!decideApproval}
          onClick={() => void decideApproval?.('reject')}
        >
          拒绝
        </Button>
      )}
      {extraAllows.map((option) => (
        <Button
          key={option.optionId}
          variant="outline"
          size="sm"
          className={cn(buttonClassName, maxWidthClass, 'truncate')}
          title={option.name}
          disabled={!decideApproval}
          onClick={() =>
            void decideApproval?.(decisionForPermissionOption(option), option.optionId)
          }
        >
          {formatAcpPermissionOptionLabel(option)}
        </Button>
      ))}
      {partition.primaryApprove ? (
        <Button
          size="sm"
          className={cn(buttonClassName, maxWidthClass, 'truncate')}
          title={partition.primaryApprove.name}
          disabled={!decideApproval}
          onClick={() => void decideApproval?.('approve', partition.primaryApprove!.optionId)}
        >
          {formatAcpPermissionOptionLabel(partition.primaryApprove)}
        </Button>
      ) : null}
    </>
  )
}

export function ArtifactApprovalFooter({
  hint,
  approveLabel,
  acpOptions,
  recovering,
  decideApproval,
}: {
  hint: string
  approveLabel: string
  acpOptions?: readonly AcpPermissionOption[] | undefined
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
}) {
  return (
    <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-background px-3.5 py-2.5 [&_[data-slot=button]]:pointer-coarse:min-h-9">
      <span className="text-xs text-muted-foreground">
        {recovering ? '正在重连… 审批已暂停' : hint}
      </span>
      <div className="ms-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
        <ApprovalActionButtons
          approveLabel={approveLabel}
          acpOptions={acpOptions}
          decideApproval={decideApproval}
        />
      </div>
    </footer>
  )
}
