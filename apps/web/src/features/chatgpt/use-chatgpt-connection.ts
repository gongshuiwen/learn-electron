import { useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createProvider,
  beginProviderLogin,
  cancelLoginAttempt,
  logoutProvider,
  getLoginAttempt,
  getGetLoginAttemptQueryKey,
} from '@/api/generated/client'
import type { ProvidersState, ChatGPTLogin } from '@/api/generated/schemas'
import { ApiRequestError } from '@/api/http'
import { publishProviders, refreshProviders } from '@/features/models/cache'
import { platform } from '@/platform'

function missingLogin(error: unknown): boolean {
  return (
    error instanceof ApiRequestError && error.status === 404 && error.code === 'login_not_found'
  )
}

export function useChatGPTConnection({
  state,
  onCreated,
  onConnected,
}: {
  state: ProvidersState['chatgpt'] | null
  onCreated: (instanceId: string) => void
  onConnected: (instanceId: string) => void
}) {
  const client = useQueryClient()
  const [attempt, setAttempt] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [welcome, setWelcome] = useState<string | null>(null)
  const connected = useRef(onConnected)
  useLayoutEffect(() => {
    connected.current = onConnected
  }, [onConnected])
  const id = state?.pendingLogin?.id ?? attempt
  const poll = useQuery<ChatGPTLogin | null>({
    queryKey: getGetLoginAttemptQueryKey(id ?? ''),
    enabled: Boolean(id),
    gcTime: 0,
    refetchInterval: (query) =>
      query.state.status === 'success' && query.state.data?.status !== 'pending'
        ? false
        : query.state.error
          ? 1500
          : 800,
    queryFn: async ({ signal }) => {
      try {
        const result = await getLoginAttempt(id!, { signal })
        if (signal.aborted || result.status === 'pending') return result
        setNotice(result.error ?? (result.status === 'expired' ? '登录已超时，请重试。' : null))
        if (result.status === 'completed') {
          connected.current(result.instanceId)
          try {
            setWelcome(
              localStorage.getItem('pi-chat.chatgpt.welcome.v1') !== 'seen'
                ? result.instanceId
                : null,
            )
          } catch {
            setWelcome(result.instanceId)
          }
        }
        await refreshProviders(client).catch(() => {
          if (!signal.aborted) setNotice('连接状态刷新失败，请重新打开设置。')
        })
        return result
      } catch (error) {
        if (!missingLogin(error)) throw error
        if (!signal.aborted) {
          setAttempt(null)
          setNotice('登录请求已失效，请重新登录。')
          await refreshProviders(client).catch(() => {
            if (!signal.aborted) setNotice('连接状态刷新失败，请重新打开设置。')
          })
        }
        return null
      }
    },
  })
  const currentLogin = poll.data ?? state?.pendingLogin ?? null
  const loginPending = currentLogin?.status === 'pending'

  const start = useMutation({
    mutationFn: async (instanceId?: string) => {
      setNotice(null)
      if (!instanceId) {
        const providers = await createProvider({ kind: 'chatgpt' })
        await publishProviders(client, providers)
        instanceId = providers.instances.at(-1)!.id
        onCreated(instanceId)
      }
      const result = await beginProviderLogin(instanceId)
      client.setQueryData(getGetLoginAttemptQueryKey(result.id), result)
      setAttempt(result.id)
      await platform.openExternalUrl(result.authorizationUrl)
      await refreshProviders(client).catch(() =>
        setNotice('操作已完成，但状态刷新失败，请重新打开设置。'),
      )
    },
  })

  const cancel = useMutation({
    mutationFn: async () => {
      if (!currentLogin) return
      await client.cancelQueries({ queryKey: getGetLoginAttemptQueryKey(currentLogin.id) })
      await cancelLoginAttempt(currentLogin.id).catch((error: unknown) => {
        if (!missingLogin(error)) throw error
      })
      setAttempt(null)
      client.removeQueries({ queryKey: getGetLoginAttemptQueryKey(currentLogin.id), exact: true })
      await refreshProviders(client)
    },
  })

  const logout = useMutation({
    mutationFn: async (instanceId: string) => {
      const result = await logoutProvider(instanceId)
      setAttempt(null)
      if (!result.revoked)
        setNotice('已退出本地连接；远程撤销尚未确认，可在 ChatGPT 设置中断开应用。')
      await refreshProviders(client)
    },
  })

  async function report(operation: () => Promise<unknown>): Promise<void> {
    setNotice(null)
    try {
      await operation()
    } catch (error) {
      const refreshed = await refreshProviders(client).then(
        () => true,
        () => false,
      )
      const message = error instanceof Error ? error.message : '连接操作失败，请重试。'
      setNotice(refreshed ? message : message + ' 状态刷新失败，请重新打开设置。')
    }
  }

  return {
    busy: start.isPending || cancel.isPending || logout.isPending,
    startingNewLogin: start.isPending && start.variables === undefined,
    notice: notice ?? (poll.error ? '登录状态暂不可用，正在重新连接…' : null),
    setNotice,
    welcome,
    setWelcome,
    currentLogin,
    loginPending,
    startLogin: (instanceId?: string) => report(() => start.mutateAsync(instanceId)),
    cancelLogin: () => report(() => cancel.mutateAsync()),
    logout: (instanceId: string) => report(() => logout.mutateAsync(instanceId)),
  }
}
