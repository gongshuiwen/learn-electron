import { ExternalLink } from 'lucide-react'
import { BrandMark, Button, buttonVariants, InlineStatus, SettingRow } from '@/components'
import type { DesktopSettingsControls } from './use-desktop-settings'

const HOMEPAGE_URL = 'https://github.com/gongshuiwen/ashore'
const ISSUES_URL = 'https://github.com/gongshuiwen/ashore/issues'

export function AboutSettings({ desktop }: { desktop: DesktopSettingsControls }) {
  return (
    <section className="about-settings" aria-labelledby="about-title">
      <h2 id="about-title" className="sr-only">
        关于
      </h2>

      <div className="ui-setting-rows">
        <div id="setting-version" tabIndex={-1} className="ui-setting-row about-version-row">
          <div className="about-identity">
            <BrandMark small />
            <div className="ui-setting-row-info">
              <span className="about-brand-name">Ashore</span>
              {desktop.available ? (
                <small className="ui-setting-row-hint settings-version-mono">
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
            <span className="ui-setting-row-hint settings-version-mono">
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
              <div className="settings-row-actions">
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
                <ExternalLink className="settings-ext-icon" aria-hidden="true" />
              </Button>
            ) : (
              <a
                className={buttonVariants({
                  variant: 'ghost',
                  size: 'sm',
                  className: 'hover:bg-accent active:bg-active-surface',
                })}
                href={HOMEPAGE_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="项目主页"
              >
                打开
                <ExternalLink className="settings-ext-icon" aria-hidden="true" />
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
                <ExternalLink className="settings-ext-icon" aria-hidden="true" />
              </Button>
            ) : (
              <a
                className={buttonVariants({
                  variant: 'ghost',
                  size: 'sm',
                  className: 'hover:bg-accent active:bg-active-surface',
                })}
                href={ISSUES_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="问题反馈"
              >
                反馈
                <ExternalLink className="settings-ext-icon" aria-hidden="true" />
              </a>
            )
          }
        />
      </div>

      {desktop.error ? <InlineStatus kind="error">{desktop.error}</InlineStatus> : null}
    </section>
  )
}
