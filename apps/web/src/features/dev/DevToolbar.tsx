import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import {
  Check,
  ChevronDown,
  Copy,
  FolderOpen,
  ListPlus,
  Play,
  RotateCcw,
  TerminalSquare,
  Trash2,
} from 'lucide-react'
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
  Separator,
  ShortcutCaps,
  StatusDot,
  Switch,
} from '@/components'
import {
  cn,
  isShiftedPrimaryShortcut,
  shortcutKeys,
  type ThemeContrast,
  type ThemeMode,
  type ThemeSource,
} from '@/lib'
import { platform, type DesktopMenuAction } from '@/platform'
import { useDevGitInfo, type DevGitInfo } from './git-info'
import {
  clearFrontendPreferenceCache,
  setDevLatencyMs,
  setDevLayoutXray,
  setDevNextFault,
  setDevPopoverOpen,
  useDevToolsState,
  type DemoScenarioId,
  type DevFaultKind,
  type DevLatencyMs,
} from './state'
import './dev-tools.css'

export interface DevToolbarAppearance {
  readonly mode: ThemeSource
  readonly activeMode: ThemeMode
  readonly contrast: ThemeContrast
  changeMode: (next: ThemeSource) => void
  changeContrast: (next: ThemeContrast) => void
}

export interface DevToolbarDesktop {
  readonly available: boolean
  readonly zoomPercent: number
  readonly busyAction: DesktopMenuAction | null
  runAction: (action: DesktopMenuAction) => Promise<void>
}

export interface DevToolbarProps {
  appearance: DevToolbarAppearance
  desktop: DevToolbarDesktop
  engine?: 'pi' | 'mock' | undefined
  selectedConversationId: string | null
  gitInfoOverride?: DevGitInfo | null | undefined
  onToggleDemo: (enabled: boolean) => void
  onSelectScenario: (scenario: DemoScenarioId) => void
  onResetDemo: () => void
  onTriggerStream: (conversationId: string | null) => void
  onSeedBatch: () => void
  onClearLocalCache?: (() => void) | undefined
}

const devPanelShortcut = shortcutKeys.primary('D', true)
const SCENARIOS: readonly {
  readonly id: DemoScenarioId
  readonly title: string
  readonly hint: string
}[] = [
  { id: 'workbench', title: '全量工作台', hint: '工具 · 富文本 · 附件' },
  { id: 'approval', title: '流式与待审批', hint: '文件 Diff · 命令审批' },
  { id: 'recovery', title: '模型异常引导', hint: '凭据失效 · 中断回复' },
  { id: 'empty', title: '全新空态', hint: '0 项目 · 欢迎页' },
]
const LATENCY_OPTIONS = [
  { value: '0', label: '0ms' },
  { value: '400', label: '400ms' },
  { value: '1500', label: '1.5s' },
] as const

const ACTIVE_TONE_CLASS = {
  selected: 'border-input bg-selected text-foreground',
  warning: 'border-warning-border bg-warning-soft text-warning-text',
  info: 'border-info-border bg-info-soft text-info',
} as const

function InfoRow({
  label,
  value,
  title,
  tabular,
}: {
  label: string
  value: string
  title?: string
  tabular?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span
        className={cn('min-w-0 truncate font-mono text-foreground', tabular && 'tabular-nums')}
        title={title}
      >
        {value}
      </span>
    </div>
  )
}

function ToggleChip({
  active,
  tone = 'selected',
  className,
  onClick,
  children,
}: {
  active: boolean
  tone?: keyof typeof ACTIVE_TONE_CLASS
  className?: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'rounded-lg border px-2.5 py-1.5 text-xs transition-colors duration-100',
        active
          ? ACTIVE_TONE_CLASS[tone]
          : 'border-border bg-muted text-muted-foreground hover:bg-accent hover:text-foreground',
        className,
      )}
    >
      {children}
    </button>
  )
}

