import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  getListProviderModelsQueryKey,
  useGetAcpAgents,
  useGetMcpServers,
  useGetProviders,
  type AcpAgentView,
  type McpServerView,
  type ModelDefinition,
  type ProviderInstanceView,
} from '@/api'
import {
  CommandPalette,
  SidebarAcpIcon,
  SidebarInfoIcon,
  SidebarKeyboardIcon,
  SidebarLayersIcon,
  SidebarMcpIcon,
  SidebarSlidersIcon,
  type CommandPaletteItem,
} from '@/components'
import { acpPresetMeta, formatAcpCommand } from '@/features/acp'
import { formatMcpTransportTarget } from '@/features/mcp'
import { settingsLabels, type SettingsSection } from './routes'

export type SettingSearchTarget = {
  id: string
  section: SettingsSection
  view?: 'list' | 'source' | 'detail' | 'edit' | 'advanced' | 'add' | undefined
  instanceId?: string | undefined
  modelId?: string | undefined
  mcpServerId?: string | undefined
  mcpToolName?: string | undefined
  acpProfileId?: string | undefined
}

type StaticSettingItem = SettingSearchTarget & {
  title: string
  keywords: string
  desktopOnly?: 'any' | 'launchAtLogin' | 'wakeShortcut' | undefined
}

const sectionIcons = {
  models: SidebarLayersIcon,
  mcp: SidebarMcpIcon,
  acp: SidebarAcpIcon,
  general: SidebarSlidersIcon,
  shortcuts: SidebarKeyboardIcon,
  about: SidebarInfoIcon,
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
    id: 'setting-mcp-directory',
    title: 'MCP 服务器',
    section: 'mcp',
    view: 'list',
    keywords: 'MCP 工具 外部服务 stdio http Streamable 扩展 插件',
  },
  {
    id: 'setting-add-mcp',
    title: '添加 MCP 服务器',
    section: 'mcp',
    view: 'add',
    keywords: '添加 MCP 新增服务器 stdio http npx uvx',
  },
  {
    id: 'setting-acp-directory',
    title: 'ACP 代理',
    section: 'acp',
    view: 'list',
    keywords: 'ACP 外部代理 Antigravity agy Codex cli 本地代理',
  },
  {
    id: 'setting-add-acp',
    title: '添加 ACP 代理',
    section: 'acp',
    view: 'add',
    keywords: '添加 ACP 新增代理 Antigravity agy Codex npx pnpm dlx',
  },
  {
    id: 'setting-mode',
    title: '显示模式',
    section: 'general',
    keywords: '外观 颜色模式 浅色 深色 夜间 暗色 跟随系统 亮色 主题',
  },
  {
    id: 'setting-contrast',
    title: '对比度',
    section: 'general',
    keywords: '外观 标准 增强 边框 清晰度 contrast default strong',
  },
  {
    id: 'setting-light-theme',
    title: '浅色主题',
    section: 'general',
    keywords:
      '外观 配色 默认极简 矿石海松青 Antigravity Notion Claude OLED 背景 前景 强调色 自定义',
  },
  {
    id: 'setting-dark-theme',
    title: '深色主题',
    section: 'general',
    keywords:
      '外观 配色 默认极简 矿石海松青 Antigravity Notion Claude OLED 背景 前景 强调色 自定义',
  },
  {
    id: 'setting-reset',
    title: '恢复默认外观',
    section: 'general',
    keywords: '重置 恢复外观 恢复默认 复制 JSON WCAG AA',
  },
  {
    id: 'setting-launch-at-login',
    title: '开机启动',
    section: 'general',
    keywords: '开机自启 自启动 登录启动 桌面',
    desktopOnly: 'launchAtLogin',
  },
  {
    id: 'setting-desktop-dirs',
    title: '应用目录',
    section: 'about',
    keywords: '打开日志目录 打开配置目录 日志 配置目录 数据目录 桌面',
    desktopOnly: 'any',
  },
  {
    id: 'setting-version',
    title: '版本与更新',
    section: 'about',
    keywords: '版本 版本号 关于',
  },
  {
    id: 'setting-about',
    title: '项目主页',
    section: 'about',
    keywords: '关于 源码 仓库 github 文档',
  },
  {
    id: 'setting-feedback',
    title: '问题反馈',
    section: 'about',
    keywords: '关于 反馈 缺陷 建议 issues 帮助',
  },
  {
    id: 'setting-shortcuts',
    title: '快捷键',
    section: 'shortcuts',
    keywords: '键盘 快捷方式 Ctrl Cmd Esc',
  },
  {
    id: 'setting-wake-shortcut',
    title: '全局唤起窗口',
    section: 'shortcuts',
    keywords: '全局快捷键 唤起 窗口 Ctrl+Alt+E',
    desktopOnly: 'wakeShortcut',
  },
]

