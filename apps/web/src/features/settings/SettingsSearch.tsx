import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  getListProviderModelsQueryKey,
  useGetProviders,
  type ModelDefinition,
  type ProviderInstanceView,
} from '@/api'
import {
  CommandPalette,
  SidebarKeyboardIcon,
  SidebarLayersIcon,
  SidebarSlidersIcon,
  type CommandPaletteItem,
} from '@/components'
import { settingsLabels, type SettingsSection } from './routes'

export type SettingSearchTarget = {
  id: string
  section: SettingsSection
  view?: 'list' | 'source' | 'edit' | 'advanced' | 'add' | undefined
  instanceId?: string | undefined
  modelId?: string | undefined
}

type StaticSettingItem = SettingSearchTarget & {
  title: string
  keywords: string
}

const sectionIcons = {
  models: SidebarLayersIcon,
  general: SidebarSlidersIcon,
  shortcuts: SidebarKeyboardIcon,
} as const

const staticSettings: StaticSettingItem[] = [
  {
    id: 'setting-model-default',
    title: '新对话默认模型',
    section: 'models',
    view: 'list',
    keywords: '默认模型 设为默认 模型选择',
  },
  {
    id: 'setting-provider-directory',
    title: '模型来源',
    section: 'models',
    view: 'list',
    keywords: '供应商 服务商 提供商 ChatGPT 账户 账号 授权 API 网关 接入',
  },
  {
    id: 'setting-add-provider',
    title: '添加模型来源',
    section: 'models',
    view: 'add',
    keywords: '添加提供商 添加账户 连接 ChatGPT 新增 OpenAI Anthropic DeepSeek Ollama',
  },
  {
    id: 'setting-connection-name',
    title: '实例名称',
    section: 'models',
    view: 'edit',
    keywords: '名称 命名 显示名称 提供商名称 连接配置',
  },
  {
    id: 'setting-base-url',
    title: 'API 地址',
    section: 'models',
    view: 'edit',
    keywords: '接口地址 Base URL 网址 端点 endpoint',
  },
  {
    id: 'setting-api-key',
    title: 'API Key',
    section: 'models',
    view: 'edit',
    keywords: '密钥 密匙 令牌 token 凭据',
  },
  {
    id: 'setting-protocol',
    title: '接口协议',
    section: 'models',
    view: 'edit',
    keywords: '协议 接口格式 兼容 OpenAI Anthropic Google',
  },
  {
    id: 'setting-advanced',
    title: '高级设置',
    section: 'models',
    view: 'advanced',
    keywords: '高级配置 长度规格 兼容选项',
  },
  {
    id: 'setting-headers',
    title: '自定义请求头',
    section: 'models',
    view: 'advanced',
    keywords: '请求头 HTTP headers 自定义请求标头',
  },
  {
    id: 'setting-mode',
    title: '显示模式',
    section: 'general',
    keywords: '外观 浅色 深色 夜间 暗色 跟随系统 亮色 主题',
  },
  {
    id: 'setting-reset',
    title: '恢复默认外观',
    section: 'general',
    keywords: '重置 恢复外观 恢复默认',
  },
  {
    id: 'setting-shortcuts',
    title: '快捷键',
    section: 'shortcuts',
    keywords: '键盘 快捷方式 Ctrl Cmd Esc',
  },
]

function matchesWords(words: readonly string[], text: string): boolean {
  if (!words.length) return true
  const normalized = text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu, '')
  return words.every((word) => normalized.includes(word))
}

const emptyInstances: readonly ProviderInstanceView[] = []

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
  const queryClient = useQueryClient()
  const providers = useGetProviders({ query: { enabled: modelSettings } })
  const instances = providers.data?.instances ?? emptyInstances

  const words = useMemo(
    () => query.normalize('NFKC').trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean),
    [query],
  )

  const items = useMemo<CommandPaletteItem[]>(() => {
    const results: CommandPaletteItem[] = []

    for (const item of staticSettings) {
      if (!modelSettings && item.section === 'models') continue
      if (!matchesWords(words, item.title + settingsLabels[item.section] + item.keywords)) continue
      const Icon = sectionIcons[item.section]
      results.push({
        id: item.id,
        title: item.title,
        group: '设置项',
        meta: settingsLabels[item.section],
        icon: <Icon aria-hidden="true" />,
        onSelect: () =>
          onSelect({
            id: item.id,
            section: item.section,
            view: item.view,
          }),
      })
    }

    if (modelSettings) {
      for (const instance of instances) {
        const subtitle = instance.kind === 'endpoint' ? instance.baseUrl : 'ChatGPT'
        if (matchesWords(words, instance.name + subtitle + '模型来源')) {
          results.push({
            id: `source-${instance.id}`,
            title: instance.name,
            group: '模型来源',
            meta: instance.kind === 'chatgpt' ? 'ChatGPT 订阅' : 'API 端点',
            icon: <SidebarLayersIcon aria-hidden="true" />,
            onSelect: () =>
              onSelect({
                id: 'setting-model-catalog',
                section: 'models',
                view: 'source',
                instanceId: instance.id,
              }),
          })
        }

        if (words.length) {
          const models =
            instance.kind === 'endpoint'
              ? instance.models
              : (queryClient.getQueryData<ModelDefinition[]>(
                  getListProviderModelsQueryKey(instance.id),
                ) ?? [])
          for (const model of models) {
            if (!matchesWords(words, model.name + model.id + instance.name)) continue
            results.push({
              id: `model-${instance.id}-${model.id}`,
              title: model.name,
              group: '可用模型',
              meta: instance.name,
              icon: <SidebarLayersIcon aria-hidden="true" />,
              onSelect: () =>
                onSelect({
                  id: 'setting-model-catalog',
                  section: 'models',
                  view: 'source',
                  instanceId: instance.id,
                  modelId: model.id,
                }),
            })
          }
        }
      }
    }

    return results
  }, [modelSettings, instances, queryClient, words, onSelect])

  return (
    <CommandPalette
      label="设置搜索"
      inputLabel="搜索设置项"
      placeholder="搜索设置项、来源或模型 ID…"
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
