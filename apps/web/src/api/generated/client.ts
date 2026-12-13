/**
 * Generated from api/openapi.yaml by Orval. DO NOT EDIT.
 * Run pnpm run generate:client.
 */
import { useMutation, useQuery } from '@tanstack/react-query'
import type {
  DataTag,
  DefinedInitialDataOptions,
  DefinedUseQueryResult,
  MutationFunction,
  QueryClient,
  QueryFunction,
  QueryKey,
  UndefinedInitialDataOptions,
  UseMutationOptions,
  UseMutationResult,
  UseQueryOptions,
  UseQueryResult,
} from '@tanstack/react-query'

import {
  AcpAgentView,
  AcpAgentsState,
  ChatGPTLogin,
  Conversation,
  ConversationSnapshot,
  Conversations,
  CreateRunSteerResponse,
  LogoutResult,
  McpServerView,
  McpServersState,
  ModelAdapters,
  ModelDefinitions,
  ModelStatus,
  Project,
  Projects,
  ProvidersState,
  Run,
  ServiceMeta,
  WorkspaceFileResponse,
  WorkspaceGitDiffResponse,
  WorkspaceGitStatusResponse,
  WorkspaceSearchResponse,
  WorkspaceTreeResponse,
} from './schemas.ts'
import type {
  ApiError,
  ApprovalRequest,
  CreateConversationRequest,
  CreateProviderRequest,
  CreateRunSteerRequest,
  GetModelStatusParams,
  GetWorkspaceFileParams,
  GetWorkspaceGitDiffParams,
  GetWorkspaceTreeParams,
  ModelRef,
  MovePinnedConversationRequest,
  ProviderTestRequest,
  RegenerateRunRequest,
  SaveAcpAgentRequest,
  SaveMcpServerRequest,
  SaveProviderRequest,
  SearchWorkspaceParams,
  SetConversationOptionRequest,
  StartConversationRunRequest,
  StartRunRequest,
  UpdateConversationRequest,
  UpdateProjectRequest,
} from './schemas.ts'

import { httpFetch } from '@/api/http'
import type { ErrorType } from '@/api/http'
type AwaitedInput<T> = PromiseLike<T> | T

type Awaited<O> = O extends AwaitedInput<infer T> ? T : never

type SecondParameter<T extends (...args: never) => unknown> = Parameters<T>[1]

const getHeaders = (
  ...sources: (RequestInit['headers'] | Record<string, string | undefined>)[]
) => {
  const seen = new Set<string>()
  const layers: [string, string | readonly string[]][][] = []
  for (const source of sources.reverse()) {
    if (!source) continue
    const entries =
      source instanceof Headers
        ? source.entries()
        : Symbol.iterator in source
          ? Array.from(
              source as Iterable<Iterable<string>>,
              (entry) => Array.from(entry) as [string, string],
            )
          : Object.entries<string | readonly string[] | undefined>(source)
    const layer: [string, string | readonly string[]][] = []
    for (const [name, value] of entries) {
      if (value !== undefined && !seen.has(name.toLowerCase())) layer.push([name, value])
    }
    for (const [name] of layer) seen.add(name.toLowerCase())
    layers.push(layer)
  }
  return Object.fromEntries(layers.reverse().flat()) as Extract<
    RequestInit['headers'],
    Record<string, unknown>
  >
}

const withQueryKey = <T extends object, K>(query: T, queryKey: K): T & { queryKey: K } => {
  const result = { queryKey } as T & { queryKey: K }
  for (const key of Object.keys(query)) {
    // The explicit queryKey always wins, matching the previous
    // `{ ...query, queryKey }` spread where it was set last.
    if (key === 'queryKey') continue
    Object.defineProperty(result, key, {
      enumerable: true,
      configurable: true,
      get: () => (query as Record<string, unknown>)[key],
    })
  }
  return result
}

export const getGetMetaUrl = () => {
  return `/meta`
}

/**
 * @summary 读取默认模型和服务状态，不访问上游
 */
export const getMeta = async (options?: Parameters<typeof httpFetch>[1]): Promise<ServiceMeta> => {
  return httpFetch<ServiceMeta>(getGetMetaUrl(), {
    ...options,
    method: 'GET',
    schema: ServiceMeta,
  })
}

export const getGetMetaQueryKey = () => {
  return [`/meta`] as const
}

export const getGetMetaQueryOptions = <
  TData = Awaited<ReturnType<typeof getMeta>>,
  TError = ErrorType<ApiError>,
>(options?: {
  query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getMeta>>, TError, TData>>
  request?: SecondParameter<typeof httpFetch>
}) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetMetaQueryKey()

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getMeta>>> = ({ signal }) =>
    getMeta({ signal, ...requestOptions })

  return { queryKey, queryFn, ...queryOptions } as UseQueryOptions<
    Awaited<ReturnType<typeof getMeta>>,
    TError,
    TData
  > & { queryKey: DataTag<QueryKey, TData, TError> }
}

export type GetMetaQueryResult = NonNullable<Awaited<ReturnType<typeof getMeta>>>
export type GetMetaQueryError = ErrorType<ApiError>

/** @summary 读取默认模型和服务状态，不访问上游 */
export function useGetMeta<
  TData = Awaited<ReturnType<typeof getMeta>>,
  TError = ErrorType<ApiError>,
>(
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof getMeta>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getMeta>>,
          TError,
          Awaited<ReturnType<typeof getMeta>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取默认模型和服务状态，不访问上游 */
export function useGetMeta<
  TData = Awaited<ReturnType<typeof getMeta>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getMeta>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getMeta>>,
          TError,
          Awaited<ReturnType<typeof getMeta>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取默认模型和服务状态，不访问上游 */
export function useGetMeta<
  TData = Awaited<ReturnType<typeof getMeta>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getMeta>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取默认模型和服务状态，不访问上游 */
export function useGetMeta<
  TData = Awaited<ReturnType<typeof getMeta>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getMeta>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetMetaQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getListProjectsUrl = () => {
  return `/projects`
}

/**
 * @summary 读取已授权的桌面项目列表，独立 Web 和演示模式返回空列表
 */
export const listProjects = async (
  options?: Parameters<typeof httpFetch>[1],
): Promise<Projects> => {
  return httpFetch<Projects>(getListProjectsUrl(), {
    ...options,
    method: 'GET',
    schema: Projects,
  })
}

export const getListProjectsQueryKey = () => {
  return [`/projects`] as const
}

export const getListProjectsQueryOptions = <
  TData = Awaited<ReturnType<typeof listProjects>>,
  TError = ErrorType<ApiError>,
>(options?: {
  query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listProjects>>, TError, TData>>
  request?: SecondParameter<typeof httpFetch>
}) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getListProjectsQueryKey()

  const queryFn: QueryFunction<Awaited<ReturnType<typeof listProjects>>> = ({ signal }) =>
    listProjects({ signal, ...requestOptions })

  return { queryKey, queryFn, ...queryOptions } as UseQueryOptions<
    Awaited<ReturnType<typeof listProjects>>,
    TError,
    TData
  > & { queryKey: DataTag<QueryKey, TData, TError> }
}

export type ListProjectsQueryResult = NonNullable<Awaited<ReturnType<typeof listProjects>>>
export type ListProjectsQueryError = ErrorType<ApiError>

/** @summary 读取已授权的桌面项目列表，独立 Web 和演示模式返回空列表 */
export function useListProjects<
  TData = Awaited<ReturnType<typeof listProjects>>,
  TError = ErrorType<ApiError>,
>(
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof listProjects>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof listProjects>>,
          TError,
          Awaited<ReturnType<typeof listProjects>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取已授权的桌面项目列表，独立 Web 和演示模式返回空列表 */
export function useListProjects<
  TData = Awaited<ReturnType<typeof listProjects>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listProjects>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof listProjects>>,
          TError,
          Awaited<ReturnType<typeof listProjects>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取已授权的桌面项目列表，独立 Web 和演示模式返回空列表 */
export function useListProjects<
  TData = Awaited<ReturnType<typeof listProjects>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listProjects>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取已授权的桌面项目列表，独立 Web 和演示模式返回空列表 */
export function useListProjects<
  TData = Awaited<ReturnType<typeof listProjects>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listProjects>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getListProjectsQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getUpdateProjectUrl = (id: string) => {
  return `/projects/${encodeURIComponent(String(id))}`
}

/**
 * @summary 更新已登记桌面项目的显示名称、徽标、默认执行权限、默认 MCP 或默认执行代理
 */
export const updateProject = async (
  id: string,
  updateProjectRequest: UpdateProjectRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<Project> => {
  return httpFetch<Project>(getUpdateProjectUrl(id), {
    ...options,
    method: 'PATCH',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(updateProjectRequest),
    schema: Project,
  })
}

export const getUpdateProjectMutationKey = () => ['updateProject'] as const

export const getUpdateProjectMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateProject>>,
    TError,
    UpdateProjectMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof updateProject>>,
  TError,
  UpdateProjectMutationVariables,
  TContext
> => {
  const mutationKey = getUpdateProjectMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof updateProject>>,
    UpdateProjectMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return updateProject(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type UpdateProjectMutationResult = NonNullable<Awaited<ReturnType<typeof updateProject>>>
export type UpdateProjectMutationBody = UpdateProjectRequest
export type UpdateProjectMutationError = ErrorType<ApiError>
export type UpdateProjectMutationVariables = { id: string; data: UpdateProjectRequest }

/** @summary 更新已登记桌面项目的显示名称、徽标、默认执行权限、默认 MCP 或默认执行代理 */
export const useUpdateProject = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof updateProject>>,
      TError,
      UpdateProjectMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof updateProject>>,
  TError,
  UpdateProjectMutationVariables,
  TContext
> => {
  return useMutation(getUpdateProjectMutationOptions(options), queryClient)
}

export const getDeleteProjectUrl = (id: string) => {
  return `/projects/${encodeURIComponent(String(id))}`
}

/**
 * @summary 移除已登记桌面项目并级联删除该项目下全部会话，存在活动任务时返回 409
 */
export const deleteProject = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<void> => {
  return httpFetch<void>(getDeleteProjectUrl(id), {
    ...options,
    method: 'DELETE',
  })
}

export const getDeleteProjectMutationKey = () => ['deleteProject'] as const

export const getDeleteProjectMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof deleteProject>>,
    TError,
    DeleteProjectMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof deleteProject>>,
  TError,
  DeleteProjectMutationVariables,
  TContext
> => {
  const mutationKey = getDeleteProjectMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof deleteProject>>,
    DeleteProjectMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return deleteProject(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type DeleteProjectMutationResult = NonNullable<Awaited<ReturnType<typeof deleteProject>>>

export type DeleteProjectMutationError = ErrorType<ApiError>
export type DeleteProjectMutationVariables = { id: string }

/** @summary 移除已登记桌面项目并级联删除该项目下全部会话，存在活动任务时返回 409 */
export const useDeleteProject = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof deleteProject>>,
      TError,
      DeleteProjectMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof deleteProject>>,
  TError,
  DeleteProjectMutationVariables,
  TContext
> => {
  return useMutation(getDeleteProjectMutationOptions(options), queryClient)
}

export const getGetWorkspaceTreeUrl = (id: string, params?: GetWorkspaceTreeParams) => {
  const normalizedParams = new URLSearchParams()

  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined) {
      normalizedParams.append(key, value === null ? 'null' : String(value))
    }
  })

  const stringifiedParams = normalizedParams.toString()

  return stringifiedParams.length > 0
    ? `/projects/${encodeURIComponent(String(id))}/workspace/tree?${stringifiedParams}`
    : `/projects/${encodeURIComponent(String(id))}/workspace/tree`
}

/**
 * @summary 读取项目工作区单层目录列表，受工作区安全边界与敏感黑名单保护
 */
export const getWorkspaceTree = async (
  id: string,
  params?: GetWorkspaceTreeParams,
  options?: Parameters<typeof httpFetch>[1],
): Promise<WorkspaceTreeResponse> => {
  return httpFetch<WorkspaceTreeResponse>(getGetWorkspaceTreeUrl(id, params), {
    ...options,
    method: 'GET',
    schema: WorkspaceTreeResponse,
  })
}

export const getGetWorkspaceTreeQueryKey = (id: string, params?: GetWorkspaceTreeParams) => {
  return [`/projects/${id}/workspace/tree`, ...(params ? [params] : [])] as const
}

export const getGetWorkspaceTreeQueryOptions = <
  TData = Awaited<ReturnType<typeof getWorkspaceTree>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params?: GetWorkspaceTreeParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceTree>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetWorkspaceTreeQueryKey(id, params)

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getWorkspaceTree>>> = ({ signal }) =>
    getWorkspaceTree(id, params, { signal, ...requestOptions })

  return {
    queryKey,
    queryFn,
    enabled: id !== null && id !== undefined,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceTree>>, TError, TData> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }
}

export type GetWorkspaceTreeQueryResult = NonNullable<Awaited<ReturnType<typeof getWorkspaceTree>>>
export type GetWorkspaceTreeQueryError = ErrorType<ApiError>

/** @summary 读取项目工作区单层目录列表，受工作区安全边界与敏感黑名单保护 */
export function useGetWorkspaceTree<
  TData = Awaited<ReturnType<typeof getWorkspaceTree>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: undefined | GetWorkspaceTreeParams,
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceTree>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getWorkspaceTree>>,
          TError,
          Awaited<ReturnType<typeof getWorkspaceTree>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取项目工作区单层目录列表，受工作区安全边界与敏感黑名单保护 */
export function useGetWorkspaceTree<
  TData = Awaited<ReturnType<typeof getWorkspaceTree>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params?: GetWorkspaceTreeParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceTree>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getWorkspaceTree>>,
          TError,
          Awaited<ReturnType<typeof getWorkspaceTree>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取项目工作区单层目录列表，受工作区安全边界与敏感黑名单保护 */
export function useGetWorkspaceTree<
  TData = Awaited<ReturnType<typeof getWorkspaceTree>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params?: GetWorkspaceTreeParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceTree>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取项目工作区单层目录列表，受工作区安全边界与敏感黑名单保护 */
export function useGetWorkspaceTree<
  TData = Awaited<ReturnType<typeof getWorkspaceTree>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params?: GetWorkspaceTreeParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceTree>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetWorkspaceTreeQueryOptions(id, params, options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getGetWorkspaceFileUrl = (id: string, params: GetWorkspaceFileParams) => {
  const normalizedParams = new URLSearchParams()

  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined) {
      normalizedParams.append(key, value === null ? 'null' : String(value))
    }
  })

  const stringifiedParams = normalizedParams.toString()

  return stringifiedParams.length > 0
    ? `/projects/${encodeURIComponent(String(id))}/workspace/file?${stringifiedParams}`
    : `/projects/${encodeURIComponent(String(id))}/workspace/file`
}

