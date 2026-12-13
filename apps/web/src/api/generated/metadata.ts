// Generated from api/openapi.yaml. DO NOT EDIT.
// Run pnpm run generate:client.

export const API_VERSION = 1 as const
export const API_PREFIX = '/api/v1' as const
export const ATTACHMENT_LIMITS = {
  totalBytes: 4194304,
  textBytes: 32768,
} as const
export const httpConstraints = {
  ModelRef: {
    modelId: {
      'x-utf16-maxLength': 200,
    },
  },
  ModelStatus: {
    thinkingLevels: {
      maxItems: 7,
    },
  },
  Project: {
    mcpServerIds: {
      maxItems: 32,
    },
  },
  UpdateProjectRequest: {
    name: {
      'x-trimmed-utf16-maxLength': 80,
    },
    mcpServerIds: {
      maxItems: 32,
    },
  },
  Conversation: {
    mcpServerIds: {
      maxItems: 32,
    },
  },
  Message: {
    toolSteps: {
      maxItems: 200,
    },
    process: {
      maxItems: 800,
    },
  },
  MessageAttachment: {
    size: {
      minimum: 1,
    },
  },
  RunAttachment: {
    name: {
      'x-utf16-maxLength': 255,
    },
  },
  ToolStepInput: {
    startLine: {
      minimum: 1,
      maximum: 262144,
    },
    lineCount: {
      minimum: 1,
      maximum: 400,
    },
  },
  CreateRunSteerRequest: {
    text: {
      'x-utf16-maxLength': 32000,
    },
  },
  Run: {
    mcpServerIds: {
      maxItems: 32,
    },
  },
  SessionView: {
    options: {
      maxItems: 16,
    },
  },
  SetConversationOptionRequest: {
    value: {
      'x-utf16-maxLength': 256,
    },
  },
  ConversationSnapshot: {
    sequence: {
      minimum: 0,
      maximum: 9007199254740991,
    },
  },
  StartRunRequest: {
    message: {
      'x-utf16-maxLength': 32000,
    },
    expectedMcpServerIds: {
      maxItems: 32,
    },
    attachments: {
      maxItems: 4,
    },
  },
  UpdateConversationRequest: {
    title: {
      'x-trimmed-utf16-maxLength': 100,
    },
    mcpServerIds: {
      maxItems: 32,
    },
  },
  CreateConversationRequest: {
    mcpServerIds: {
      maxItems: 32,
    },
  },
  ModelDefinitionInput: {
    id: {
      'x-utf16-maxLength': 200,
    },
    name: {
      'x-utf16-maxLength': 200,
    },
    thinkingLevels: {
      maxItems: 7,
    },
    contextWindow: {
      minimum: 1,
      maximum: 10000000,
    },
    maxOutputTokens: {
      minimum: 1,
      maximum: 10000000,
    },
  },
  ConnectionConfigInput: {
    vendor: {
      'x-utf16-maxLength': 100,
    },
    name: {
      'x-utf16-maxLength': 100,
    },
    baseUrl: {
      'x-utf16-maxLength': 2000,
    },
    models: {
      maxItems: 200,
    },
  },
  ProviderTestRequest: {
    modelId: {
      'x-utf16-maxLength': 200,
    },
  },
  McpStdioTransportInput: {
    command: {
      'x-utf16-maxLength': 1024,
    },
    args: {
      maxItems: 64,
    },
    cwd: {
      'x-utf16-maxLength': 1024,
    },
  },
  McpHttpTransportInput: {
    url: {
      'x-utf16-maxLength': 2000,
    },
  },
  SaveMcpServerRequest: {
    name: {
      'x-trimmed-utf16-maxLength': 100,
    },
    description: {
      'x-utf16-maxLength': 500,
    },
    timeoutSeconds: {
      minimum: 1,
      maximum: 300,
    },
    disabledTools: {
      maxItems: 200,
    },
  },
  McpServerView: {
    revision: {
      minimum: 1,
      maximum: 9007199254740991,
    },
    timeoutSeconds: {
      minimum: 1,
      maximum: 300,
    },
  },
  SaveAcpAgentRequest: {
    name: {
      'x-trimmed-utf16-maxLength': 100,
    },
    command: {
      'x-utf16-maxLength': 1024,
    },
    args: {
      maxItems: 64,
    },
    timeoutMs: {
      minimum: 5000,
      maximum: 600000,
    },
  },
  AcpAgentView: {
    timeoutMs: {
      minimum: 5000,
      maximum: 600000,
    },
    configOptions: {
      maxItems: 16,
    },
  },
  AcpConfigOption: {
    options: {
      maxItems: 100,
    },
  },
  AcpToolStepMeta: {
    locations: {
      maxItems: 12,
    },
  },
  WorkspaceTreeEntry: {
    path: {
      'x-utf16-maxLength': 1024,
    },
    size: {
      minimum: 0,
    },
  },
  WorkspaceTreeResponse: {
    path: {
      'x-utf16-maxLength': 1024,
    },
  },
  WorkspaceFileResponse: {
    path: {
      'x-utf16-maxLength': 1024,
    },
    lineCount: {
      minimum: 0,
    },
    bytes: {
      minimum: 0,
    },
  },
  WorkspaceSearchMatch: {
    path: {
      'x-utf16-maxLength': 1024,
    },
    line: {
      minimum: 1,
    },
    matchStart: {
      minimum: 0,
    },
    matchEnd: {
      minimum: 0,
    },
  },
  WorkspaceSearchResponse: {
    path: {
      'x-utf16-maxLength': 1024,
    },
  },
  WorkspaceGitEntry: {
    path: {
      'x-utf16-maxLength': 1024,
    },
    originalPath: {
      'x-utf16-maxLength': 1024,
    },
  },
  WorkspaceGitDiffResponse: {
    path: {
      'x-utf16-maxLength': 1024,
    },
  },
} as const