function matchesWords(words: readonly string[], text: string): boolean {
  if (!words.length) return true
  const normalized = text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu, '')
  return words.every((word) => normalized.includes(word))
}

const emptyInstances: readonly ProviderInstanceView[] = []
const emptyMcpServers: readonly McpServerView[] = []
const emptyAcpProfiles: readonly AcpAgentView[] = []

export function SettingsSearch({
  modelSettings,
  mcpSettings = false,
  acpSettings = false,
  desktopAvailable = false,
  launchAtLoginAvailable = false,
  wakeShortcutAvailable = false,
  onSelect,
  onClose,
}: {
  modelSettings: boolean
  mcpSettings?: boolean
  acpSettings?: boolean
  desktopAvailable?: boolean
  launchAtLoginAvailable?: boolean
  wakeShortcutAvailable?: boolean
  onSelect: (target: SettingSearchTarget) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const queryClient = useQueryClient()
  const providers = useGetProviders({ query: { enabled: modelSettings } })
  const mcpQuery = useGetMcpServers({ query: { enabled: mcpSettings } })
  const acpQuery = useGetAcpAgents({ query: { enabled: acpSettings } })
  const instances = providers.data?.instances ?? emptyInstances
  const mcpServers = mcpQuery.data?.servers ?? emptyMcpServers
  const acpProfiles = acpQuery.data?.profiles ?? emptyAcpProfiles

  const words = useMemo(
    () => query.normalize('NFKC').trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean),
    [query],
  )

  const items = useMemo<CommandPaletteItem[]>(() => {
    const results: CommandPaletteItem[] = []

    for (const item of staticSettings) {
      if (!modelSettings && item.section === 'models') continue
      if (!mcpSettings && item.section === 'mcp') continue
      if (!acpSettings && item.section === 'acp') continue
      if (item.desktopOnly === 'any' && !desktopAvailable) continue
      if (item.desktopOnly === 'launchAtLogin' && !launchAtLoginAvailable) continue
      if (item.desktopOnly === 'wakeShortcut' && !wakeShortcutAvailable) continue
      const title = item.id === 'setting-version' && !desktopAvailable ? '版本' : item.title
      const extraKeywords =
        item.id === 'setting-version' && desktopAvailable ? '检查更新 升级 应用更新' : ''
      if (
        !matchesWords(words, title + settingsLabels[item.section] + item.keywords + extraKeywords)
      )
        continue
      const Icon = sectionIcons[item.section]
      results.push({
        id: item.id,
        title,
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

    if (mcpSettings) {
      for (const server of mcpServers) {
        const target = formatMcpTransportTarget(server)
        if (matchesWords(words, server.name + target + (server.description ?? '') + 'MCP 服务器')) {
          results.push({
            id: `mcp-server-${server.id}`,
            title: server.name,
            group: 'MCP 服务器',
            meta: server.transport.type === 'stdio' ? 'Stdio' : 'HTTP',
            icon: <SidebarMcpIcon aria-hidden="true" />,
            onSelect: () =>
              onSelect({
                id: 'setting-mcp-tools',
                section: 'mcp',
                view: 'detail',
                mcpServerId: server.id,
              }),
          })
        }

        if (words.length) {
          for (const tool of server.tools) {
            if (
              !matchesWords(
                words,
                tool.name + (tool.title ?? '') + (tool.description ?? '') + server.name,
              )
            )
              continue
            results.push({
              id: `mcp-tool-${server.id}-${tool.name}`,
              title: tool.name,
              group: 'MCP 工具',
              meta: server.name,
              icon: <SidebarMcpIcon aria-hidden="true" />,
              onSelect: () =>
                onSelect({
                  id: 'setting-mcp-tools',
                  section: 'mcp',
                  view: 'detail',
                  mcpServerId: server.id,
                  mcpToolName: tool.name,
                }),
            })
          }
        }
      }
    }

    if (acpSettings) {
      for (const profile of acpProfiles) {
        const command = formatAcpCommand(profile)
        const presetLabel = acpPresetMeta[profile.preset].label
        if (matchesWords(words, profile.name + command + presetLabel + 'ACP 代理')) {
          results.push({
            id: `acp-agent-${profile.id}`,
            title: profile.name,
            group: 'ACP 代理',
            meta: presetLabel,
            icon: <SidebarAcpIcon aria-hidden="true" />,
            onSelect: () =>
              onSelect({
                id: 'setting-acp-form',
                section: 'acp',
                view: 'edit',
                acpProfileId: profile.id,
              }),
          })
        }
      }
    }

    return results
  }, [
    modelSettings,
    mcpSettings,
    acpSettings,
    desktopAvailable,
    launchAtLoginAvailable,
    wakeShortcutAvailable,
    instances,
    mcpServers,
    acpProfiles,
    queryClient,
    words,
    onSelect,
  ])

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