/**
 * @summary 只读获取项目工作区内单个文本文件内容（受 256 KiB 与 UTF-8 边界保护）
 */
export const getWorkspaceFile = async (
  id: string,
  params: GetWorkspaceFileParams,
  options?: Parameters<typeof httpFetch>[1],
): Promise<WorkspaceFileResponse> => {
  return httpFetch<WorkspaceFileResponse>(getGetWorkspaceFileUrl(id, params), {
    ...options,
    method: 'GET',
    schema: WorkspaceFileResponse,
  })
}

export const getGetWorkspaceFileQueryKey = (id: string, params?: GetWorkspaceFileParams) => {
  return [`/projects/${id}/workspace/file`, ...(params ? [params] : [])] as const
}

export const getGetWorkspaceFileQueryOptions = <
  TData = Awaited<ReturnType<typeof getWorkspaceFile>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: GetWorkspaceFileParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceFile>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetWorkspaceFileQueryKey(id, params)

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getWorkspaceFile>>> = ({ signal }) =>
    getWorkspaceFile(id, params, { signal, ...requestOptions })

  return {
    queryKey,
    queryFn,
    enabled: id !== null && id !== undefined,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceFile>>, TError, TData> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }
}

export type GetWorkspaceFileQueryResult = NonNullable<Awaited<ReturnType<typeof getWorkspaceFile>>>
export type GetWorkspaceFileQueryError = ErrorType<ApiError>

/** @summary 只读获取项目工作区内单个文本文件内容（受 256 KiB 与 UTF-8 边界保护） */
export function useGetWorkspaceFile<
  TData = Awaited<ReturnType<typeof getWorkspaceFile>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: GetWorkspaceFileParams,
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceFile>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getWorkspaceFile>>,
          TError,
          Awaited<ReturnType<typeof getWorkspaceFile>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 只读获取项目工作区内单个文本文件内容（受 256 KiB 与 UTF-8 边界保护） */
export function useGetWorkspaceFile<
  TData = Awaited<ReturnType<typeof getWorkspaceFile>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: GetWorkspaceFileParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceFile>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getWorkspaceFile>>,
          TError,
          Awaited<ReturnType<typeof getWorkspaceFile>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 只读获取项目工作区内单个文本文件内容（受 256 KiB 与 UTF-8 边界保护） */
export function useGetWorkspaceFile<
  TData = Awaited<ReturnType<typeof getWorkspaceFile>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: GetWorkspaceFileParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceFile>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 只读获取项目工作区内单个文本文件内容（受 256 KiB 与 UTF-8 边界保护） */
export function useGetWorkspaceFile<
  TData = Awaited<ReturnType<typeof getWorkspaceFile>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: GetWorkspaceFileParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceFile>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetWorkspaceFileQueryOptions(id, params, options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getSearchWorkspaceUrl = (id: string, params: SearchWorkspaceParams) => {
  const normalizedParams = new URLSearchParams()

  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined) {
      normalizedParams.append(key, value === null ? 'null' : String(value))
    }
  })

  const stringifiedParams = normalizedParams.toString()

  return stringifiedParams.length > 0
    ? `/projects/${encodeURIComponent(String(id))}/workspace/search?${stringifiedParams}`
    : `/projects/${encodeURIComponent(String(id))}/workspace/search`
}

/**
 * @summary 在项目工作区内执行受限全文检索，返回结构化命中行
 */
export const searchWorkspace = async (
  id: string,
  params: SearchWorkspaceParams,
  options?: Parameters<typeof httpFetch>[1],
): Promise<WorkspaceSearchResponse> => {
  return httpFetch<WorkspaceSearchResponse>(getSearchWorkspaceUrl(id, params), {
    ...options,
    method: 'GET',
    schema: WorkspaceSearchResponse,
  })
}

export const getSearchWorkspaceQueryKey = (id: string, params?: SearchWorkspaceParams) => {
  return [`/projects/${id}/workspace/search`, ...(params ? [params] : [])] as const
}

export const getSearchWorkspaceQueryOptions = <
  TData = Awaited<ReturnType<typeof searchWorkspace>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: SearchWorkspaceParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof searchWorkspace>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getSearchWorkspaceQueryKey(id, params)

  const queryFn: QueryFunction<Awaited<ReturnType<typeof searchWorkspace>>> = ({ signal }) =>
    searchWorkspace(id, params, { signal, ...requestOptions })

  return {
    queryKey,
    queryFn,
    enabled: id !== null && id !== undefined,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof searchWorkspace>>, TError, TData> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }
}

export type SearchWorkspaceQueryResult = NonNullable<Awaited<ReturnType<typeof searchWorkspace>>>
export type SearchWorkspaceQueryError = ErrorType<ApiError>

/** @summary 在项目工作区内执行受限全文检索，返回结构化命中行 */
export function useSearchWorkspace<
  TData = Awaited<ReturnType<typeof searchWorkspace>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: SearchWorkspaceParams,
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof searchWorkspace>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof searchWorkspace>>,
          TError,
          Awaited<ReturnType<typeof searchWorkspace>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 在项目工作区内执行受限全文检索，返回结构化命中行 */
export function useSearchWorkspace<
  TData = Awaited<ReturnType<typeof searchWorkspace>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: SearchWorkspaceParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof searchWorkspace>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof searchWorkspace>>,
          TError,
          Awaited<ReturnType<typeof searchWorkspace>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 在项目工作区内执行受限全文检索，返回结构化命中行 */
export function useSearchWorkspace<
  TData = Awaited<ReturnType<typeof searchWorkspace>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: SearchWorkspaceParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof searchWorkspace>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 在项目工作区内执行受限全文检索，返回结构化命中行 */
export function useSearchWorkspace<
  TData = Awaited<ReturnType<typeof searchWorkspace>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: SearchWorkspaceParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof searchWorkspace>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getSearchWorkspaceQueryOptions(id, params, options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getGetWorkspaceGitStatusUrl = (id: string) => {
  return `/projects/${encodeURIComponent(String(id))}/workspace/git/status`
}

/**
 * @summary 通过只读白名单 git 子命令读取工作区分支与变更文件列表，不直接暴露 .git 目录
 */
export const getWorkspaceGitStatus = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<WorkspaceGitStatusResponse> => {
  return httpFetch<WorkspaceGitStatusResponse>(getGetWorkspaceGitStatusUrl(id), {
    ...options,
    method: 'GET',
    schema: WorkspaceGitStatusResponse,
  })
}

export const getGetWorkspaceGitStatusQueryKey = (id: string) => {
  return [`/projects/${id}/workspace/git/status`] as const
}

export const getGetWorkspaceGitStatusQueryOptions = <
  TData = Awaited<ReturnType<typeof getWorkspaceGitStatus>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<
      UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitStatus>>, TError, TData>
    >
    request?: SecondParameter<typeof httpFetch>
  },
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetWorkspaceGitStatusQueryKey(id)

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getWorkspaceGitStatus>>> = ({ signal }) =>
    getWorkspaceGitStatus(id, { signal, ...requestOptions })

  return {
    queryKey,
    queryFn,
    enabled: id !== null && id !== undefined,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitStatus>>, TError, TData> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }
}

export type GetWorkspaceGitStatusQueryResult = NonNullable<
  Awaited<ReturnType<typeof getWorkspaceGitStatus>>
>
export type GetWorkspaceGitStatusQueryError = ErrorType<ApiError>

/** @summary 通过只读白名单 git 子命令读取工作区分支与变更文件列表，不直接暴露 .git 目录 */
export function useGetWorkspaceGitStatus<
  TData = Awaited<ReturnType<typeof getWorkspaceGitStatus>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options: {
    query: Partial<
      UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitStatus>>, TError, TData>
    > &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getWorkspaceGitStatus>>,
          TError,
          Awaited<ReturnType<typeof getWorkspaceGitStatus>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 通过只读白名单 git 子命令读取工作区分支与变更文件列表，不直接暴露 .git 目录 */
export function useGetWorkspaceGitStatus<
  TData = Awaited<ReturnType<typeof getWorkspaceGitStatus>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<
      UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitStatus>>, TError, TData>
    > &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getWorkspaceGitStatus>>,
          TError,
          Awaited<ReturnType<typeof getWorkspaceGitStatus>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 通过只读白名单 git 子命令读取工作区分支与变更文件列表，不直接暴露 .git 目录 */
export function useGetWorkspaceGitStatus<
  TData = Awaited<ReturnType<typeof getWorkspaceGitStatus>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<
      UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitStatus>>, TError, TData>
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 通过只读白名单 git 子命令读取工作区分支与变更文件列表，不直接暴露 .git 目录 */
export function useGetWorkspaceGitStatus<
  TData = Awaited<ReturnType<typeof getWorkspaceGitStatus>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<
      UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitStatus>>, TError, TData>
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetWorkspaceGitStatusQueryOptions(id, options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getGetWorkspaceGitDiffUrl = (id: string, params: GetWorkspaceGitDiffParams) => {
  const normalizedParams = new URLSearchParams()

  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined) {
      normalizedParams.append(key, value === null ? 'null' : String(value))
    }
  })

  const stringifiedParams = normalizedParams.toString()

  return stringifiedParams.length > 0
    ? `/projects/${encodeURIComponent(String(id))}/workspace/git/diff?${stringifiedParams}`
    : `/projects/${encodeURIComponent(String(id))}/workspace/git/diff`
}

/**
 * @summary 读取工作区单个文件的只读 Git Unified Diff（支持 staged / unstaged 与未跟踪文件）
 */
export const getWorkspaceGitDiff = async (
  id: string,
  params: GetWorkspaceGitDiffParams,
  options?: Parameters<typeof httpFetch>[1],
): Promise<WorkspaceGitDiffResponse> => {
  return httpFetch<WorkspaceGitDiffResponse>(getGetWorkspaceGitDiffUrl(id, params), {
    ...options,
    method: 'GET',
    schema: WorkspaceGitDiffResponse,
  })
}

export const getGetWorkspaceGitDiffQueryKey = (id: string, params?: GetWorkspaceGitDiffParams) => {
  return [`/projects/${id}/workspace/git/diff`, ...(params ? [params] : [])] as const
}

export const getGetWorkspaceGitDiffQueryOptions = <
  TData = Awaited<ReturnType<typeof getWorkspaceGitDiff>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: GetWorkspaceGitDiffParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitDiff>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetWorkspaceGitDiffQueryKey(id, params)

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getWorkspaceGitDiff>>> = ({ signal }) =>
    getWorkspaceGitDiff(id, params, { signal, ...requestOptions })

  return {
    queryKey,
    queryFn,
    enabled: id !== null && id !== undefined,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitDiff>>, TError, TData> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }
}

export type GetWorkspaceGitDiffQueryResult = NonNullable<
  Awaited<ReturnType<typeof getWorkspaceGitDiff>>
