import { Fragment, useMemo } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ShieldAlert } from 'lucide-react'
import type { AcpPermissionOption, Run } from '@/api'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  InlineBanner,
  StatusDot,
  ToggleGroup,
  ToggleGroupItem,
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
} from '../state/artifacts'
import { findSameTargetRevisions } from '../state/deliverables'
import { buildInspectorNav, type InspectorNavEntry } from '../state/inspector-nav'
import { ProjectPath } from './AgentActivity'
import {
  DiffStatsBadges,
  FileActionIcon,
  ProcessCommandIcon,
  ProcessMcpIcon,
  SmartPath,
} from './ProcessPrimitives'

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

function EntryStatusDot({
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

function EntryKindIcon({ artifact }: { artifact: SessionArtifact }) {
  if (isFileChangeArtifact(artifact)) {
    return <FileActionIcon action={artifact.fileChangeKind} className="size-3.5 shrink-0" />
  }
  if (artifact.kind === 'command') {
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

export function InspectorArtifactNav({
  artifacts,
  selected,
  recovering,
  onSelectArtifact,
  triggerSlot = 'inspector-file-trigger',
}: {
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact
  recovering?: Run['status'] | undefined
  onSelectArtifact: (id: string) => void
  triggerSlot?: string
}) {
  const nav = useMemo(() => buildInspectorNav(artifacts, selected), [artifacts, selected])
  const canStep = nav.stepperEntries.length > 1
  const stepUnitLabel = nav.stepperScope === 'turn-files' ? '文件' : '审阅项'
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

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger
          data-slot={triggerSlot}
          aria-label="切换审阅项"
          title={`${nav.active.detail} · 第 ${nav.active.turnNumber} 轮`}
          className="flex min-h-7 max-w-full min-w-0 flex-1 items-center gap-1.5 rounded-md border border-transparent px-1.5 py-1 text-start text-xs text-foreground transition-colors duration-100 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-ring aria-expanded:border-input aria-expanded:bg-selected pointer-coarse:min-h-9"
        >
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

      {canStep ? (
        <div
          className="flex shrink-0 items-center gap-0.5"
          role="group"
          aria-label={`${stepUnitLabel}步进`}
        >
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={`上一个${stepUnitLabel}`}
            title={`上一个${stepUnitLabel} ([)`}
            onClick={() => {
              if (nav.previousId) onSelectArtifact(nav.previousId)
            }}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <span
            data-slot="inspector-nav-counter"
            className="min-w-8 text-center font-mono text-xs text-muted-foreground tabular-nums"
          >
            {nav.stepperIndex + 1}/{nav.stepperEntries.length}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={`下一个${stepUnitLabel}`}
            title={`下一个${stepUnitLabel} (])`}
            onClick={() => {
              if (nav.nextId) onSelectArtifact(nav.nextId)
            }}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export function ArtifactRevisionBar({
  artifacts,
  selected,
  onSelectArtifact,
  className,
}: {
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact
  onSelectArtifact: (id: string) => void
  className?: string | undefined
}) {
  const revisions = findSameTargetRevisions(artifacts, selected)
  if (revisions.length <= 1) return null
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <span className="text-xs text-muted-foreground">本轮同项记录：</span>
      <ToggleGroup
        variant="outline"
        size="sm"
        spacing={1}
        aria-label="本轮同项记录"
        className="flex-wrap"
        value={[selected.id]}
        onValueChange={(next) => {
          if (next[0]) onSelectArtifact(next[0])
        }}
      >
        {revisions.map((rev, revIndex) => {
          const revSuffix =
            revisionSuffixByStatus[rev.status] ??
            (rev.status === 'completed' && rev.kind === 'command' ? '（通过）' : '')
          return (
            <ToggleGroupItem key={rev.id} value={rev.id}>
              第 {revIndex + 1} 次{revSuffix}
            </ToggleGroupItem>
          )
        })}
      </ToggleGroup>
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

export function TruncatedDiffBanner({ pending }: { pending: boolean }) {
  return (
    <InlineBanner kind="warn" strip role="note" className="shrink-0 px-3.5">
      <ShieldAlert aria-hidden="true" />
      <span>
        {pending
          ? '补丁内容超过 16 KiB，当前仅展示截断预览；批准后将按完整内容执行。'
          : '原补丁超过 16 KiB，仅保留截断预览。'}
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
