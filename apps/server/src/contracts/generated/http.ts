// Generated from api/openapi.yaml. DO NOT EDIT.
// Run pnpm run generate:server-api.

export type { HttpPathParameters } from './types.ts'
export const API_VERSION = 1 as const
export const API_PREFIX = '/api/v1'
export const MAX_BODY_BYTES = 163840
export const MAX_CONVERSATION_TITLE_LENGTH = 100
export const ATTACHMENT_LIMITS = { totalBytes: 4194304, textBytes: 32768 } as const
export const httpOperations = {
  getMeta: {
    method: 'GET',
    path: '/meta',
    url: '/meta',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'ServiceMeta',
      default: 'ApiError',
    },
  },
  listProjects: {
    method: 'GET',
    path: '/projects',
    url: '/projects',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'Projects',
      default: 'ApiError',
    },
  },
  updateProject: {
    method: 'PATCH',
    path: '/projects/{id}',
    url: '/projects/:id(^[A-Za-z0-9_-]+$)',
    request: 'UpdateProjectRequest',
    successStatus: 200,
    responses: {
      '200': 'Project',
      default: 'ApiError',
    },
  },
  deleteProject: {
    method: 'DELETE',
    path: '/projects/{id}',
    url: '/projects/:id(^[A-Za-z0-9_-]+$)',
    request: null,
    successStatus: 204,
    responses: {
      '204': null,
      default: 'ApiError',
    },
  },
  listConversations: {
    method: 'GET',
    path: '/conversations',
    url: '/conversations',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'Conversations',
      default: 'ApiError',
    },
  },
  createConversation: {
    method: 'POST',
    path: '/conversations',
    url: '/conversations',
    request: 'CreateConversationRequest',
    successStatus: 201,
    responses: {
      '201': 'Conversation',
      default: 'ApiError',
    },
  },
  getConversation: {
    method: 'GET',
    path: '/conversations/{id}',
    url: '/conversations/:id(^[A-Za-z0-9_-]+$)',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'ConversationSnapshot',
      default: 'ApiError',
    },
  },
  updateConversation: {
    method: 'PATCH',
    path: '/conversations/{id}',
    url: '/conversations/:id(^[A-Za-z0-9_-]+$)',
    request: 'UpdateConversationRequest',
    successStatus: 200,
    responses: {
      '200': 'Conversation',
      default: 'ApiError',
    },
  },
  deleteConversation: {
    method: 'DELETE',
    path: '/conversations/{id}',
    url: '/conversations/:id(^[A-Za-z0-9_-]+$)',
    request: null,
    successStatus: 204,
    responses: {
      '204': null,
      default: 'ApiError',
    },
  },
  movePinnedConversation: {
    method: 'PUT',
    path: '/conversations/{id}/pin-order',
    url: '/conversations/:id(^[A-Za-z0-9_-]+$)/pin-order',
    request: 'MovePinnedConversationRequest',
    successStatus: 200,
    responses: {
      '200': 'Conversations',
      '409': 'ApiError',
      default: 'ApiError',
    },
  },
  selectConversationModel: {
    method: 'PUT',
    path: '/conversations/{id}/model',
    url: '/conversations/:id(^[A-Za-z0-9_-]+$)/model',
    request: 'ModelRef',
    successStatus: 200,
    responses: {
      '200': 'ConversationSnapshot',
      default: 'ApiError',
    },
  },
  startRun: {
    method: 'POST',
    path: '/conversations/{id}/runs',
    url: '/conversations/:id(^[A-Za-z0-9_-]+$)/runs',
    request: 'StartRunRequest',
    successStatus: 202,
    responses: {
      '202': 'Run',
      '422': 'ApiError',
      default: 'ApiError',
    },
    maxBodyBytes: 6291456,
  },
  getSubmittedRun: {
    method: 'GET',
    path: '/conversations/{id}/runs/requests/{requestId}',
    url: '/conversations/:id(^[A-Za-z0-9_-]+$)/runs/requests/:requestId(^[A-Za-z0-9_-]{8,128}$)',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'Run',
      default: 'ApiError',
    },
  },
  startConversationRun: {
    method: 'POST',
    path: '/runs',
    url: '/runs',
    request: 'StartConversationRunRequest',
    successStatus: 202,
    responses: {
      '202': 'Run',
      '422': 'ApiError',
      default: 'ApiError',
    },
    maxBodyBytes: 6291456,
  },
  getDraftRun: {
    method: 'GET',
    path: '/runs/drafts/{id}',
    url: '/runs/drafts/:id(^[A-Za-z0-9_-]+$)',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'Run',
      default: 'ApiError',
    },
  },
  regenerateRun: {
    method: 'POST',
    path: '/runs/{id}/regenerate',
    url: '/runs/:id(^[A-Za-z0-9_-]+$)/regenerate',
    request: 'RegenerateRunRequest',
    successStatus: 202,
    responses: {
      '202': 'Run',
      default: 'ApiError',
    },
  },
  streamRunEvents: {
    method: 'GET',
    path: '/runs/{id}/events',
    url: '/runs/:id(^[A-Za-z0-9_-]+$)/events',
    request: null,
    successStatus: 200,
    responses: {
      '200': null,
      default: 'ApiError',
    },
    eventSchema: 'RunEvent',
  },
  cancelRun: {
    method: 'POST',
    path: '/runs/{id}/cancel',
    url: '/runs/:id(^[A-Za-z0-9_-]+$)/cancel',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'Run',
      default: 'ApiError',
    },
  },
  decideApproval: {
    method: 'POST',
    path: '/runs/{id}/approval',
    url: '/runs/:id(^[A-Za-z0-9_-]+$)/approval',
    request: 'ApprovalRequest',
    successStatus: 204,
    responses: {
      '204': null,
      default: 'ApiError',
    },
  },
  listModelAdapters: {
    method: 'GET',
    path: '/model-adapters',
    url: '/model-adapters',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'ModelAdapters',
      default: 'ApiError',
    },
  },
  getProviders: {
    method: 'GET',
    path: '/model-providers',
    url: '/model-providers',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'ProvidersState',
      default: 'ApiError',
    },
  },
  createProvider: {
    method: 'POST',
    path: '/model-providers',
    url: '/model-providers',
    request: 'CreateProviderRequest',
    successStatus: 201,
    responses: {
      '201': 'ProvidersState',
      default: 'ApiError',
    },
  },
  updateProvider: {
    method: 'PATCH',
    path: '/model-providers/{id}',
    url: '/model-providers/:id(^[A-Za-z0-9_-]+$)',
    request: 'SaveProviderRequest',
    successStatus: 200,
    responses: {
      '200': 'ProvidersState',
      default: 'ApiError',
    },
  },
  deleteProvider: {
    method: 'DELETE',
    path: '/model-providers/{id}',
    url: '/model-providers/:id(^[A-Za-z0-9_-]+$)',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'ProvidersState',
      default: 'ApiError',
    },
  },
  listProviderModels: {
    method: 'GET',
    path: '/model-providers/{id}/models',
    url: '/model-providers/:id(^[A-Za-z0-9_-]+$)/models',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'ModelDefinitions',
      default: 'ApiError',
    },
  },
  refreshProviderModels: {
    method: 'POST',
    path: '/model-providers/{id}/models/refresh',
    url: '/model-providers/:id(^[A-Za-z0-9_-]+$)/models/refresh',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'ModelDefinitions',
      default: 'ApiError',
    },
  },
  testProvider: {
    method: 'POST',
    path: '/model-providers/{id}/test',
    url: '/model-providers/:id(^[A-Za-z0-9_-]+$)/test',
    request: 'ProviderTestRequest',
    successStatus: 204,
    responses: {
      '204': null,
      default: 'ApiError',
    },
  },
  getModelStatus: {
    method: 'GET',
    path: '/model',
    url: '/model',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'ModelStatus',
      default: 'ApiError',
    },
  },
  selectDefaultModel: {
    method: 'PUT',
    path: '/model',
    url: '/model',
    request: 'ModelRef',
    successStatus: 200,
    responses: {
      '200': 'ProvidersState',
      default: 'ApiError',
    },
  },
  beginProviderLogin: {
    method: 'POST',
    path: '/model-providers/{id}/auth/attempts',
    url: '/model-providers/:id(^[A-Za-z0-9_-]+$)/auth/attempts',
    request: null,
    successStatus: 201,
    responses: {
      '201': 'ChatGPTLogin',
      default: 'ApiError',
    },
  },
  logoutProvider: {
    method: 'POST',
    path: '/model-providers/{id}/auth/logout',
    url: '/model-providers/:id(^[A-Za-z0-9_-]+$)/auth/logout',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'LogoutResult',
      default: 'ApiError',
    },
  },
  getLoginAttempt: {
    method: 'GET',
    path: '/model-auth-attempts/{id}',
    url: '/model-auth-attempts/:id(^[A-Za-z0-9_-]+$)',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'ChatGPTLogin',
      default: 'ApiError',
    },
  },
  cancelLoginAttempt: {
    method: 'POST',
    path: '/model-auth-attempts/{id}/cancel',
    url: '/model-auth-attempts/:id(^[A-Za-z0-9_-]+$)/cancel',
    request: null,
    successStatus: 204,
    responses: {
      '204': null,
      default: 'ApiError',
    },
  },
  getMcpServers: {
    method: 'GET',
    path: '/mcp-servers',
    url: '/mcp-servers',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'McpServersState',
      default: 'ApiError',
    },
  },
  createMcpServer: {
    method: 'POST',
    path: '/mcp-servers',
    url: '/mcp-servers',
    request: 'SaveMcpServerRequest',
    successStatus: 201,
    responses: {
      '201': 'McpServersState',
      default: 'ApiError',
    },
  },
  updateMcpServer: {
    method: 'PATCH',
    path: '/mcp-servers/{id}',
    url: '/mcp-servers/:id(^[A-Za-z0-9_-]+$)',
    request: 'SaveMcpServerRequest',
    successStatus: 200,
    responses: {
      '200': 'McpServersState',
      default: 'ApiError',
    },
  },
  deleteMcpServer: {
    method: 'DELETE',
    path: '/mcp-servers/{id}',
    url: '/mcp-servers/:id(^[A-Za-z0-9_-]+$)',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'McpServersState',
      default: 'ApiError',
    },
  },
  testMcpServer: {
    method: 'POST',
    path: '/mcp-servers/{id}/test',
    url: '/mcp-servers/:id(^[A-Za-z0-9_-]+$)/test',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'McpServerView',
      default: 'ApiError',
    },
  },
  reconnectMcpServer: {
    method: 'POST',
    path: '/mcp-servers/{id}/reconnect',
    url: '/mcp-servers/:id(^[A-Za-z0-9_-]+$)/reconnect',
    request: null,
    successStatus: 200,
    responses: {
      '200': 'McpServerView',
      default: 'ApiError',
    },
  },
} as const
