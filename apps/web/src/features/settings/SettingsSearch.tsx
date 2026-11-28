import { useCallback, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { Search } from 'lucide-react'
import { SearchField, useDismissableLayer } from '@/components'
import { settingsLabels, type SettingsSection } from './routes'

export type SettingSearchTarget = {
  id: string
  section: SettingsSection
  view?: 'directory' | 'models' | 'connection' | 'form' | 'advanced' | undefined
}

type SettingSearchResult = SettingSearchTarget & {
  title: string
  keywords: string
}

const settings: SettingSearchResult[] = [
  {
    id: 'setting-provider-directory',
    title: '提供商',
    section: 'models',
    view: 'directory',
    keywords: '供应商 服务商 API 添加提供商 网关 接入',
  },
  {
    id: 'setting-model-catalog',
    title: '可用模型',
    section: 'models',
    view: 'models',
    keywords: '模型目录 模型列表 获取模型 刷新模型',
  },
  {
    id: 'setting-model-default',
    title: '新对话默认模型',
    section: 'models',
    view: 'models',
    keywords: '设为默认 默认模型',
  },
  {
    id: 'setting-connection',
    title: '连接配置',
    section: 'models',
    view: 'connection',
    keywords: '测试连接 编辑连接',
  },
  {
    id: 'setting-connection-name',
    title: '实例名称',
    section: 'models',
    view: 'form',
    keywords: '名称 命名 显示名称 提供商名称',
  },
  {
    id: 'setting-base-url',
    title: 'API 地址',
    section: 'models',
    view: 'form',
    keywords: '接口地址 Base URL 网址 端点 endpoint',
  },
  {
    id: 'setting-api-key',
    title: 'API Key',
    section: 'models',
    view: 'form',
    keywords: '密钥 密匙 令牌 token 凭据',
  },
  {
    id: 'setting-protocol',
    title: '接口协议',
    section: 'models',
    view: 'form',
    keywords: '协议 接口格式 兼容 OpenAI Anthropic Google',
  },
  {
    id: 'setting-advanced',
    title: '高级设置',
    section: 'models',
    view: 'advanced',
    keywords: '高级配置',
  },
  {
    id: 'setting-headers',
    title: '自定义请求头',
    section: 'models',
    view: 'advanced',
    keywords: '请求头 HTTP headers 自定义请求标头',
  },
  {
    id: 'setting-chatgpt-account',
    title: 'ChatGPT 账户',
    section: 'accounts',
    keywords: '授权 重新授权 登录 退出 账号 添加账户',
  },
  {
    id: 'setting-mode',
    title: '显示模式',
    section: 'appearance',
    keywords: '浅色 深色 夜间 暗色 跟随系统 亮色',
  },
  {
    id: 'setting-reset',
    title: '恢复默认',
    section: 'appearance',
    keywords: '重置 恢复外观',
  },
]

export function SettingsSearch({
  modelSettings,
  onSelect,
}: {
  modelSettings: boolean
  onSelect: (target: SettingSearchTarget) => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null)
  const [panelStyle, setPanelStyle] = useState<CSSProperties | undefined>(undefined)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const words = query.normalize('NFKC').trim().toLocaleLowerCase().split(/\s+/u)
  const results = open
    ? settings.filter(({ title, section, keywords }) => {
        if (!modelSettings && section !== 'appearance') return false
        const text = (title + settingsLabels[section] + keywords)
          .toLocaleLowerCase()
          .replace(/\s+/gu, '')
        return words.every((word) => text.includes(word))
      })
    : []
  const current = results[index]
  const activeId = current ? `${listId}-${current.id}` : undefined

  const close = useCallback((restoreFocus = false) => {
    setOpen(false)
    setPortalHost(null)
    if (restoreFocus) trigger.current?.focus({ preventScroll: true })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    const updatePosition = () => {
      const button = trigger.current
      if (!button) return
      const rect = button.getBoundingClientRect()
      const width = Math.min(264, window.innerWidth - 24)
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
      const top = rect.bottom + 8
      const maxHeight = Math.max(120, Math.min(356, window.innerHeight - top - 8))
      setPanelStyle({ position: 'fixed', top, left, width, maxHeight })
    }
    updatePosition()
    input.current?.focus({ preventScroll: true })
    window.addEventListener('resize', updatePosition)
    return () => window.removeEventListener('resize', updatePosition)
  }, [open])

  const { onBlur: onPanelBlur } = useDismissableLayer({
    open,
    refs: [panel, trigger],
    onDismiss: (reason) => close(reason === 'escape'),
  })

  useLayoutEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  function changeQuery(value: string) {
    setQuery(value)
    setIndex(0)
  }

  function select({ id, section, view }: SettingSearchResult) {
    close()
    onSelect({ id, section, view })
  }

  return (
    <div className="settings-search">
      <button
        ref={trigger}
        type="button"
        className="icon-button sidebar-search"
        aria-label="搜索设置"
        aria-expanded={open}
        aria-haspopup="dialog"
        title="搜索设置"
        onClick={() => {
          if (open) close()
          else {
            changeQuery('')
            setPortalHost(trigger.current?.closest('dialog') ?? document.body)
            setOpen(true)
          }
        }}
      >
        <Search aria-hidden="true" />
      </button>
      {open && portalHost
        ? createPortal(
            <div
              ref={panel}
              className="settings-search-panel"
              style={panelStyle}
              role="dialog"
              aria-label="设置搜索"
              onBlur={onPanelBlur}
            >
              <SearchField
                ref={input}
                type="text"
                role="combobox"
                autoComplete="off"
                spellCheck={false}
                aria-label="搜索设置项"
                placeholder="搜索设置项"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={activeId}
                value={query}
                onChange={(event) => changeQuery(event.currentTarget.value)}
                clearLabel="清除设置搜索"
                onClear={
                  query
                    ? () => {
                        changeQuery('')
                        input.current?.focus()
                      }
                    : undefined
                }
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || !results.length) return
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    setIndex((value) =>
                      Math.max(
                        0,
                        Math.min(results.length - 1, value + (event.key === 'ArrowDown' ? 1 : -1)),
                      ),
                    )
                  } else if (event.key === 'Enter' && current) {
                    event.preventDefault()
                    select(current)
                  }
                }}
              />
              <div
                id={listId}
                className="settings-search-results"
                role="listbox"
                aria-label="设置搜索结果"
              >
                {results.map((result, position) => (
                  <button
                    key={result.id}
                    id={`${listId}-${result.id}`}
                    type="button"
                    role="option"
                    aria-selected={position === index}
                    tabIndex={-1}
                    onClick={() => select(result)}
                  >
                    <span>{result.title}</span>
                    <small>{settingsLabels[result.section]}</small>
                  </button>
                ))}
              </div>
              {!results.length ? <p role="status">没有匹配的设置项</p> : null}
            </div>,
            portalHost,
          )
        : null}
    </div>
  )
}
