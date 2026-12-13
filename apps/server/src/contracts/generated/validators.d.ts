// Generated from api/openapi.yaml. DO NOT EDIT.
// Run pnpm run generate:server-api.
import type { HttpSchemas } from './types.ts'
export declare function ApiVersion(value: unknown): value is HttpSchemas['ApiVersion']
export declare function ServiceVersionInfo(
  value: unknown,
): value is HttpSchemas['ServiceVersionInfo']
export declare function Identifier(value: unknown): value is HttpSchemas['Identifier']
export declare function AgentId(value: unknown): value is HttpSchemas['AgentId']
export declare function ModelId(value: unknown): value is HttpSchemas['ModelId']
export declare function ModelRef(value: unknown): value is HttpSchemas['ModelRef']
export declare function ModelBinding(value: unknown): value is HttpSchemas['ModelBinding']
export declare function ModelStatus(value: unknown): value is HttpSchemas['ModelStatus']
export declare function ServiceMeta(value: unknown): value is HttpSchemas['ServiceMeta']
export declare function Project(value: unknown): value is HttpSchemas['Project']
export declare function Projects(value: unknown): value is HttpSchemas['Projects']
export declare function ProjectName(value: unknown): value is HttpSchemas['ProjectName']
export declare function ProjectShortName(value: unknown): value is HttpSchemas['ProjectShortName']
export declare function ProjectColor(value: unknown): value is HttpSchemas['ProjectColor']
export declare function UpdateProjectRequest(
  value: unknown,
): value is HttpSchemas['UpdateProjectRequest']
export declare function ExecutionMode(value: unknown): value is HttpSchemas['ExecutionMode']
export declare function ConversationActivityStatus(
  value: unknown,
): value is HttpSchemas['ConversationActivityStatus']
export declare function ConversationActivityTool(
  value: unknown,
): value is HttpSchemas['ConversationActivityTool']
export declare function ConversationActivity(
  value: unknown,
): value is HttpSchemas['ConversationActivity']
export declare function ConversationActivityEvent(
  value: unknown,
): value is HttpSchemas['ConversationActivityEvent']
export declare function Conversation(value: unknown): value is HttpSchemas['Conversation']
export declare function Conversations(value: unknown): value is HttpSchemas['Conversations']
export declare function Message(value: unknown): value is HttpSchemas['Message']
export declare function AttachmentMimeType(
  value: unknown,
): value is HttpSchemas['AttachmentMimeType']
export declare function MessageAttachment(value: unknown): value is HttpSchemas['MessageAttachment']
export declare function RunAttachment(value: unknown): value is HttpSchemas['RunAttachment']
export declare function ToolStepInput(value: unknown): value is HttpSchemas['ToolStepInput']
export declare function McpToolStepMeta(value: unknown): value is HttpSchemas['McpToolStepMeta']
export declare function ToolSteps(value: unknown): value is HttpSchemas['ToolSteps']
export declare function ProcessNoteEntry(value: unknown): value is HttpSchemas['ProcessNoteEntry']
export declare function ProcessSteerDelivery(
  value: unknown,
): value is HttpSchemas['ProcessSteerDelivery']
export declare function ProcessSteerEntry(value: unknown): value is HttpSchemas['ProcessSteerEntry']
export declare function ProcessEntry(value: unknown): value is HttpSchemas['ProcessEntry']
export declare function ProcessEntries(value: unknown): value is HttpSchemas['ProcessEntries']
export declare function CreateRunSteerRequest(
  value: unknown,
): value is HttpSchemas['CreateRunSteerRequest']
export declare function CreateRunSteerResponse(
  value: unknown,
): value is HttpSchemas['CreateRunSteerResponse']
export declare function ApprovalId(value: unknown): value is HttpSchemas['ApprovalId']
export declare function ApprovalRequest(value: unknown): value is HttpSchemas['ApprovalRequest']
export declare function RunStatus(value: unknown): value is HttpSchemas['RunStatus']
export declare function Run(value: unknown): value is HttpSchemas['Run']
export declare function Sequence(value: unknown): value is HttpSchemas['Sequence']
export declare function SessionCapabilities(
  value: unknown,
): value is HttpSchemas['SessionCapabilities']
export declare function SessionView(value: unknown): value is HttpSchemas['SessionView']
export declare function SetConversationOptionRequest(
  value: unknown,
): value is HttpSchemas['SetConversationOptionRequest']
export declare function ConversationSnapshot(
  value: unknown,
): value is HttpSchemas['ConversationSnapshot']
export declare function RunEvent(value: unknown): value is HttpSchemas['RunEvent']
export declare function RunRequestId(value: unknown): value is HttpSchemas['RunRequestId']
export declare function StartRunRequest(value: unknown): value is HttpSchemas['StartRunRequest']
export declare function StartConversationRunRequest(
  value: unknown,
): value is HttpSchemas['StartConversationRunRequest']
export declare function RegenerateRunRequest(
  value: unknown,
): value is HttpSchemas['RegenerateRunRequest']
export declare function UpdateConversationRequest(
  value: unknown,
): value is HttpSchemas['UpdateConversationRequest']
export declare function MovePinnedConversationRequest(
  value: unknown,
): value is HttpSchemas['MovePinnedConversationRequest']
export declare function CreateConversationRequest(
  value: unknown,
): value is HttpSchemas['CreateConversationRequest']
export declare function ApiError(value: unknown): value is HttpSchemas['ApiError']
export declare function Protocol(value: unknown): value is HttpSchemas['Protocol']
export declare function ThinkingLevel(value: unknown): value is HttpSchemas['ThinkingLevel']
export declare function ThinkingFormat(value: unknown): value is HttpSchemas['ThinkingFormat']
export declare function ModelDefinitionInput(
  value: unknown,
): value is HttpSchemas['ModelDefinitionInput']
export declare function ModelDefinition(value: unknown): value is HttpSchemas['ModelDefinition']
export declare function ModelDefinitions(value: unknown): value is HttpSchemas['ModelDefinitions']
export declare function Compatibility(value: unknown): value is HttpSchemas['Compatibility']
export declare function ConnectionConfigInput(
  value: unknown,
): value is HttpSchemas['ConnectionConfigInput']
export declare function ConnectionConfig(value: unknown): value is HttpSchemas['ConnectionConfig']
export declare function CredentialHeaders(value: unknown): value is HttpSchemas['CredentialHeaders']
export declare function SaveProviderRequest(
  value: unknown,
): value is HttpSchemas['SaveProviderRequest']
export declare function CreateChatGPTProviderRequest(
  value: unknown,
): value is HttpSchemas['CreateChatGPTProviderRequest']
export declare function CreateProviderRequest(
  value: unknown,
): value is HttpSchemas['CreateProviderRequest']
export declare function EndpointInstanceView(
  value: unknown,
): value is HttpSchemas['EndpointInstanceView']
export declare function ChatGPTProfile(value: unknown): value is HttpSchemas['ChatGPTProfile']
export declare function ChatGPTInstanceView(
  value: unknown,
): value is HttpSchemas['ChatGPTInstanceView']
export declare function ProviderInstanceView(
  value: unknown,
): value is HttpSchemas['ProviderInstanceView']
export declare function ProvidersState(value: unknown): value is HttpSchemas['ProvidersState']
export declare function ModelAdapterView(value: unknown): value is HttpSchemas['ModelAdapterView']
export declare function ModelAdapters(value: unknown): value is HttpSchemas['ModelAdapters']
export declare function ProviderTestRequest(
  value: unknown,
): value is HttpSchemas['ProviderTestRequest']
export declare function ChatGPTModel(value: unknown): value is HttpSchemas['ChatGPTModel']
export declare function ChatGPTModels(value: unknown): value is HttpSchemas['ChatGPTModels']
export declare function ChatGPTLogin(value: unknown): value is HttpSchemas['ChatGPTLogin']
export declare function LogoutResult(value: unknown): value is HttpSchemas['LogoutResult']
export declare function McpApprovalPolicy(value: unknown): value is HttpSchemas['McpApprovalPolicy']
export declare function McpServerStatus(value: unknown): value is HttpSchemas['McpServerStatus']
export declare function McpServerIds(value: unknown): value is HttpSchemas['McpServerIds']
export declare function McpEnvVars(value: unknown): value is HttpSchemas['McpEnvVars']
export declare function McpStdioTransportInput(
  value: unknown,
): value is HttpSchemas['McpStdioTransportInput']
export declare function McpHttpTransportInput(
  value: unknown,
): value is HttpSchemas['McpHttpTransportInput']
export declare function McpTransportInput(value: unknown): value is HttpSchemas['McpTransportInput']
export declare function McpStdioTransportView(
  value: unknown,
): value is HttpSchemas['McpStdioTransportView']
export declare function McpHttpTransportView(
  value: unknown,
): value is HttpSchemas['McpHttpTransportView']
export declare function McpTransportView(value: unknown): value is HttpSchemas['McpTransportView']
export declare function McpToolAnnotations(
  value: unknown,
): value is HttpSchemas['McpToolAnnotations']
export declare function McpToolSummary(value: unknown): value is HttpSchemas['McpToolSummary']
export declare function SaveMcpServerRequest(
  value: unknown,
): value is HttpSchemas['SaveMcpServerRequest']
export declare function McpServerView(value: unknown): value is HttpSchemas['McpServerView']
export declare function McpServersState(value: unknown): value is HttpSchemas['McpServersState']
export declare function AcpPresetKind(value: unknown): value is HttpSchemas['AcpPresetKind']
export declare function AcpAgentStatus(value: unknown): value is HttpSchemas['AcpAgentStatus']
export declare function AcpEnvVars(value: unknown): value is HttpSchemas['AcpEnvVars']
export declare function SaveAcpAgentRequest(
  value: unknown,
): value is HttpSchemas['SaveAcpAgentRequest']
export declare function AcpAgentView(value: unknown): value is HttpSchemas['AcpAgentView']
export declare function AcpAgentsState(value: unknown): value is HttpSchemas['AcpAgentsState']
export declare function AcpPermissionOption(
  value: unknown,
): value is HttpSchemas['AcpPermissionOption']
export declare function AcpConfigOptionChoice(
  value: unknown,
): value is HttpSchemas['AcpConfigOptionChoice']
export declare function AcpConfigOption(value: unknown): value is HttpSchemas['AcpConfigOption']
export declare function AcpConfigValues(value: unknown): value is HttpSchemas['AcpConfigValues']
export declare function AcpToolStepMeta(value: unknown): value is HttpSchemas['AcpToolStepMeta']
export declare function WorkspacePath(value: unknown): value is HttpSchemas['WorkspacePath']
export declare function WorkspaceTreeEntryKind(
  value: unknown,
): value is HttpSchemas['WorkspaceTreeEntryKind']
export declare function WorkspaceTreeEntry(
  value: unknown,
): value is HttpSchemas['WorkspaceTreeEntry']
export declare function WorkspaceTreeResponse(
  value: unknown,
): value is HttpSchemas['WorkspaceTreeResponse']
export declare function WorkspaceFileEol(value: unknown): value is HttpSchemas['WorkspaceFileEol']
export declare function WorkspaceFileResponse(
  value: unknown,
): value is HttpSchemas['WorkspaceFileResponse']
export declare function WorkspaceSearchMatch(
  value: unknown,
): value is HttpSchemas['WorkspaceSearchMatch']
export declare function WorkspaceSearchResponse(
  value: unknown,
): value is HttpSchemas['WorkspaceSearchResponse']
export declare function WorkspaceGitUnavailableReason(
  value: unknown,
): value is HttpSchemas['WorkspaceGitUnavailableReason']
export declare function WorkspaceGitFileStatus(
  value: unknown,
): value is HttpSchemas['WorkspaceGitFileStatus']
export declare function WorkspaceGitDiffScope(
  value: unknown,
): value is HttpSchemas['WorkspaceGitDiffScope']
export declare function WorkspaceGitEntry(value: unknown): value is HttpSchemas['WorkspaceGitEntry']
export declare function WorkspaceGitStatusResponse(
  value: unknown,
): value is HttpSchemas['WorkspaceGitStatusResponse']
export declare function WorkspaceGitDiffResponse(
  value: unknown,
): value is HttpSchemas['WorkspaceGitDiffResponse']
