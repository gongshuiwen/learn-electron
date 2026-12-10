import { ExternalLink } from 'lucide-react'
import {
  BrandMark,
  Button,
  buttonVariants,
  InlineStatus,
  SettingRow,
  SettingRows,
} from '@/components'
import type { DesktopSettingsControls } from './use-desktop-settings'

const HOMEPAGE_URL = 'https://github.com/gongshuiwen/ashore'
const ISSUES_URL = 'https://github.com/gongshuiwen/ashore/issues'

export function AboutSettings({ desktop }: { desktop: DesktopSettingsControls }) {
  return (
    <section className="grid gap-5" aria-labelledby="about-title">
      <h2 id="about-title" className="sr-only">
        关于
      </h2>

      <SettingRows>
        <div
          id="setting-version"
          tabIndex={-1}
          className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 max-[680px]:grid-cols-[minmax(0,1fr)] max-[680px]:gap-2"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark small className="size-[22px] text-primary-text" />
            <div className="grid min-w-0 gap-0.5">
              <span className="text-body leading-5 font-semibold text-foreground">Ashore</span>
              {desktop.available ? (
                <small className="font-mono text-xs leading-[1.45] text-muted-foreground tabular-nums">
                  {`版本 v${desktop.version}`}
                </small>
              ) : null}
            </div>
          </div>
          {desktop.available ? (
            <Button
              variant="outline"
              size="sm"
              disabled={desktop.busyAction === 'check-for-updates'}
              onClick={() => void desktop.runAction('check-for-updates')}
            >
              检查更新
            </Button>
          ) : (
            <span className="font-mono text-xs leading-[1.45] text-muted-foreground tabular-nums">
              {`版本 v${desktop.version}`}
            </span>
          )}
        </div>

        {desktop.available ? (
          <SettingRow
            id="setting-desktop-dirs"
            tabIndex={-1}
            label="应用目录"
            hint="打开本机配置或运行日志所在目录"
            control={
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={desktop.busyAction === 'open-config'}
                  onClick={() => void desktop.runAction('open-config')}
                >
                  配置目录
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={desktop.busyAction === 'open-logs'}
                  onClick={() => void desktop.runAction('open-logs')}
                >
                  日志目录
                </Button>
              </div>
            }
          />
        ) : null}

        <SettingRow
          id="setting-about"
          tabIndex={-1}
          label="项目主页"
          hint="查看使用说明与源码仓库"
          control={
            desktop.available ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void desktop.runAction('open-homepage')}
              >
                打开
                <ExternalLink
                  className="size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Button>
            ) : (
              <a
                className={buttonVariants({
                  variant: 'ghost',
                  size: 'sm',
                  className: 'hover:bg-accent active:bg-foreground/10',
                })}
                href={HOMEPAGE_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="项目主页"
              >
                打开
                <ExternalLink
                  className="size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </a>
            )
          }
        />

        <SettingRow
          id="setting-feedback"
          tabIndex={-1}
          label="问题反馈"
          hint="报告缺陷或提出改进建议"
          control={
            desktop.available ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void desktop.runAction('report-issue')}
              >
                反馈
                <ExternalLink
                  className="size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Button>
            ) : (
              <a
                className={buttonVariants({
                  variant: 'ghost',
                  size: 'sm',
                  className: 'hover:bg-accent active:bg-foreground/10',
                })}
                href={ISSUES_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="问题反馈"
              >
                反馈
                <ExternalLink
                  className="size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </a>
            )
          }
        />
      </SettingRows>

      {desktop.error ? <InlineStatus kind="error">{desktop.error}</InlineStatus> : null}
    </section>
  )
}
