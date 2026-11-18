// Generated from api/openapi.yaml. DO NOT EDIT.
// Run npm run generate:client.

export const API_VERSION = 1 as const
export const API_PREFIX = '/api/v1' as const
export const httpConstraints = {
  ModelRef: {
    modelId: {
      'x-utf16-maxLength': 200,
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
  },
  ProviderTestRequest: {
    modelId: {
      'x-utf16-maxLength': 200,
    },
  },
} as const
