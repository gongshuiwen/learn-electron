import { useMemo, useState, type RefObject } from 'react'
import {
  CommandPalette,
  SidebarLayersIcon,
  SidebarSearchIcon,
  SidebarSunIcon,
  SidebarUserIcon,
  type CommandPaletteItem,
} from '@/components'
import { shortcutLabel } from '@/lib'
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

const sectionIcons = {
  models: SidebarLayersIcon,
  accounts: SidebarUserIcon,
  appearance: SidebarSunIcon,
} as const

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
    id: 'setting-thinking-models',
    title: '思考能力模型',
    section: 'models',
    view: 'advanced',
    keywords: '思考 推理 思考等级 reasoning thinking',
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

export function SettingsSearchButton({
  buttonRef,
  open,
  onToggle,
}: {
  buttonRef?: RefObject<HTMLButtonElement | null>
  open: boolean
  onToggle: () => void
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className="icon-button sidebar-search"
      aria-label="搜索设置"
      aria-expanded={open}
      aria-haspopup="dialog"
      title={`搜索设置 (${shortcutLabel('K')})`}
      onClick={onToggle}
    >
      <SidebarSearchIcon />
    </button>
  )
}

export function SettingsSearch({
  modelSettings,
  onSelect,
  onClose,
}: {
  modelSettings: boolean
  onSelect: (target: SettingSearchTarget) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const words = useMemo(
    () => query.normalize('NFKC').trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean),
    [query],
  )
  const items = useMemo<CommandPaletteItem[]>(
    () =>
      settings
        .filter(({ title, section, keywords }) => {
          if (!modelSettings && section !== 'appearance') return false
          if (!words.length) return true
          const text = (title + settingsLabels[section] + keywords)
            .toLocaleLowerCase()
            .replace(/\s+/gu, '')
          return words.every((word) => text.includes(word))
        })
        .map(({ id, title, section, view }) => {
          const Icon = sectionIcons[section]
          return {
            id,
            title,
            meta: settingsLabels[section],
            icon: <Icon aria-hidden="true" />,
            onSelect: () => onSelect({ id, section, view }),
          }
        }),
    [modelSettings, words, onSelect],
  )

  return (
    <CommandPalette
      label="设置搜索"
      inputLabel="搜索设置项"
      placeholder="搜索设置项…"
      clearLabel="清除设置搜索"
      listLabel="设置搜索结果"
      emptyMessage="没有匹配的设置项"
      query={query}
      onQueryChange={setQuery}
      items={items}
      onClose={onClose}
    />
  )
}
