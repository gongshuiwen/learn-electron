import { useLayoutEffect, useId, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { SearchField } from '@/components/ui/search-field'
import { useDetailsMenu } from '@/components/ui/use-details-menu'
import { settingsLabels, type SettingSearchTarget } from './routes'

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
    id: 'setting-theme',
    title: '主题预设',
    section: 'appearance',
    keywords: '主题 颜色 配色 云白 原版 雾白 青灰 纸白',
  },
  {
    id: 'setting-mode',
    title: '显示模式',
    section: 'appearance',
    keywords: '浅色 深色 夜间 暗色 跟随系统 亮色',
  },
  {
    id: 'setting-text-size',
    title: '对话字号',
    section: 'appearance',
    keywords: '字号 字体 大小 文字 字号缩放',
  },
  {
    id: 'setting-density',
    title: '消息密度',
    section: 'appearance',
    keywords: '密度 间距 行距 紧凑 舒适',
  },
  {
    id: 'setting-reset',
    title: '恢复默认',
    section: 'appearance',
    keywords: '重置 恢复外观 默认主题',
  },
]

export function SettingsSearch({
  modelSettings,
  onSelect,
}: {
  modelSettings: boolean
  onSelect: (target: SettingSearchTarget) => void
}) {
  const { open, close, detailsProps } = useDetailsMenu()
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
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

  useLayoutEffect(() => {
    if (open) input.current?.focus({ preventScroll: true })
  }, [open])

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
    <details
      {...detailsProps}
      className="settings-search"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          event.currentTarget.open = false
      }}
    >
      <summary
        className="icon-button sidebar-search"
        role="button"
        aria-label="搜索设置"
        aria-expanded={open}
        title="搜索设置"
        onClick={() => {
          if (!detailsProps.ref.current?.open) changeQuery('')
        }}
      >
        <Search aria-hidden="true" />
      </summary>
      {open ? (
        <div className="settings-search-panel">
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
        </div>
      ) : null}
    </details>
  )
}
