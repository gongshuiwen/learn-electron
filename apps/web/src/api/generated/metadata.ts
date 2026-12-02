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
  UpdateProjectRequest: {
    name: {
      'x-trimmed-utf16-maxLength': 80,
    },
  },
  Message: {
    toolSteps: {
      maxItems: 50,
    },
    process: {
      maxItems: 200,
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
    attachments: {
      maxItems: 4,
    },
  },
  UpdateConversationRequest: {
    title: {
      'x-trimmed-utf16-maxLength': 100,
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
} as const