export function DevToolbar({
  appearance,
  desktop,
  engine,
  selectedConversationId,
  gitInfoOverride,
  onToggleDemo,
  onSelectScenario,
  onResetDemo,
  onTriggerStream,
  onSeedBatch,
  onClearLocalCache,
}: DevToolbarProps) {
  const state = useDevToolsState()
  const detectedGit = useDevGitInfo()
  const gitInfo = gitInfoOverride !== undefined ? gitInfoOverride : detectedGit
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  )
  const [copied, setCopied] = useState(false)

  const handleGlobalKeydown = useEffectEvent((event: KeyboardEvent) => {
    if (!isShiftedPrimaryShortcut(event, 'd')) return
    event.preventDefault()
    setDevPopoverOpen(!state.popoverOpen)
  })

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    window.addEventListener('keydown', handleGlobalKeydown)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('keydown', handleGlobalKeydown)
    }
  }, [])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  const branchLabel = gitInfo?.branch ?? 'local'
  const hasOverride = state.demoEnabled || state.latencyMs > 0 || state.nextFault !== null
  const modeLabel = state.demoEnabled ? 'DEMO' : hasOverride ? 'DEV*' : 'DEV'
  const runtimeLabel =
    platform.kind === 'desktop'
      ? `Electron · ${platform.desktopPlatform === 'darwin' ? 'inset' : 'overlay'}`
      : 'Web · Vite'
  const dataSourceLabel = state.demoEnabled
    ? `演示数据 (${state.scenario})`
    : `真实后端 (${engine ?? 'connecting'})`

  const toggleFault = (kind: DevFaultKind) =>
    setDevNextFault(state.nextFault === kind ? null : kind)

  function copyDiagnostics(): void {
    const text = [
      'Ashore Dev Diagnostics',
      `Mode: ${state.demoEnabled ? 'DEMO' : 'DEV'}`,
      `Branch: ${branchLabel}${gitInfo?.commit ? ` (${gitInfo.commit})` : ''}`,
      ...(gitInfo
        ? [`Worktree: ${gitInfo.worktree}${gitInfo.isWorktree ? ' (worktree)' : ''}`]
        : []),
      `Runtime: ${runtimeLabel} · ${viewportWidth}px · ${desktop.zoomPercent}%`,
      `DataSource: ${dataSourceLabel}`,
      `Theme: ${appearance.activeMode} (${appearance.mode}) · ${appearance.contrast}`,
      `Overrides: latency=${state.latencyMs}ms, fault=${state.nextFault ?? 'none'}, xray=${String(state.layoutXray)}`,
    ].join('\n')
    void platform.copyText(text).then(
      () => setCopied(true),
      () => {},
    )
  }

  return (
    <Popover open={state.popoverOpen} onOpenChange={setDevPopoverOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            data-slot="dev-badge-trigger"
            data-tone={hasOverride ? 'warning' : 'neutral'}
            aria-label={`开发调试工具，当前${state.demoEnabled ? '演示数据模式' : '开发模式'}，分支 ${branchLabel}`}
            title={`${state.demoEnabled ? '演示数据模式' : '开发模式'} · 分支 ${branchLabel} (${devPanelShortcut.label})`}
            className={cn(
              'inline-flex h-6 max-w-[176px] shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs leading-none transition-colors duration-100',
              hasOverride
                ? 'border-warning-border bg-warning-soft text-warning-text hover:border-warning'
                : 'border-border bg-accent text-muted-foreground hover:border-input hover:bg-selected hover:text-foreground aria-expanded:border-input aria-expanded:bg-selected aria-expanded:text-foreground',
            )}
          />
        }
      >
        <StatusDot kind={hasOverride ? 'warn' : 'ok'} />
        <span data-slot="dev-badge-mode" className="shrink-0 font-semibold tracking-tight">
          {modeLabel}
        </span>
        <span data-slot="dev-badge-sep" className="shrink-0 opacity-45" aria-hidden="true">
          ·
        </span>
        <span data-slot="dev-badge-branch" className="min-w-0 truncate font-mono">
          {branchLabel}
        </span>
        <ChevronDown strokeWidth={1.8} className="size-3 shrink-0 opacity-65" aria-hidden="true" />
      </PopoverTrigger>

      <PopoverContent
        role="dialog"
        aria-label="开发者调试面板"
        data-slot="dev-popover"
        align="start"
        side="bottom"
        sideOffset={6}
        className="thin-scroll max-h-[min(78dvh,580px)] w-[348px] max-w-[calc(100vw-24px)] overflow-y-auto p-3"
      >
        <div className="space-y-3 text-xs">
          <section className="space-y-2" aria-label="开发环境信息">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="font-semibold text-foreground">开发调试</span>
                <ShortcutCaps shortcut={devPanelShortcut} aria-hidden />
              </div>
              <Button
                variant="ghost"
                size="xs"
                className="text-muted-foreground hover:text-foreground"
                onClick={copyDiagnostics}
              >
                {copied ? (
                  <Check className="text-success" aria-hidden="true" />
                ) : (
                  <Copy aria-hidden="true" />
                )}
                <span>{copied ? '已复制' : '复制诊断'}</span>
              </Button>
            </div>
            <div className="space-y-1.5 rounded-lg border border-border bg-muted px-2.5 py-2">
              <InfoRow
                label="分支 / 提交"
                value={`${branchLabel}${gitInfo?.commit ? ` · ${gitInfo.commit}` : ''}`}
                title={gitInfo ? `${gitInfo.branch} @ ${gitInfo.worktree}` : branchLabel}
              />
              <InfoRow label="运行环境" value={`${runtimeLabel} · ${viewportWidth}px`} tabular />
              <InfoRow label="数据通道" value={dataSourceLabel} />
            </div>
          </section>

          <Separator />

          <section className="space-y-2.5" aria-label="演示数据控制">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <label htmlFor="dev-demo-switch" className="block font-medium text-foreground">
                  启用演示数据（内存隔离）
                </label>
                <p className="text-xs leading-snug text-muted-foreground">
                  拦截 API 与 SSE，不写入本地 SQLite 与模型凭据
                </p>
              </div>
              <Switch
                id="dev-demo-switch"
                size="sm"
                checked={state.demoEnabled}
                aria-label="启用演示数据"
                onCheckedChange={(checked) => onToggleDemo(Boolean(checked))}
              />
            </div>

            <div
              className={cn(
                'space-y-2 transition-opacity duration-100',
                !state.demoEnabled && 'opacity-50',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-muted-foreground">预设场景</span>
                <button
                  type="button"
                  disabled={!state.demoEnabled}
                  className="text-xs text-primary-text underline underline-offset-2 disabled:opacity-50"
                  onClick={onResetDemo}
                >
                  重置演示状态
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="演示场景预设">
                {SCENARIOS.map((item) => (
                  <ToggleChip
                    key={item.id}
                    active={state.demoEnabled && state.scenario === item.id}
                    className="min-w-0 px-2 text-left"
                    onClick={() => onSelectScenario(item.id)}
                  >
                    <div className="truncate font-medium text-foreground">{item.title}</div>
                    <div className="truncate text-xs text-muted-foreground">{item.hint}</div>
                  </ToggleChip>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 text-xs"
                  disabled={!state.demoEnabled}
                  onClick={() => onTriggerStream(selectedConversationId)}
                >
                  <Play className="size-3 shrink-0" aria-hidden="true" />
                  <span>模拟流式回复</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 text-xs"
                  disabled={!state.demoEnabled}
                  onClick={onSeedBatch}
                >
                  <ListPlus className="size-3 shrink-0" aria-hidden="true" />
                  <span>生成 30 条对话</span>
                </Button>
              </div>
            </div>
          </section>

          <Separator />

          <section className="space-y-2" aria-label="网络与故障模拟">
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 font-medium text-foreground">人工延迟</span>
              <SegmentedControl
                compact
                aria-label="人工响应延迟"
                value={String(state.latencyMs) as '0' | '400' | '1500'}
                options={LATENCY_OPTIONS}
                onChange={(next) => setDevLatencyMs(Number(next) as DevLatencyMs)}
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 font-medium text-foreground">单次故障注入</span>
              <div className="flex items-center gap-1.5">
                <ToggleChip
                  active={state.nextFault === '503'}
                  tone="warning"
                  className="h-6 rounded-md px-2 py-0"
                  onClick={() => toggleFault('503')}
                >
                  模拟 503
                </ToggleChip>
                <ToggleChip
                  active={state.nextFault === 'sse_disconnect'}
                  tone="warning"
                  className="h-6 rounded-md px-2 py-0"
                  onClick={() => toggleFault('sse_disconnect')}
                >
                  SSE 断流
                </ToggleChip>
              </div>
            </div>
            {state.nextFault ? (
              <p className="text-xs text-warning-text" role="status">
                {state.nextFault === '503'
                  ? '已武装：下一次 API 请求将返回 503，触发后自动归零。'
                  : '已武装：下一次 SSE 事件流连接将模拟断流重连，触发后自动归零。'}
              </p>
            ) : null}
          </section>

          <Separator />

          <section className="space-y-2" aria-label="视觉与快捷工具">
            <span className="block font-medium text-muted-foreground">视觉与布局巡检</span>
            <div className="grid grid-cols-2 gap-1.5">
              <ToggleChip
                active={appearance.activeMode === 'dark'}
                className="flex items-center justify-between"
                onClick={() =>
                  appearance.changeMode(appearance.activeMode === 'dark' ? 'light' : 'dark')
                }
              >
                <span>深色模式</span>
                <span className="font-mono opacity-75">
                  {appearance.activeMode === 'dark' ? '开' : '关'}
                </span>
              </ToggleChip>
              <ToggleChip
                active={appearance.contrast === 'strong'}
                className="flex items-center justify-between"
                onClick={() =>
                  appearance.changeContrast(appearance.contrast === 'strong' ? 'default' : 'strong')
                }
              >
                <span>增强对比度</span>
                <span className="font-mono opacity-75">
                  {appearance.contrast === 'strong' ? '增强' : '标准'}
                </span>
              </ToggleChip>
              <ToggleChip
                active={state.layoutXray}
                tone="info"
                className="col-span-2 flex items-center justify-between"
                onClick={() => setDevLayoutXray(!state.layoutXray)}
              >
                <span>布局边界透视（顶栏 / no-drag / 阅读区）</span>
                <span className="font-mono opacity-80">{state.layoutXray ? '开' : '关'}</span>
              </ToggleChip>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {desktop.available ? (
                <>
                  <Button
                    variant="outline"
                    size="xs"
                    className="h-7 flex-1"
                    disabled={desktop.busyAction === 'toggle-dev-tools'}
                    onClick={() => void desktop.runAction('toggle-dev-tools')}
                  >
                    <TerminalSquare aria-hidden="true" />
                    <span>DevTools</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    className="h-7 flex-1"
                    disabled={desktop.busyAction === 'open-logs'}
                    onClick={() => void desktop.runAction('open-logs')}
                  >
                    <FolderOpen aria-hidden="true" />
                    <span>日志目录</span>
                  </Button>
                </>
              ) : (
                <Button
                  variant="outline"
                  size="xs"
                  className="h-7 flex-1"
                  onClick={() => window.location.reload()}
                >
                  <RotateCcw aria-hidden="true" />
                  <span>刷新页面</span>
                </Button>
              )}
              <Button
                variant="outline"
                size="xs"
                className="h-7 flex-1 border-destructive-border bg-destructive-soft text-destructive-text hover:bg-destructive-soft"
                onClick={() => {
                  clearFrontendPreferenceCache()
                  if (onClearLocalCache) onClearLocalCache()
                  else window.location.reload()
                }}
              >
                <Trash2 aria-hidden="true" />
                <span>清偏好缓存</span>
              </Button>
            </div>
          </section>
        </div>
      </PopoverContent>
    </Popover>
  )
}