>
export type GetWorkspaceGitDiffQueryError = ErrorType<ApiError>

/** @summary 读取工作区单个文件的只读 Git Unified Diff（支持 staged / unstaged 与未跟踪文件） */
export function useGetWorkspaceGitDiff<
  TData = Awaited<ReturnType<typeof getWorkspaceGitDiff>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: GetWorkspaceGitDiffParams,
  options: {
    query: Partial<
      UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitDiff>>, TError, TData>
    > &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getWorkspaceGitDiff>>,
          TError,
          Awaited<ReturnType<typeof getWorkspaceGitDiff>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取工作区单个文件的只读 Git Unified Diff（支持 staged / unstaged 与未跟踪文件） */
export function useGetWorkspaceGitDiff<
  TData = Awaited<ReturnType<typeof getWorkspaceGitDiff>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: GetWorkspaceGitDiffParams,
  options?: {
    query?: Partial<
      UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitDiff>>, TError, TData>
    > &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getWorkspaceGitDiff>>,
          TError,
          Awaited<ReturnType<typeof getWorkspaceGitDiff>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取工作区单个文件的只读 Git Unified Diff（支持 staged / unstaged 与未跟踪文件） */
export function useGetWorkspaceGitDiff<
  TData = Awaited<ReturnType<typeof getWorkspaceGitDiff>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: GetWorkspaceGitDiffParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitDiff>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取工作区单个文件的只读 Git Unified Diff（支持 staged / unstaged 与未跟踪文件） */
export function useGetWorkspaceGitDiff<
  TData = Awaited<ReturnType<typeof getWorkspaceGitDiff>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  params: GetWorkspaceGitDiffParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkspaceGitDiff>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetWorkspaceGitDiffQueryOptions(id, params, options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getListConversationsUrl = () => {
  return `/conversations`
}

/**
 * @summary 读取会话列表，置顶按保存顺序，普通会话按更新时间倒序
 */
export const listConversations = async (
  options?: Parameters<typeof httpFetch>[1],
): Promise<Conversations> => {
  return httpFetch<Conversations>(getListConversationsUrl(), {
    ...options,
    method: 'GET',
    schema: Conversations,
  })
}

export const getListConversationsQueryKey = () => {
  return [`/conversations`] as const
}

export const getListConversationsQueryOptions = <
  TData = Awaited<ReturnType<typeof listConversations>>,
  TError = ErrorType<ApiError>,
>(options?: {
  query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listConversations>>, TError, TData>>
  request?: SecondParameter<typeof httpFetch>
}) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getListConversationsQueryKey()

  const queryFn: QueryFunction<Awaited<ReturnType<typeof listConversations>>> = ({ signal }) =>
    listConversations({ signal, ...requestOptions })

  return { queryKey, queryFn, ...queryOptions } as UseQueryOptions<
    Awaited<ReturnType<typeof listConversations>>,
    TError,
    TData
  > & { queryKey: DataTag<QueryKey, TData, TError> }
}

export type ListConversationsQueryResult = NonNullable<
  Awaited<ReturnType<typeof listConversations>>
>
export type ListConversationsQueryError = ErrorType<ApiError>

/** @summary 读取会话列表，置顶按保存顺序，普通会话按更新时间倒序 */
export function useListConversations<
  TData = Awaited<ReturnType<typeof listConversations>>,
  TError = ErrorType<ApiError>,
>(
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof listConversations>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof listConversations>>,
          TError,
          Awaited<ReturnType<typeof listConversations>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取会话列表，置顶按保存顺序，普通会话按更新时间倒序 */
export function useListConversations<
  TData = Awaited<ReturnType<typeof listConversations>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listConversations>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof listConversations>>,
          TError,
          Awaited<ReturnType<typeof listConversations>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取会话列表，置顶按保存顺序，普通会话按更新时间倒序 */
export function useListConversations<
  TData = Awaited<ReturnType<typeof listConversations>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listConversations>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取会话列表，置顶按保存顺序，普通会话按更新时间倒序 */
export function useListConversations<
  TData = Awaited<ReturnType<typeof listConversations>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listConversations>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getListConversationsQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getCreateConversationUrl = () => {
  return `/conversations`
}

/**
 * 提供 projectId 时，后端必须运行于桌面项目模式，且项目已通过原生目录选择器登记。
 * @summary 创建普通或项目会话，可显式指定模型选择
 */
export const createConversation = async (
  createConversationRequest?: CreateConversationRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<Conversation> => {
  return httpFetch<Conversation>(getCreateConversationUrl(), {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(createConversationRequest),
    schema: Conversation,
  })
}

export const getCreateConversationMutationKey = () => ['createConversation'] as const

export const getCreateConversationMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createConversation>>,
    TError,
    CreateConversationMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof createConversation>>,
  TError,
  CreateConversationMutationVariables,
  TContext
> => {
  const mutationKey = getCreateConversationMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof createConversation>>,
    CreateConversationMutationVariables
  > = (props) => {
    const { data } = props ?? {}

    return createConversation(data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type CreateConversationMutationResult = NonNullable<
  Awaited<ReturnType<typeof createConversation>>
>
export type CreateConversationMutationBody = CreateConversationRequest | undefined
export type CreateConversationMutationError = ErrorType<ApiError>
export type CreateConversationMutationVariables = { data?: CreateConversationRequest }

/**
 * 提供 projectId 时，后端必须运行于桌面项目模式，且项目已通过原生目录选择器登记。
 * @summary 创建普通或项目会话，可显式指定模型选择
 */
export const useCreateConversation = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof createConversation>>,
      TError,
      CreateConversationMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof createConversation>>,
  TError,
  CreateConversationMutationVariables,
  TContext
> => {
  return useMutation(getCreateConversationMutationOptions(options), queryClient)
}

export const getGetConversationUrl = (id: string) => {
  return `/conversations/${encodeURIComponent(String(id))}`
}

/**
 * @summary 读取完整会话快照
 */
export const getConversation = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ConversationSnapshot> => {
  return httpFetch<ConversationSnapshot>(getGetConversationUrl(id), {
    ...options,
    method: 'GET',
    schema: ConversationSnapshot,
  })
}

export const getGetConversationQueryKey = (id: string) => {
  return [`/conversations/${id}`] as const
}

export const getGetConversationQueryOptions = <
  TData = Awaited<ReturnType<typeof getConversation>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getConversation>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetConversationQueryKey(id)

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getConversation>>> = ({ signal }) =>
    getConversation(id, { signal, ...requestOptions })

  return {
    queryKey,
    queryFn,
    enabled: id !== null && id !== undefined,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof getConversation>>, TError, TData> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }
}

export type GetConversationQueryResult = NonNullable<Awaited<ReturnType<typeof getConversation>>>
export type GetConversationQueryError = ErrorType<ApiError>

/** @summary 读取完整会话快照 */
export function useGetConversation<
  TData = Awaited<ReturnType<typeof getConversation>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof getConversation>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getConversation>>,
          TError,
          Awaited<ReturnType<typeof getConversation>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取完整会话快照 */
export function useGetConversation<
  TData = Awaited<ReturnType<typeof getConversation>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getConversation>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getConversation>>,
          TError,
          Awaited<ReturnType<typeof getConversation>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取完整会话快照 */
export function useGetConversation<
  TData = Awaited<ReturnType<typeof getConversation>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getConversation>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取完整会话快照 */
export function useGetConversation<
  TData = Awaited<ReturnType<typeof getConversation>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getConversation>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetConversationQueryOptions(id, options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getUpdateConversationUrl = (id: string) => {
  return `/conversations/${encodeURIComponent(String(id))}`
}

/**
 * 至少提供一个字段。新置顶的会话放在置顶组首位。更新标题会刷新更新时间，单独设置置顶状态或执行权限不刷新更新时间。执行权限仅支持在项目会话空闲时修改。
 * @summary 更新会话标题、置顶状态或项目会话执行权限
 */
export const updateConversation = async (
  id: string,
  updateConversationRequest: UpdateConversationRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<Conversation> => {
  return httpFetch<Conversation>(getUpdateConversationUrl(id), {
    ...options,
    method: 'PATCH',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(updateConversationRequest),
    schema: Conversation,
  })
}

export const getUpdateConversationMutationKey = () => ['updateConversation'] as const

export const getUpdateConversationMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateConversation>>,
    TError,
    UpdateConversationMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof updateConversation>>,
  TError,
  UpdateConversationMutationVariables,
  TContext
> => {
  const mutationKey = getUpdateConversationMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof updateConversation>>,
    UpdateConversationMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return updateConversation(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type UpdateConversationMutationResult = NonNullable<
  Awaited<ReturnType<typeof updateConversation>>
>
export type UpdateConversationMutationBody = UpdateConversationRequest
export type UpdateConversationMutationError = ErrorType<ApiError>
export type UpdateConversationMutationVariables = { id: string; data: UpdateConversationRequest }

/**
 * 至少提供一个字段。新置顶的会话放在置顶组首位。更新标题会刷新更新时间，单独设置置顶状态或执行权限不刷新更新时间。执行权限仅支持在项目会话空闲时修改。
 * @summary 更新会话标题、置顶状态或项目会话执行权限
 */
export const useUpdateConversation = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof updateConversation>>,
      TError,
      UpdateConversationMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof updateConversation>>,
  TError,
  UpdateConversationMutationVariables,
  TContext
> => {
  return useMutation(getUpdateConversationMutationOptions(options), queryClient)
}

export const getDeleteConversationUrl = (id: string) => {
  return `/conversations/${encodeURIComponent(String(id))}`
}

/**
 * @summary 删除会话，活动任务期间返回 409
 */
export const deleteConversation = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<void> => {
  return httpFetch<void>(getDeleteConversationUrl(id), {
    ...options,
    method: 'DELETE',
  })
}

export const getDeleteConversationMutationKey = () => ['deleteConversation'] as const

export const getDeleteConversationMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof deleteConversation>>,
    TError,
    DeleteConversationMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof deleteConversation>>,
  TError,
  DeleteConversationMutationVariables,
  TContext
> => {
  const mutationKey = getDeleteConversationMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof deleteConversation>>,
    DeleteConversationMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return deleteConversation(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type DeleteConversationMutationResult = NonNullable<
  Awaited<ReturnType<typeof deleteConversation>>
>

export type DeleteConversationMutationError = ErrorType<ApiError>
export type DeleteConversationMutationVariables = { id: string }

/** @summary 删除会话，活动任务期间返回 409 */
export const useDeleteConversation = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof deleteConversation>>,
      TError,
      DeleteConversationMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof deleteConversation>>,
  TError,
  DeleteConversationMutationVariables,
  TContext
> => {
  return useMutation(getDeleteConversationMutationOptions(options), queryClient)
}

export const getMovePinnedConversationUrl = (id: string) => {
  return `/conversations/${encodeURIComponent(String(id))}/pin-order`
}

/**
 * @summary 将置顶会话移动到目标置顶会话之前或之后
 */
export const movePinnedConversation = async (
  id: string,
  movePinnedConversationRequest: MovePinnedConversationRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<Conversations> => {
  return httpFetch<Conversations>(getMovePinnedConversationUrl(id), {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(movePinnedConversationRequest),
    schema: Conversations,
  })
}

export const getMovePinnedConversationMutationKey = () => ['movePinnedConversation'] as const

export const getMovePinnedConversationMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof movePinnedConversation>>,
    TError,
    MovePinnedConversationMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof movePinnedConversation>>,
  TError,
  MovePinnedConversationMutationVariables,
  TContext
> => {
  const mutationKey = getMovePinnedConversationMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof movePinnedConversation>>,
    MovePinnedConversationMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return movePinnedConversation(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type MovePinnedConversationMutationResult = NonNullable<
  Awaited<ReturnType<typeof movePinnedConversation>>
>
export type MovePinnedConversationMutationBody = MovePinnedConversationRequest
export type MovePinnedConversationMutationError = ErrorType<ApiError>
export type MovePinnedConversationMutationVariables = {
  id: string
  data: MovePinnedConversationRequest
}

/** @summary 将置顶会话移动到目标置顶会话之前或之后 */
export const useMovePinnedConversation = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof movePinnedConversation>>,
      TError,
      MovePinnedConversationMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof movePinnedConversation>>,
  TError,
  MovePinnedConversationMutationVariables,
  TContext
> => {
  return useMutation(getMovePinnedConversationMutationOptions(options), queryClient)
}

export const getSelectConversationModelUrl = (id: string) => {
  return `/conversations/${encodeURIComponent(String(id))}/model`
}

/**
 * @summary 更新空会话的模型选择，不修改默认选择
 */
export const selectConversationModel = async (
  id: string,
  modelRef: ModelRef,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ConversationSnapshot> => {
  return httpFetch<ConversationSnapshot>(getSelectConversationModelUrl(id), {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(modelRef),
    schema: ConversationSnapshot,
  })
}

export const getSelectConversationModelMutationKey = () => ['selectConversationModel'] as const

export const getSelectConversationModelMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof selectConversationModel>>,
    TError,
    SelectConversationModelMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof selectConversationModel>>,
  TError,
  SelectConversationModelMutationVariables,
  TContext
> => {
  const mutationKey = getSelectConversationModelMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof selectConversationModel>>,
    SelectConversationModelMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return selectConversationModel(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type SelectConversationModelMutationResult = NonNullable<
  Awaited<ReturnType<typeof selectConversationModel>>
>
export type SelectConversationModelMutationBody = ModelRef
export type SelectConversationModelMutationError = ErrorType<ApiError>
export type SelectConversationModelMutationVariables = { id: string; data: ModelRef }

/** @summary 更新空会话的模型选择，不修改默认选择 */
export const useSelectConversationModel = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof selectConversationModel>>,
      TError,
      SelectConversationModelMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof selectConversationModel>>,
  TError,
  SelectConversationModelMutationVariables,
  TContext
> => {
  return useMutation(getSelectConversationModelMutationOptions(options), queryClient)
}

export const getSetConversationOptionUrl = (id: string) => {
  return `/conversations/${encodeURIComponent(String(id))}/options`
}

/**
 * 仅支持在会话空闲时修改；若外部会话活跃则即时同步至代理进程，否则持久化覆盖并在下次恢复时应用。
 * @summary 更新会话的单个代理配置项（如模型、思考等级或协作模式）
 */
export const setConversationOption = async (
  id: string,
  setConversationOptionRequest: SetConversationOptionRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ConversationSnapshot> => {
  return httpFetch<ConversationSnapshot>(getSetConversationOptionUrl(id), {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(setConversationOptionRequest),
    schema: ConversationSnapshot,
  })
}

export const getSetConversationOptionMutationKey = () => ['setConversationOption'] as const

export const getSetConversationOptionMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof setConversationOption>>,
    TError,
    SetConversationOptionMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof setConversationOption>>,
  TError,
  SetConversationOptionMutationVariables,
  TContext
> => {
  const mutationKey = getSetConversationOptionMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof setConversationOption>>,
    SetConversationOptionMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return setConversationOption(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type SetConversationOptionMutationResult = NonNullable<
  Awaited<ReturnType<typeof setConversationOption>>
>
export type SetConversationOptionMutationBody = SetConversationOptionRequest
export type SetConversationOptionMutationError = ErrorType<ApiError>
export type SetConversationOptionMutationVariables = {
  id: string
  data: SetConversationOptionRequest
}

/**
 * 仅支持在会话空闲时修改；若外部会话活跃则即时同步至代理进程，否则持久化覆盖并在下次恢复时应用。
 * @summary 更新会话的单个代理配置项（如模型、思考等级或协作模式）
 */
export const useSetConversationOption = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof setConversationOption>>,
      TError,
      SetConversationOptionMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof setConversationOption>>,
  TError,
  SetConversationOptionMutationVariables,
  TContext
> => {
  return useMutation(getSetConversationOptionMutationOptions(options), queryClient)
}

export const getStartRunUrl = (id: string) => {
  return `/conversations/${encodeURIComponent(String(id))}/runs`
}

/**
 * @summary 幂等提交消息及附件，真实引擎要求 expectedTarget
 */
export const startRun = async (
  id: string,
  startRunRequest: StartRunRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<Run> => {
  return httpFetch<Run>(getStartRunUrl(id), {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(startRunRequest),
    schema: Run,
  })
}

export const getStartRunMutationKey = () => ['startRun'] as const

export const getStartRunMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof startRun>>,
    TError,
    StartRunMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof startRun>>,
  TError,
  StartRunMutationVariables,
  TContext
> => {
  const mutationKey = getStartRunMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof startRun>>,
    StartRunMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return startRun(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type StartRunMutationResult = NonNullable<Awaited<ReturnType<typeof startRun>>>
export type StartRunMutationBody = StartRunRequest
export type StartRunMutationError = ErrorType<ApiError>
export type StartRunMutationVariables = { id: string; data: StartRunRequest }

/** @summary 幂等提交消息及附件，真实引擎要求 expectedTarget */
export const useStartRun = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof startRun>>,
      TError,
      StartRunMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof startRun>>,
  TError,
  StartRunMutationVariables,
  TContext
> => {
  return useMutation(getStartRunMutationOptions(options), queryClient)
}

export const getGetSubmittedRunUrl = (id: string, requestId: string) => {
  return `/conversations/${encodeURIComponent(String(id))}/runs/requests/${encodeURIComponent(String(requestId))}`
}

/**
 * 未知结果返回 404 submission_not_found，已删除会话返回 410 conversation_deleted。
 * @summary 按会话和发送标识读取已接纳的续聊任务
 */
export const getSubmittedRun = async (
  id: string,
  requestId: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<Run> => {
  return httpFetch<Run>(getGetSubmittedRunUrl(id, requestId), {
    ...options,
    method: 'GET',
    schema: Run,
  })
}

export const getGetSubmittedRunQueryKey = (id: string, requestId: string) => {
  return [`/conversations/${id}/runs/requests/${requestId}`] as const
}

export const getGetSubmittedRunQueryOptions = <
  TData = Awaited<ReturnType<typeof getSubmittedRun>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  requestId: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getSubmittedRun>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetSubmittedRunQueryKey(id, requestId)

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getSubmittedRun>>> = ({ signal }) =>
    getSubmittedRun(id, requestId, { signal, ...requestOptions })

  return {
    queryKey,
    queryFn,
    enabled: id !== null && id !== undefined && requestId !== null && requestId !== undefined,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof getSubmittedRun>>, TError, TData> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }
}

export type GetSubmittedRunQueryResult = NonNullable<Awaited<ReturnType<typeof getSubmittedRun>>>
export type GetSubmittedRunQueryError = ErrorType<ApiError>

/**
 * 未知结果返回 404 submission_not_found，已删除会话返回 410 conversation_deleted。
 * @summary 按会话和发送标识读取已接纳的续聊任务
 */
export function useGetSubmittedRun<
  TData = Awaited<ReturnType<typeof getSubmittedRun>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  requestId: string,
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof getSubmittedRun>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getSubmittedRun>>,
          TError,
          Awaited<ReturnType<typeof getSubmittedRun>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/**
 * 未知结果返回 404 submission_not_found，已删除会话返回 410 conversation_deleted。
 * @summary 按会话和发送标识读取已接纳的续聊任务
 */
export function useGetSubmittedRun<
  TData = Awaited<ReturnType<typeof getSubmittedRun>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  requestId: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getSubmittedRun>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getSubmittedRun>>,
          TError,
          Awaited<ReturnType<typeof getSubmittedRun>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/**
 * 未知结果返回 404 submission_not_found，已删除会话返回 410 conversation_deleted。
 * @summary 按会话和发送标识读取已接纳的续聊任务
 */
export function useGetSubmittedRun<
  TData = Awaited<ReturnType<typeof getSubmittedRun>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  requestId: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getSubmittedRun>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/**
 * 未知结果返回 404 submission_not_found，已删除会话返回 410 conversation_deleted。
 * @summary 按会话和发送标识读取已接纳的续聊任务
 */
export function useGetSubmittedRun<
  TData = Awaited<ReturnType<typeof getSubmittedRun>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  requestId: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getSubmittedRun>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetSubmittedRunQueryOptions(id, requestId, options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getStartConversationRunUrl = () => {
  return `/runs`
}

/**
 * @summary 幂等接纳首条消息并创建普通或项目会话，真实引擎要求 expectedTarget
 */
export const startConversationRun = async (
  startConversationRunRequest: StartConversationRunRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<Run> => {
  return httpFetch<Run>(getStartConversationRunUrl(), {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(startConversationRunRequest),
    schema: Run,
  })
}

export const getStartConversationRunMutationKey = () => ['startConversationRun'] as const

export const getStartConversationRunMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof startConversationRun>>,
    TError,
    StartConversationRunMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof startConversationRun>>,
  TError,
  StartConversationRunMutationVariables,
  TContext
> => {
  const mutationKey = getStartConversationRunMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof startConversationRun>>,
    StartConversationRunMutationVariables
  > = (props) => {
    const { data } = props ?? {}

    return startConversationRun(data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type StartConversationRunMutationResult = NonNullable<
  Awaited<ReturnType<typeof startConversationRun>>
>
export type StartConversationRunMutationBody = StartConversationRunRequest
export type StartConversationRunMutationError = ErrorType<ApiError>
export type StartConversationRunMutationVariables = { data: StartConversationRunRequest }

/** @summary 幂等接纳首条消息并创建普通或项目会话，真实引擎要求 expectedTarget */
export const useStartConversationRun = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof startConversationRun>>,
      TError,
      StartConversationRunMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof startConversationRun>>,
  TError,
  StartConversationRunMutationVariables,
  TContext
> => {
  return useMutation(getStartConversationRunMutationOptions(options), queryClient)
}

export const getGetDraftRunUrl = (id: string) => {
  return `/runs/drafts/${encodeURIComponent(String(id))}`
}

/**
 * id 为首发提交中的 draftId。未知结果返回 404 submission_not_found，已删除会话返回 410 conversation_deleted。
 * @summary 按草稿标识读取已接纳的首发任务
 */
export const getDraftRun = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<Run> => {
  return httpFetch<Run>(getGetDraftRunUrl(id), {
    ...options,
    method: 'GET',
    schema: Run,
  })
}

export const getGetDraftRunQueryKey = (id: string) => {
  return [`/runs/drafts/${id}`] as const
}

export const getGetDraftRunQueryOptions = <
  TData = Awaited<ReturnType<typeof getDraftRun>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getDraftRun>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetDraftRunQueryKey(id)

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getDraftRun>>> = ({ signal }) =>
    getDraftRun(id, { signal, ...requestOptions })

  return {
    queryKey,
    queryFn,
    enabled: id !== null && id !== undefined,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof getDraftRun>>, TError, TData> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }
}

export type GetDraftRunQueryResult = NonNullable<Awaited<ReturnType<typeof getDraftRun>>>
export type GetDraftRunQueryError = ErrorType<ApiError>

/**
 * id 为首发提交中的 draftId。未知结果返回 404 submission_not_found，已删除会话返回 410 conversation_deleted。
 * @summary 按草稿标识读取已接纳的首发任务
 */
export function useGetDraftRun<
  TData = Awaited<ReturnType<typeof getDraftRun>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof getDraftRun>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getDraftRun>>,
          TError,
          Awaited<ReturnType<typeof getDraftRun>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/**
 * id 为首发提交中的 draftId。未知结果返回 404 submission_not_found，已删除会话返回 410 conversation_deleted。
 * @summary 按草稿标识读取已接纳的首发任务
 */
export function useGetDraftRun<
  TData = Awaited<ReturnType<typeof getDraftRun>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getDraftRun>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getDraftRun>>,
          TError,
          Awaited<ReturnType<typeof getDraftRun>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/**
 * id 为首发提交中的 draftId。未知结果返回 404 submission_not_found，已删除会话返回 410 conversation_deleted。
 * @summary 按草稿标识读取已接纳的首发任务
 */
export function useGetDraftRun<
  TData = Awaited<ReturnType<typeof getDraftRun>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getDraftRun>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/**
 * id 为首发提交中的 draftId。未知结果返回 404 submission_not_found，已删除会话返回 410 conversation_deleted。
 * @summary 按草稿标识读取已接纳的首发任务
 */
export function useGetDraftRun<
  TData = Awaited<ReturnType<typeof getDraftRun>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getDraftRun>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetDraftRunQueryOptions(id, options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getRegenerateRunUrl = (id: string) => {
  return `/runs/${encodeURIComponent(String(id))}/regenerate`
}

/**
 * 使用原用户消息及附件。当前模型不支持原附件时返回 422。
 * @summary 幂等重新生成普通对话的最新回复，真实引擎要求 expectedTarget
 */
export const regenerateRun = async (
  id: string,
  regenerateRunRequest: RegenerateRunRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<Run> => {
  return httpFetch<Run>(getRegenerateRunUrl(id), {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(regenerateRunRequest),
    schema: Run,
  })
}

export const getRegenerateRunMutationKey = () => ['regenerateRun'] as const

export const getRegenerateRunMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof regenerateRun>>,
    TError,
    RegenerateRunMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof regenerateRun>>,
  TError,
  RegenerateRunMutationVariables,
  TContext
> => {
  const mutationKey = getRegenerateRunMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof regenerateRun>>,
    RegenerateRunMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return regenerateRun(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type RegenerateRunMutationResult = NonNullable<Awaited<ReturnType<typeof regenerateRun>>>
export type RegenerateRunMutationBody = RegenerateRunRequest
export type RegenerateRunMutationError = ErrorType<ApiError>
export type RegenerateRunMutationVariables = { id: string; data: RegenerateRunRequest }

/**
 * 使用原用户消息及附件。当前模型不支持原附件时返回 422。
 * @summary 幂等重新生成普通对话的最新回复，真实引擎要求 expectedTarget
 */
export const useRegenerateRun = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof regenerateRun>>,
      TError,
      RegenerateRunMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof regenerateRun>>,
  TError,
  RegenerateRunMutationVariables,
  TContext
> => {
  return useMutation(getRegenerateRunMutationOptions(options), queryClient)
}

export const getCancelRunUrl = (id: string) => {
  return `/runs/${encodeURIComponent(String(id))}/cancel`
}

/**
 * @summary 幂等请求取消，cancelling 不表示已结束
 */
export const cancelRun = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<Run> => {
  return httpFetch<Run>(getCancelRunUrl(id), {
    ...options,
    method: 'POST',
    schema: Run,
  })
}

export const getCancelRunMutationKey = () => ['cancelRun'] as const

export const getCancelRunMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof cancelRun>>,
    TError,
    CancelRunMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof cancelRun>>,
  TError,
  CancelRunMutationVariables,
  TContext
> => {
  const mutationKey = getCancelRunMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof cancelRun>>,
    CancelRunMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return cancelRun(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type CancelRunMutationResult = NonNullable<Awaited<ReturnType<typeof cancelRun>>>

export type CancelRunMutationError = ErrorType<ApiError>
export type CancelRunMutationVariables = { id: string }

/** @summary 幂等请求取消，cancelling 不表示已结束 */
export const useCancelRun = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof cancelRun>>,
      TError,
      CancelRunMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof cancelRun>>,
  TError,
  CancelRunMutationVariables,
  TContext
> => {
  return useMutation(getCancelRunMutationOptions(options), queryClient)
}

export const getDecideApprovalUrl = (id: string) => {
  return `/runs/${encodeURIComponent(String(id))}/approval`
}

/**
 * @summary 提交工具审批决定，重复或已失效的审批返回 409
 */
export const decideApproval = async (
  id: string,
  approvalRequest: ApprovalRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<void> => {
  return httpFetch<void>(getDecideApprovalUrl(id), {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(approvalRequest),
  })
}

export const getDecideApprovalMutationKey = () => ['decideApproval'] as const

export const getDecideApprovalMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof decideApproval>>,
    TError,
    DecideApprovalMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof decideApproval>>,
  TError,
  DecideApprovalMutationVariables,
  TContext
> => {
  const mutationKey = getDecideApprovalMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof decideApproval>>,
    DecideApprovalMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return decideApproval(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type DecideApprovalMutationResult = NonNullable<Awaited<ReturnType<typeof decideApproval>>>
export type DecideApprovalMutationBody = ApprovalRequest
export type DecideApprovalMutationError = ErrorType<ApiError>
export type DecideApprovalMutationVariables = { id: string; data: ApprovalRequest }

/** @summary 提交工具审批决定，重复或已失效的审批返回 409 */
export const useDecideApproval = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof decideApproval>>,
      TError,
      DecideApprovalMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof decideApproval>>,
  TError,
  DecideApprovalMutationVariables,
  TContext
> => {
  return useMutation(getDecideApprovalMutationOptions(options), queryClient)
}

export const getCreateRunSteerUrl = (id: string) => {
  return `/runs/${encodeURIComponent(String(id))}/steers`
}

/**
 * @summary 向运行中的任务提交同轮直接插话（立即中止当前轮次并开启新轮次，支持 requestId 幂等）
 */
export const createRunSteer = async (
  id: string,
  createRunSteerRequest: CreateRunSteerRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<CreateRunSteerResponse> => {
  return httpFetch<CreateRunSteerResponse>(getCreateRunSteerUrl(id), {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(createRunSteerRequest),
    schema: CreateRunSteerResponse,
  })
}

export const getCreateRunSteerMutationKey = () => ['createRunSteer'] as const

export const getCreateRunSteerMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createRunSteer>>,
    TError,
    CreateRunSteerMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof createRunSteer>>,
  TError,
  CreateRunSteerMutationVariables,
  TContext
> => {
  const mutationKey = getCreateRunSteerMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof createRunSteer>>,
    CreateRunSteerMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return createRunSteer(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type CreateRunSteerMutationResult = NonNullable<Awaited<ReturnType<typeof createRunSteer>>>
export type CreateRunSteerMutationBody = CreateRunSteerRequest
export type CreateRunSteerMutationError = ErrorType<ApiError>
export type CreateRunSteerMutationVariables = { id: string; data: CreateRunSteerRequest }

/** @summary 向运行中的任务提交同轮直接插话（立即中止当前轮次并开启新轮次，支持 requestId 幂等） */
export const useCreateRunSteer = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof createRunSteer>>,
      TError,
      CreateRunSteerMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof createRunSteer>>,
  TError,
  CreateRunSteerMutationVariables,
  TContext
> => {
  return useMutation(getCreateRunSteerMutationOptions(options), queryClient)
}

export const getListModelAdaptersUrl = () => {
  return `/model-adapters`
}

/**
 * @summary 读取支持的协议和认证方式
 */
export const listModelAdapters = async (
  options?: Parameters<typeof httpFetch>[1],
): Promise<ModelAdapters> => {
  return httpFetch<ModelAdapters>(getListModelAdaptersUrl(), {
    ...options,
    method: 'GET',
    schema: ModelAdapters,
  })
}

export const getListModelAdaptersQueryKey = () => {
  return [`/model-adapters`] as const
}

export const getListModelAdaptersQueryOptions = <
  TData = Awaited<ReturnType<typeof listModelAdapters>>,
  TError = ErrorType<ApiError>,
>(options?: {
  query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listModelAdapters>>, TError, TData>>
  request?: SecondParameter<typeof httpFetch>
}) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getListModelAdaptersQueryKey()

  const queryFn: QueryFunction<Awaited<ReturnType<typeof listModelAdapters>>> = ({ signal }) =>
    listModelAdapters({ signal, ...requestOptions })

  return { queryKey, queryFn, ...queryOptions } as UseQueryOptions<
    Awaited<ReturnType<typeof listModelAdapters>>,
    TError,
    TData
  > & { queryKey: DataTag<QueryKey, TData, TError> }
}

export type ListModelAdaptersQueryResult = NonNullable<
  Awaited<ReturnType<typeof listModelAdapters>>
>
export type ListModelAdaptersQueryError = ErrorType<ApiError>

/** @summary 读取支持的协议和认证方式 */
export function useListModelAdapters<
  TData = Awaited<ReturnType<typeof listModelAdapters>>,
  TError = ErrorType<ApiError>,
>(
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof listModelAdapters>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof listModelAdapters>>,
          TError,
          Awaited<ReturnType<typeof listModelAdapters>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取支持的协议和认证方式 */
export function useListModelAdapters<
  TData = Awaited<ReturnType<typeof listModelAdapters>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listModelAdapters>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof listModelAdapters>>,
          TError,
          Awaited<ReturnType<typeof listModelAdapters>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取支持的协议和认证方式 */
export function useListModelAdapters<
  TData = Awaited<ReturnType<typeof listModelAdapters>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listModelAdapters>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取支持的协议和认证方式 */
export function useListModelAdapters<
  TData = Awaited<ReturnType<typeof listModelAdapters>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listModelAdapters>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getListModelAdaptersQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getGetProvidersUrl = () => {
  return `/model-providers`
}

/**
 * @summary 读取脱敏供应商实例、默认选择及登录进度，不访问上游
 */
export const getProviders = async (
  options?: Parameters<typeof httpFetch>[1],
): Promise<ProvidersState> => {
  return httpFetch<ProvidersState>(getGetProvidersUrl(), {
    ...options,
    method: 'GET',
    schema: ProvidersState,
  })
}

export const getGetProvidersQueryKey = () => {
  return [`/model-providers`] as const
}

export const getGetProvidersQueryOptions = <
  TData = Awaited<ReturnType<typeof getProviders>>,
  TError = ErrorType<ApiError>,
>(options?: {
  query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getProviders>>, TError, TData>>
  request?: SecondParameter<typeof httpFetch>
}) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetProvidersQueryKey()

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getProviders>>> = ({ signal }) =>
    getProviders({ signal, ...requestOptions })

  return { queryKey, queryFn, ...queryOptions } as UseQueryOptions<
    Awaited<ReturnType<typeof getProviders>>,
    TError,
    TData
  > & { queryKey: DataTag<QueryKey, TData, TError> }
}

export type GetProvidersQueryResult = NonNullable<Awaited<ReturnType<typeof getProviders>>>
export type GetProvidersQueryError = ErrorType<ApiError>

/** @summary 读取脱敏供应商实例、默认选择及登录进度，不访问上游 */
export function useGetProviders<
  TData = Awaited<ReturnType<typeof getProviders>>,
  TError = ErrorType<ApiError>,
>(
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof getProviders>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getProviders>>,
          TError,
          Awaited<ReturnType<typeof getProviders>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取脱敏供应商实例、默认选择及登录进度，不访问上游 */
export function useGetProviders<
  TData = Awaited<ReturnType<typeof getProviders>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getProviders>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getProviders>>,
          TError,
          Awaited<ReturnType<typeof getProviders>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取脱敏供应商实例、默认选择及登录进度，不访问上游 */
export function useGetProviders<
  TData = Awaited<ReturnType<typeof getProviders>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getProviders>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取脱敏供应商实例、默认选择及登录进度，不访问上游 */
export function useGetProviders<
  TData = Awaited<ReturnType<typeof getProviders>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getProviders>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetProvidersQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getCreateProviderUrl = () => {
  return `/model-providers`
}

/**
 * @summary 创建端点或 ChatGPT 账号实例，不修改默认选择
 */
export const createProvider = async (
  createProviderRequest: CreateProviderRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ProvidersState> => {
  return httpFetch<ProvidersState>(getCreateProviderUrl(), {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(createProviderRequest),
    schema: ProvidersState,
  })
}

export const getCreateProviderMutationKey = () => ['createProvider'] as const

export const getCreateProviderMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createProvider>>,
    TError,
    CreateProviderMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof createProvider>>,
  TError,
  CreateProviderMutationVariables,
  TContext
> => {
  const mutationKey = getCreateProviderMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof createProvider>>,
    CreateProviderMutationVariables
  > = (props) => {
    const { data } = props ?? {}

    return createProvider(data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type CreateProviderMutationResult = NonNullable<Awaited<ReturnType<typeof createProvider>>>
export type CreateProviderMutationBody = CreateProviderRequest
export type CreateProviderMutationError = ErrorType<ApiError>
export type CreateProviderMutationVariables = { data: CreateProviderRequest }

/** @summary 创建端点或 ChatGPT 账号实例，不修改默认选择 */
export const useCreateProvider = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof createProvider>>,
      TError,
      CreateProviderMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof createProvider>>,
  TError,
  CreateProviderMutationVariables,
  TContext
> => {
  return useMutation(getCreateProviderMutationOptions(options), queryClient)
}

export const getUpdateProviderUrl = (id: string) => {
  return `/model-providers/${encodeURIComponent(String(id))}`
}

/**
 * @summary 更新端点完整配置及可选凭据
 */
export const updateProvider = async (
  id: string,
  saveProviderRequest: SaveProviderRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ProvidersState> => {
  return httpFetch<ProvidersState>(getUpdateProviderUrl(id), {
    ...options,
    method: 'PATCH',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(saveProviderRequest),
    schema: ProvidersState,
  })
}

export const getUpdateProviderMutationKey = () => ['updateProvider'] as const

export const getUpdateProviderMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateProvider>>,
    TError,
    UpdateProviderMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof updateProvider>>,
  TError,
  UpdateProviderMutationVariables,
  TContext
> => {
  const mutationKey = getUpdateProviderMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof updateProvider>>,
    UpdateProviderMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return updateProvider(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type UpdateProviderMutationResult = NonNullable<Awaited<ReturnType<typeof updateProvider>>>
export type UpdateProviderMutationBody = SaveProviderRequest
export type UpdateProviderMutationError = ErrorType<ApiError>
export type UpdateProviderMutationVariables = { id: string; data: SaveProviderRequest }

/** @summary 更新端点完整配置及可选凭据 */
export const useUpdateProvider = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof updateProvider>>,
      TError,
      UpdateProviderMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof updateProvider>>,
  TError,
  UpdateProviderMutationVariables,
  TContext
> => {
  return useMutation(getUpdateProviderMutationOptions(options), queryClient)
}

export const getDeleteProviderUrl = (id: string) => {
  return `/model-providers/${encodeURIComponent(String(id))}`
}

/**
 * @summary 删除实例，清空引用它的默认选择，不自动选择替代实例
 */
export const deleteProvider = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ProvidersState> => {
  return httpFetch<ProvidersState>(getDeleteProviderUrl(id), {
    ...options,
    method: 'DELETE',
    schema: ProvidersState,
  })
}

export const getDeleteProviderMutationKey = () => ['deleteProvider'] as const

export const getDeleteProviderMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof deleteProvider>>,
    TError,
    DeleteProviderMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof deleteProvider>>,
  TError,
  DeleteProviderMutationVariables,
  TContext
> => {
  const mutationKey = getDeleteProviderMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof deleteProvider>>,
    DeleteProviderMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return deleteProvider(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type DeleteProviderMutationResult = NonNullable<Awaited<ReturnType<typeof deleteProvider>>>

export type DeleteProviderMutationError = ErrorType<ApiError>
export type DeleteProviderMutationVariables = { id: string }

/** @summary 删除实例，清空引用它的默认选择，不自动选择替代实例 */
export const useDeleteProvider = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof deleteProvider>>,
      TError,
      DeleteProviderMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof deleteProvider>>,
  TError,
  DeleteProviderMutationVariables,
  TContext
> => {
  return useMutation(getDeleteProviderMutationOptions(options), queryClient)
}

export const getListProviderModelsUrl = (id: string) => {
  return `/model-providers/${encodeURIComponent(String(id))}/models`
}

/**
 * @summary 只读本地模型目录，不访问上游
 */
export const listProviderModels = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ModelDefinitions> => {
  return httpFetch<ModelDefinitions>(getListProviderModelsUrl(id), {
    ...options,
    method: 'GET',
    schema: ModelDefinitions,
  })
}

export const getListProviderModelsQueryKey = (id: string) => {
  return [`/model-providers/${id}/models`] as const
}

export const getListProviderModelsQueryOptions = <
  TData = Awaited<ReturnType<typeof listProviderModels>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listProviderModels>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getListProviderModelsQueryKey(id)

  const queryFn: QueryFunction<Awaited<ReturnType<typeof listProviderModels>>> = ({ signal }) =>
    listProviderModels(id, { signal, ...requestOptions })

  return {
    queryKey,
    queryFn,
    enabled: id !== null && id !== undefined,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof listProviderModels>>, TError, TData> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }
}

export type ListProviderModelsQueryResult = NonNullable<
  Awaited<ReturnType<typeof listProviderModels>>
>
export type ListProviderModelsQueryError = ErrorType<ApiError>

/** @summary 只读本地模型目录，不访问上游 */
export function useListProviderModels<
  TData = Awaited<ReturnType<typeof listProviderModels>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof listProviderModels>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof listProviderModels>>,
          TError,
          Awaited<ReturnType<typeof listProviderModels>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 只读本地模型目录，不访问上游 */
export function useListProviderModels<
  TData = Awaited<ReturnType<typeof listProviderModels>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<
      UseQueryOptions<Awaited<ReturnType<typeof listProviderModels>>, TError, TData>
    > &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof listProviderModels>>,
          TError,
          Awaited<ReturnType<typeof listProviderModels>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 只读本地模型目录，不访问上游 */
export function useListProviderModels<
  TData = Awaited<ReturnType<typeof listProviderModels>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listProviderModels>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 只读本地模型目录，不访问上游 */
export function useListProviderModels<
  TData = Awaited<ReturnType<typeof listProviderModels>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof listProviderModels>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getListProviderModelsQueryOptions(id, options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getRefreshProviderModelsUrl = (id: string) => {
  return `/model-providers/${encodeURIComponent(String(id))}/models/refresh`
}

/**
 * @summary 显式请求上游模型目录，保留手填模型
 */
export const refreshProviderModels = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ModelDefinitions> => {
  return httpFetch<ModelDefinitions>(getRefreshProviderModelsUrl(id), {
    ...options,
    method: 'POST',
    schema: ModelDefinitions,
  })
}

export const getRefreshProviderModelsMutationKey = () => ['refreshProviderModels'] as const

export const getRefreshProviderModelsMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof refreshProviderModels>>,
    TError,
    RefreshProviderModelsMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof refreshProviderModels>>,
  TError,
  RefreshProviderModelsMutationVariables,
  TContext
> => {
  const mutationKey = getRefreshProviderModelsMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof refreshProviderModels>>,
    RefreshProviderModelsMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return refreshProviderModels(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type RefreshProviderModelsMutationResult = NonNullable<
  Awaited<ReturnType<typeof refreshProviderModels>>
>

export type RefreshProviderModelsMutationError = ErrorType<ApiError>
export type RefreshProviderModelsMutationVariables = { id: string }

/** @summary 显式请求上游模型目录，保留手填模型 */
export const useRefreshProviderModels = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof refreshProviderModels>>,
      TError,
      RefreshProviderModelsMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof refreshProviderModels>>,
  TError,
  RefreshProviderModelsMutationVariables,
  TContext
> => {
  return useMutation(getRefreshProviderModelsMutationOptions(options), queryClient)
}

export const getTestProviderUrl = (id: string) => {
  return `/model-providers/${encodeURIComponent(String(id))}/test`
}

/**
 * @summary 测试指定模型，不创建会话或修改聊天上下文
 */
export const testProvider = async (
  id: string,
  providerTestRequest: ProviderTestRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<void> => {
  return httpFetch<void>(getTestProviderUrl(id), {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(providerTestRequest),
  })
}

export const getTestProviderMutationKey = () => ['testProvider'] as const

export const getTestProviderMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof testProvider>>,
    TError,
    TestProviderMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof testProvider>>,
  TError,
  TestProviderMutationVariables,
  TContext
> => {
  const mutationKey = getTestProviderMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof testProvider>>,
    TestProviderMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return testProvider(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type TestProviderMutationResult = NonNullable<Awaited<ReturnType<typeof testProvider>>>
export type TestProviderMutationBody = ProviderTestRequest
export type TestProviderMutationError = ErrorType<ApiError>
export type TestProviderMutationVariables = { id: string; data: ProviderTestRequest }

/** @summary 测试指定模型，不创建会话或修改聊天上下文 */
export const useTestProvider = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof testProvider>>,
      TError,
      TestProviderMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof testProvider>>,
  TError,
  TestProviderMutationVariables,
  TContext
> => {
  return useMutation(getTestProviderMutationOptions(options), queryClient)
}

export const getGetModelStatusUrl = (params: GetModelStatusParams) => {
  const normalizedParams = new URLSearchParams()

  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined) {
      normalizedParams.append(key, value === null ? 'null' : String(value))
    }
  })

  const stringifiedParams = normalizedParams.toString()

  return stringifiedParams.length > 0 ? `/model?${stringifiedParams}` : `/model`
}

/**
 * @summary 读取指定模型的可用状态，供未发送的草稿使用
 */
export const getModelStatus = async (
  params: GetModelStatusParams,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ModelStatus> => {
  return httpFetch<ModelStatus>(getGetModelStatusUrl(params), {
    ...options,
    method: 'GET',
    schema: ModelStatus,
  })
}

export const getGetModelStatusQueryKey = (params?: GetModelStatusParams) => {
  return [`/model`, ...(params ? [params] : [])] as const
}

export const getGetModelStatusQueryOptions = <
  TData = Awaited<ReturnType<typeof getModelStatus>>,
  TError = ErrorType<ApiError>,
>(
  params: GetModelStatusParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getModelStatus>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetModelStatusQueryKey(params)

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getModelStatus>>> = ({ signal }) =>
    getModelStatus(params, { signal, ...requestOptions })

  return { queryKey, queryFn, ...queryOptions } as UseQueryOptions<
    Awaited<ReturnType<typeof getModelStatus>>,
    TError,
    TData
  > & { queryKey: DataTag<QueryKey, TData, TError> }
}

export type GetModelStatusQueryResult = NonNullable<Awaited<ReturnType<typeof getModelStatus>>>
export type GetModelStatusQueryError = ErrorType<ApiError>

/** @summary 读取指定模型的可用状态，供未发送的草稿使用 */
export function useGetModelStatus<
  TData = Awaited<ReturnType<typeof getModelStatus>>,
  TError = ErrorType<ApiError>,
>(
  params: GetModelStatusParams,
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof getModelStatus>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getModelStatus>>,
          TError,
          Awaited<ReturnType<typeof getModelStatus>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取指定模型的可用状态，供未发送的草稿使用 */
export function useGetModelStatus<
  TData = Awaited<ReturnType<typeof getModelStatus>>,
  TError = ErrorType<ApiError>,
>(
  params: GetModelStatusParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getModelStatus>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getModelStatus>>,
          TError,
          Awaited<ReturnType<typeof getModelStatus>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取指定模型的可用状态，供未发送的草稿使用 */
export function useGetModelStatus<
  TData = Awaited<ReturnType<typeof getModelStatus>>,
  TError = ErrorType<ApiError>,
>(
  params: GetModelStatusParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getModelStatus>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取指定模型的可用状态，供未发送的草稿使用 */
export function useGetModelStatus<
  TData = Awaited<ReturnType<typeof getModelStatus>>,
  TError = ErrorType<ApiError>,
>(
  params: GetModelStatusParams,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getModelStatus>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetModelStatusQueryOptions(params, options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getSelectDefaultModelUrl = () => {
  return `/model`
}

/**
 * @summary 设置新会话默认模型，不改变已有会话绑定
 */
export const selectDefaultModel = async (
  modelRef: ModelRef,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ProvidersState> => {
  return httpFetch<ProvidersState>(getSelectDefaultModelUrl(), {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(modelRef),
    schema: ProvidersState,
  })
}

export const getSelectDefaultModelMutationKey = () => ['selectDefaultModel'] as const

export const getSelectDefaultModelMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof selectDefaultModel>>,
    TError,
    SelectDefaultModelMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof selectDefaultModel>>,
  TError,
  SelectDefaultModelMutationVariables,
  TContext
> => {
  const mutationKey = getSelectDefaultModelMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof selectDefaultModel>>,
    SelectDefaultModelMutationVariables
  > = (props) => {
    const { data } = props ?? {}

    return selectDefaultModel(data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type SelectDefaultModelMutationResult = NonNullable<
  Awaited<ReturnType<typeof selectDefaultModel>>
>
export type SelectDefaultModelMutationBody = ModelRef
export type SelectDefaultModelMutationError = ErrorType<ApiError>
export type SelectDefaultModelMutationVariables = { data: ModelRef }

/** @summary 设置新会话默认模型，不改变已有会话绑定 */
export const useSelectDefaultModel = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof selectDefaultModel>>,
      TError,
      SelectDefaultModelMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof selectDefaultModel>>,
  TError,
  SelectDefaultModelMutationVariables,
  TContext
> => {
  return useMutation(getSelectDefaultModelMutationOptions(options), queryClient)
}

export const getBeginProviderLoginUrl = (id: string) => {
  return `/model-providers/${encodeURIComponent(String(id))}/auth/attempts`
}

/**
 * @summary 为指定 ChatGPT 实例开始授权，不修改默认选择
 */
export const beginProviderLogin = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ChatGPTLogin> => {
  return httpFetch<ChatGPTLogin>(getBeginProviderLoginUrl(id), {
    ...options,
    method: 'POST',
    schema: ChatGPTLogin,
  })
}

export const getBeginProviderLoginMutationKey = () => ['beginProviderLogin'] as const

export const getBeginProviderLoginMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof beginProviderLogin>>,
    TError,
    BeginProviderLoginMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof beginProviderLogin>>,
  TError,
  BeginProviderLoginMutationVariables,
  TContext
> => {
  const mutationKey = getBeginProviderLoginMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof beginProviderLogin>>,
    BeginProviderLoginMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return beginProviderLogin(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type BeginProviderLoginMutationResult = NonNullable<
  Awaited<ReturnType<typeof beginProviderLogin>>
>

export type BeginProviderLoginMutationError = ErrorType<ApiError>
export type BeginProviderLoginMutationVariables = { id: string }

/** @summary 为指定 ChatGPT 实例开始授权，不修改默认选择 */
export const useBeginProviderLogin = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof beginProviderLogin>>,
      TError,
      BeginProviderLoginMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof beginProviderLogin>>,
  TError,
  BeginProviderLoginMutationVariables,
  TContext
> => {
  return useMutation(getBeginProviderLoginMutationOptions(options), queryClient)
}

export const getLogoutProviderUrl = (id: string) => {
  return `/model-providers/${encodeURIComponent(String(id))}/auth/logout`
}

/**
 * @summary 注销指定实例，只取消它的活动任务
 */
export const logoutProvider = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<LogoutResult> => {
  return httpFetch<LogoutResult>(getLogoutProviderUrl(id), {
    ...options,
    method: 'POST',
    schema: LogoutResult,
  })
}

export const getLogoutProviderMutationKey = () => ['logoutProvider'] as const

export const getLogoutProviderMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof logoutProvider>>,
    TError,
    LogoutProviderMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof logoutProvider>>,
  TError,
  LogoutProviderMutationVariables,
  TContext
> => {
  const mutationKey = getLogoutProviderMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof logoutProvider>>,
    LogoutProviderMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return logoutProvider(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type LogoutProviderMutationResult = NonNullable<Awaited<ReturnType<typeof logoutProvider>>>

export type LogoutProviderMutationError = ErrorType<ApiError>
export type LogoutProviderMutationVariables = { id: string }

/** @summary 注销指定实例，只取消它的活动任务 */
export const useLogoutProvider = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof logoutProvider>>,
      TError,
      LogoutProviderMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof logoutProvider>>,
  TError,
  LogoutProviderMutationVariables,
  TContext
> => {
  return useMutation(getLogoutProviderMutationOptions(options), queryClient)
}

export const getGetLoginAttemptUrl = (id: string) => {
  return `/model-auth-attempts/${encodeURIComponent(String(id))}`
}

/**
 * @summary 读取登录进度，旧尝试返回 404 login_not_found
 */
export const getLoginAttempt = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<ChatGPTLogin> => {
  return httpFetch<ChatGPTLogin>(getGetLoginAttemptUrl(id), {
    ...options,
    method: 'GET',
    schema: ChatGPTLogin,
  })
}

export const getGetLoginAttemptQueryKey = (id: string) => {
  return [`/model-auth-attempts/${id}`] as const
}

export const getGetLoginAttemptQueryOptions = <
  TData = Awaited<ReturnType<typeof getLoginAttempt>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getLoginAttempt>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetLoginAttemptQueryKey(id)

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getLoginAttempt>>> = ({ signal }) =>
    getLoginAttempt(id, { signal, ...requestOptions })

  return {
    queryKey,
    queryFn,
    enabled: id !== null && id !== undefined,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof getLoginAttempt>>, TError, TData> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }
}

export type GetLoginAttemptQueryResult = NonNullable<Awaited<ReturnType<typeof getLoginAttempt>>>
export type GetLoginAttemptQueryError = ErrorType<ApiError>

/** @summary 读取登录进度，旧尝试返回 404 login_not_found */
export function useGetLoginAttempt<
  TData = Awaited<ReturnType<typeof getLoginAttempt>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof getLoginAttempt>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getLoginAttempt>>,
          TError,
          Awaited<ReturnType<typeof getLoginAttempt>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取登录进度，旧尝试返回 404 login_not_found */
export function useGetLoginAttempt<
  TData = Awaited<ReturnType<typeof getLoginAttempt>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getLoginAttempt>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getLoginAttempt>>,
          TError,
          Awaited<ReturnType<typeof getLoginAttempt>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取登录进度，旧尝试返回 404 login_not_found */
export function useGetLoginAttempt<
  TData = Awaited<ReturnType<typeof getLoginAttempt>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getLoginAttempt>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取登录进度，旧尝试返回 404 login_not_found */
export function useGetLoginAttempt<
  TData = Awaited<ReturnType<typeof getLoginAttempt>>,
  TError = ErrorType<ApiError>,
>(
  id: string,
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getLoginAttempt>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetLoginAttemptQueryOptions(id, options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getCancelLoginAttemptUrl = (id: string) => {
  return `/model-auth-attempts/${encodeURIComponent(String(id))}/cancel`
}

/**
 * @summary 取消登录，旧尝试返回 404 login_not_found
 */
export const cancelLoginAttempt = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<void> => {
  return httpFetch<void>(getCancelLoginAttemptUrl(id), {
    ...options,
    method: 'POST',
  })
}

export const getCancelLoginAttemptMutationKey = () => ['cancelLoginAttempt'] as const

export const getCancelLoginAttemptMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof cancelLoginAttempt>>,
    TError,
    CancelLoginAttemptMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof cancelLoginAttempt>>,
  TError,
  CancelLoginAttemptMutationVariables,
  TContext
> => {
  const mutationKey = getCancelLoginAttemptMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof cancelLoginAttempt>>,
    CancelLoginAttemptMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return cancelLoginAttempt(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type CancelLoginAttemptMutationResult = NonNullable<
  Awaited<ReturnType<typeof cancelLoginAttempt>>
>

export type CancelLoginAttemptMutationError = ErrorType<ApiError>
export type CancelLoginAttemptMutationVariables = { id: string }

/** @summary 取消登录，旧尝试返回 404 login_not_found */
export const useCancelLoginAttempt = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof cancelLoginAttempt>>,
      TError,
      CancelLoginAttemptMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof cancelLoginAttempt>>,
  TError,
  CancelLoginAttemptMutationVariables,
  TContext
> => {
  return useMutation(getCancelLoginAttemptMutationOptions(options), queryClient)
}

export const getGetMcpServersUrl = () => {
  return `/mcp-servers`
}

/**
 * @summary 读取脱敏 MCP 服务器列表与本地工具缓存，不触发远端连接或进程启动
 */
export const getMcpServers = async (
  options?: Parameters<typeof httpFetch>[1],
): Promise<McpServersState> => {
  return httpFetch<McpServersState>(getGetMcpServersUrl(), {
    ...options,
    method: 'GET',
    schema: McpServersState,
  })
}

export const getGetMcpServersQueryKey = () => {
  return [`/mcp-servers`] as const
}

export const getGetMcpServersQueryOptions = <
  TData = Awaited<ReturnType<typeof getMcpServers>>,
  TError = ErrorType<ApiError>,
>(options?: {
  query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getMcpServers>>, TError, TData>>
  request?: SecondParameter<typeof httpFetch>
}) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetMcpServersQueryKey()

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getMcpServers>>> = ({ signal }) =>
    getMcpServers({ signal, ...requestOptions })

  return { queryKey, queryFn, ...queryOptions } as UseQueryOptions<
    Awaited<ReturnType<typeof getMcpServers>>,
    TError,
    TData
  > & { queryKey: DataTag<QueryKey, TData, TError> }
}

export type GetMcpServersQueryResult = NonNullable<Awaited<ReturnType<typeof getMcpServers>>>
export type GetMcpServersQueryError = ErrorType<ApiError>

/** @summary 读取脱敏 MCP 服务器列表与本地工具缓存，不触发远端连接或进程启动 */
export function useGetMcpServers<
  TData = Awaited<ReturnType<typeof getMcpServers>>,
  TError = ErrorType<ApiError>,
>(
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof getMcpServers>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getMcpServers>>,
          TError,
          Awaited<ReturnType<typeof getMcpServers>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取脱敏 MCP 服务器列表与本地工具缓存，不触发远端连接或进程启动 */
export function useGetMcpServers<
  TData = Awaited<ReturnType<typeof getMcpServers>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getMcpServers>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getMcpServers>>,
          TError,
          Awaited<ReturnType<typeof getMcpServers>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取脱敏 MCP 服务器列表与本地工具缓存，不触发远端连接或进程启动 */
export function useGetMcpServers<
  TData = Awaited<ReturnType<typeof getMcpServers>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getMcpServers>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取脱敏 MCP 服务器列表与本地工具缓存，不触发远端连接或进程启动 */
export function useGetMcpServers<
  TData = Awaited<ReturnType<typeof getMcpServers>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getMcpServers>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetMcpServersQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getCreateMcpServerUrl = () => {
  return `/mcp-servers`
}

/**
 * @summary 新增 MCP 服务器配置，不自动发起连接
 */
export const createMcpServer = async (
  saveMcpServerRequest: SaveMcpServerRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<McpServersState> => {
  return httpFetch<McpServersState>(getCreateMcpServerUrl(), {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(saveMcpServerRequest),
    schema: McpServersState,
  })
}

export const getCreateMcpServerMutationKey = () => ['createMcpServer'] as const

export const getCreateMcpServerMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createMcpServer>>,
    TError,
    CreateMcpServerMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof createMcpServer>>,
  TError,
  CreateMcpServerMutationVariables,
  TContext
> => {
  const mutationKey = getCreateMcpServerMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof createMcpServer>>,
    CreateMcpServerMutationVariables
  > = (props) => {
    const { data } = props ?? {}

    return createMcpServer(data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type CreateMcpServerMutationResult = NonNullable<Awaited<ReturnType<typeof createMcpServer>>>
export type CreateMcpServerMutationBody = SaveMcpServerRequest
export type CreateMcpServerMutationError = ErrorType<ApiError>
export type CreateMcpServerMutationVariables = { data: SaveMcpServerRequest }

/** @summary 新增 MCP 服务器配置，不自动发起连接 */
export const useCreateMcpServer = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof createMcpServer>>,
      TError,
      CreateMcpServerMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof createMcpServer>>,
  TError,
  CreateMcpServerMutationVariables,
  TContext
> => {
  return useMutation(getCreateMcpServerMutationOptions(options), queryClient)
}

export const getUpdateMcpServerUrl = (id: string) => {
  return `/mcp-servers/${encodeURIComponent(String(id))}`
}

/**
 * @summary 更新 MCP 服务器完整配置与可选敏感参数
 */
export const updateMcpServer = async (
  id: string,
  saveMcpServerRequest: SaveMcpServerRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<McpServersState> => {
  return httpFetch<McpServersState>(getUpdateMcpServerUrl(id), {
    ...options,
    method: 'PATCH',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(saveMcpServerRequest),
    schema: McpServersState,
  })
}

export const getUpdateMcpServerMutationKey = () => ['updateMcpServer'] as const

export const getUpdateMcpServerMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateMcpServer>>,
    TError,
    UpdateMcpServerMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof updateMcpServer>>,
  TError,
  UpdateMcpServerMutationVariables,
  TContext
> => {
  const mutationKey = getUpdateMcpServerMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof updateMcpServer>>,
    UpdateMcpServerMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return updateMcpServer(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type UpdateMcpServerMutationResult = NonNullable<Awaited<ReturnType<typeof updateMcpServer>>>
export type UpdateMcpServerMutationBody = SaveMcpServerRequest
export type UpdateMcpServerMutationError = ErrorType<ApiError>
export type UpdateMcpServerMutationVariables = { id: string; data: SaveMcpServerRequest }

/** @summary 更新 MCP 服务器完整配置与可选敏感参数 */
export const useUpdateMcpServer = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof updateMcpServer>>,
      TError,
      UpdateMcpServerMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof updateMcpServer>>,
  TError,
  UpdateMcpServerMutationVariables,
  TContext
> => {
  return useMutation(getUpdateMcpServerMutationOptions(options), queryClient)
}

export const getDeleteMcpServerUrl = (id: string) => {
  return `/mcp-servers/${encodeURIComponent(String(id))}`
}

/**
 * @summary 删除 MCP 服务器，并移除项目和会话中对该服务器的勾选引用
 */
export const deleteMcpServer = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<McpServersState> => {
  return httpFetch<McpServersState>(getDeleteMcpServerUrl(id), {
    ...options,
    method: 'DELETE',
    schema: McpServersState,
  })
}

export const getDeleteMcpServerMutationKey = () => ['deleteMcpServer'] as const

export const getDeleteMcpServerMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof deleteMcpServer>>,
    TError,
    DeleteMcpServerMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof deleteMcpServer>>,
  TError,
  DeleteMcpServerMutationVariables,
  TContext
> => {
  const mutationKey = getDeleteMcpServerMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof deleteMcpServer>>,
    DeleteMcpServerMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return deleteMcpServer(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type DeleteMcpServerMutationResult = NonNullable<Awaited<ReturnType<typeof deleteMcpServer>>>

export type DeleteMcpServerMutationError = ErrorType<ApiError>
export type DeleteMcpServerMutationVariables = { id: string }

/** @summary 删除 MCP 服务器，并移除项目和会话中对该服务器的勾选引用 */
export const useDeleteMcpServer = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof deleteMcpServer>>,
      TError,
      DeleteMcpServerMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof deleteMcpServer>>,
  TError,
  DeleteMcpServerMutationVariables,
  TContext
> => {
  return useMutation(getDeleteMcpServerMutationOptions(options), queryClient)
}

export const getTestMcpServerUrl = (id: string) => {
  return `/mcp-servers/${encodeURIComponent(String(id))}/test`
}

/**
 * @summary 显式测试 MCP 服务器连接并刷新本地工具目录缓存
 */
export const testMcpServer = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<McpServerView> => {
  return httpFetch<McpServerView>(getTestMcpServerUrl(id), {
    ...options,
    method: 'POST',
    schema: McpServerView,
  })
}

export const getTestMcpServerMutationKey = () => ['testMcpServer'] as const

export const getTestMcpServerMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof testMcpServer>>,
    TError,
    TestMcpServerMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof testMcpServer>>,
  TError,
  TestMcpServerMutationVariables,
  TContext
> => {
  const mutationKey = getTestMcpServerMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof testMcpServer>>,
    TestMcpServerMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return testMcpServer(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type TestMcpServerMutationResult = NonNullable<Awaited<ReturnType<typeof testMcpServer>>>

export type TestMcpServerMutationError = ErrorType<ApiError>
export type TestMcpServerMutationVariables = { id: string }

/** @summary 显式测试 MCP 服务器连接并刷新本地工具目录缓存 */
export const useTestMcpServer = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof testMcpServer>>,
      TError,
      TestMcpServerMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof testMcpServer>>,
  TError,
  TestMcpServerMutationVariables,
  TContext
> => {
  return useMutation(getTestMcpServerMutationOptions(options), queryClient)
}

export const getReconnectMcpServerUrl = (id: string) => {
  return `/mcp-servers/${encodeURIComponent(String(id))}/reconnect`
}

/**
 * @summary 强制断开并重建 MCP 服务器长驻连接，同步刷新工具目录
 */
export const reconnectMcpServer = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<McpServerView> => {
  return httpFetch<McpServerView>(getReconnectMcpServerUrl(id), {
    ...options,
    method: 'POST',
    schema: McpServerView,
  })
}

export const getReconnectMcpServerMutationKey = () => ['reconnectMcpServer'] as const

export const getReconnectMcpServerMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof reconnectMcpServer>>,
    TError,
    ReconnectMcpServerMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof reconnectMcpServer>>,
  TError,
  ReconnectMcpServerMutationVariables,
  TContext
> => {
  const mutationKey = getReconnectMcpServerMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof reconnectMcpServer>>,
    ReconnectMcpServerMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return reconnectMcpServer(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type ReconnectMcpServerMutationResult = NonNullable<
  Awaited<ReturnType<typeof reconnectMcpServer>>
>

export type ReconnectMcpServerMutationError = ErrorType<ApiError>
export type ReconnectMcpServerMutationVariables = { id: string }

/** @summary 强制断开并重建 MCP 服务器长驻连接，同步刷新工具目录 */
export const useReconnectMcpServer = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof reconnectMcpServer>>,
      TError,
      ReconnectMcpServerMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof reconnectMcpServer>>,
  TError,
  ReconnectMcpServerMutationVariables,
  TContext
> => {
  return useMutation(getReconnectMcpServerMutationOptions(options), queryClient)
}

export const getGetAcpAgentsUrl = () => {
  return `/acp-agents`
}

/**
 * @summary 读取脱敏 ACP 代理配置列表，不启动外部代理进程
 */
export const getAcpAgents = async (
  options?: Parameters<typeof httpFetch>[1],
): Promise<AcpAgentsState> => {
  return httpFetch<AcpAgentsState>(getGetAcpAgentsUrl(), {
    ...options,
    method: 'GET',
    schema: AcpAgentsState,
  })
}

export const getGetAcpAgentsQueryKey = () => {
  return [`/acp-agents`] as const
}

export const getGetAcpAgentsQueryOptions = <
  TData = Awaited<ReturnType<typeof getAcpAgents>>,
  TError = ErrorType<ApiError>,
>(options?: {
  query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getAcpAgents>>, TError, TData>>
  request?: SecondParameter<typeof httpFetch>
}) => {
  const { query: queryOptions, request: requestOptions } = options ?? {}

  const queryKey = queryOptions?.queryKey ?? getGetAcpAgentsQueryKey()

  const queryFn: QueryFunction<Awaited<ReturnType<typeof getAcpAgents>>> = ({ signal }) =>
    getAcpAgents({ signal, ...requestOptions })

  return { queryKey, queryFn, ...queryOptions } as UseQueryOptions<
    Awaited<ReturnType<typeof getAcpAgents>>,
    TError,
    TData
  > & { queryKey: DataTag<QueryKey, TData, TError> }
}

export type GetAcpAgentsQueryResult = NonNullable<Awaited<ReturnType<typeof getAcpAgents>>>
export type GetAcpAgentsQueryError = ErrorType<ApiError>

/** @summary 读取脱敏 ACP 代理配置列表，不启动外部代理进程 */
export function useGetAcpAgents<
  TData = Awaited<ReturnType<typeof getAcpAgents>>,
  TError = ErrorType<ApiError>,
>(
  options: {
    query: Partial<UseQueryOptions<Awaited<ReturnType<typeof getAcpAgents>>, TError, TData>> &
      Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getAcpAgents>>,
          TError,
          Awaited<ReturnType<typeof getAcpAgents>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取脱敏 ACP 代理配置列表，不启动外部代理进程 */
export function useGetAcpAgents<
  TData = Awaited<ReturnType<typeof getAcpAgents>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getAcpAgents>>, TError, TData>> &
      Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getAcpAgents>>,
          TError,
          Awaited<ReturnType<typeof getAcpAgents>>
        >,
        'initialData'
      >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取脱敏 ACP 代理配置列表，不启动外部代理进程 */
export function useGetAcpAgents<
  TData = Awaited<ReturnType<typeof getAcpAgents>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getAcpAgents>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> }
/** @summary 读取脱敏 ACP 代理配置列表，不启动外部代理进程 */
export function useGetAcpAgents<
  TData = Awaited<ReturnType<typeof getAcpAgents>>,
  TError = ErrorType<ApiError>,
>(
  options?: {
    query?: Partial<UseQueryOptions<Awaited<ReturnType<typeof getAcpAgents>>, TError, TData>>
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, TData, TError> } {
  const queryOptions = getGetAcpAgentsQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as UseQueryResult<TData, TError> & {
    queryKey: DataTag<QueryKey, TData, TError>
  }

  return withQueryKey(query, queryOptions.queryKey)
}

export const getCreateAcpAgentUrl = () => {
  return `/acp-agents`
}

/**
 * @summary 新增 ACP 代理配置，不自动启动进程
 */
export const createAcpAgent = async (
  saveAcpAgentRequest: SaveAcpAgentRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<AcpAgentsState> => {
  return httpFetch<AcpAgentsState>(getCreateAcpAgentUrl(), {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(saveAcpAgentRequest),
    schema: AcpAgentsState,
  })
}

export const getCreateAcpAgentMutationKey = () => ['createAcpAgent'] as const

export const getCreateAcpAgentMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createAcpAgent>>,
    TError,
    CreateAcpAgentMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof createAcpAgent>>,
  TError,
  CreateAcpAgentMutationVariables,
  TContext
> => {
  const mutationKey = getCreateAcpAgentMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof createAcpAgent>>,
    CreateAcpAgentMutationVariables
  > = (props) => {
    const { data } = props ?? {}

    return createAcpAgent(data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type CreateAcpAgentMutationResult = NonNullable<Awaited<ReturnType<typeof createAcpAgent>>>
export type CreateAcpAgentMutationBody = SaveAcpAgentRequest
export type CreateAcpAgentMutationError = ErrorType<ApiError>
export type CreateAcpAgentMutationVariables = { data: SaveAcpAgentRequest }

/** @summary 新增 ACP 代理配置，不自动启动进程 */
export const useCreateAcpAgent = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof createAcpAgent>>,
      TError,
      CreateAcpAgentMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof createAcpAgent>>,
  TError,
  CreateAcpAgentMutationVariables,
  TContext
> => {
  return useMutation(getCreateAcpAgentMutationOptions(options), queryClient)
}

export const getUpdateAcpAgentUrl = (id: string) => {
  return `/acp-agents/${encodeURIComponent(String(id))}`
}

/**
 * @summary 更新 ACP 代理完整配置与可选附加环境变量
 */
export const updateAcpAgent = async (
  id: string,
  saveAcpAgentRequest: SaveAcpAgentRequest,
  options?: Parameters<typeof httpFetch>[1],
): Promise<AcpAgentsState> => {
  return httpFetch<AcpAgentsState>(getUpdateAcpAgentUrl(id), {
    ...options,
    method: 'PATCH',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(saveAcpAgentRequest),
    schema: AcpAgentsState,
  })
}

export const getUpdateAcpAgentMutationKey = () => ['updateAcpAgent'] as const

export const getUpdateAcpAgentMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateAcpAgent>>,
    TError,
    UpdateAcpAgentMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof updateAcpAgent>>,
  TError,
  UpdateAcpAgentMutationVariables,
  TContext
> => {
  const mutationKey = getUpdateAcpAgentMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof updateAcpAgent>>,
    UpdateAcpAgentMutationVariables
  > = (props) => {
    const { id, data } = props ?? {}

    return updateAcpAgent(id, data, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type UpdateAcpAgentMutationResult = NonNullable<Awaited<ReturnType<typeof updateAcpAgent>>>
export type UpdateAcpAgentMutationBody = SaveAcpAgentRequest
export type UpdateAcpAgentMutationError = ErrorType<ApiError>
export type UpdateAcpAgentMutationVariables = { id: string; data: SaveAcpAgentRequest }

/** @summary 更新 ACP 代理完整配置与可选附加环境变量 */
export const useUpdateAcpAgent = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof updateAcpAgent>>,
      TError,
      UpdateAcpAgentMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof updateAcpAgent>>,
  TError,
  UpdateAcpAgentMutationVariables,
  TContext
> => {
  return useMutation(getUpdateAcpAgentMutationOptions(options), queryClient)
}

export const getDeleteAcpAgentUrl = (id: string) => {
  return `/acp-agents/${encodeURIComponent(String(id))}`
}

/**
 * @summary 删除 ACP 代理配置并回收该配置关联的长驻进程
 */
export const deleteAcpAgent = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<AcpAgentsState> => {
  return httpFetch<AcpAgentsState>(getDeleteAcpAgentUrl(id), {
    ...options,
    method: 'DELETE',
    schema: AcpAgentsState,
  })
}

export const getDeleteAcpAgentMutationKey = () => ['deleteAcpAgent'] as const

export const getDeleteAcpAgentMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof deleteAcpAgent>>,
    TError,
    DeleteAcpAgentMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof deleteAcpAgent>>,
  TError,
  DeleteAcpAgentMutationVariables,
  TContext
> => {
  const mutationKey = getDeleteAcpAgentMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof deleteAcpAgent>>,
    DeleteAcpAgentMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return deleteAcpAgent(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type DeleteAcpAgentMutationResult = NonNullable<Awaited<ReturnType<typeof deleteAcpAgent>>>

export type DeleteAcpAgentMutationError = ErrorType<ApiError>
export type DeleteAcpAgentMutationVariables = { id: string }

/** @summary 删除 ACP 代理配置并回收该配置关联的长驻进程 */
export const useDeleteAcpAgent = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof deleteAcpAgent>>,
      TError,
      DeleteAcpAgentMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof deleteAcpAgent>>,
  TError,
  DeleteAcpAgentMutationVariables,
  TContext
> => {
  return useMutation(getDeleteAcpAgentMutationOptions(options), queryClient)
}

export const getTestAcpAgentUrl = (id: string) => {
  return `/acp-agents/${encodeURIComponent(String(id))}/test`
}

/**
 * @summary 显式探测 ACP 代理握手与协议能力
 */
export const testAcpAgent = async (
  id: string,
  options?: Parameters<typeof httpFetch>[1],
): Promise<AcpAgentView> => {
  return httpFetch<AcpAgentView>(getTestAcpAgentUrl(id), {
    ...options,
    method: 'POST',
    schema: AcpAgentView,
  })
}

export const getTestAcpAgentMutationKey = () => ['testAcpAgent'] as const

export const getTestAcpAgentMutationOptions = <
  TError = ErrorType<ApiError>,
  TContext = unknown,
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof testAcpAgent>>,
    TError,
    TestAcpAgentMutationVariables,
    TContext
  >
  request?: SecondParameter<typeof httpFetch>
}): UseMutationOptions<
  Awaited<ReturnType<typeof testAcpAgent>>,
  TError,
  TestAcpAgentMutationVariables,
  TContext
> => {
  const mutationKey = getTestAcpAgentMutationKey()
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined }

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof testAcpAgent>>,
    TestAcpAgentMutationVariables
  > = (props) => {
    const { id } = props ?? {}

    return testAcpAgent(id, requestOptions)
  }

  return { mutationFn, ...mutationOptions }
}

export type TestAcpAgentMutationResult = NonNullable<Awaited<ReturnType<typeof testAcpAgent>>>

export type TestAcpAgentMutationError = ErrorType<ApiError>
export type TestAcpAgentMutationVariables = { id: string }

/** @summary 显式探测 ACP 代理握手与协议能力 */
export const useTestAcpAgent = <TError = ErrorType<ApiError>, TContext = unknown>(
  options?: {
    mutation?: UseMutationOptions<
      Awaited<ReturnType<typeof testAcpAgent>>,
      TError,
      TestAcpAgentMutationVariables,
      TContext
    >
    request?: SecondParameter<typeof httpFetch>
  },
  queryClient?: QueryClient,
): UseMutationResult<
  Awaited<ReturnType<typeof testAcpAgent>>,
  TError,
  TestAcpAgentMutationVariables,
  TContext
> => {
  return useMutation(getTestAcpAgentMutationOptions(options), queryClient)
}
