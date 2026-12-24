// `api.ts` is the FROZEN contract and stays first: everything below it is this package's
// own surface, added rather than substituted, so a PWA written against `api.ts` alone still compiles.
export * from "./api.js";

// The `@00/agent-models` types that appear IN this package's signatures, re-exported so a consumer
// can write against the runtime alone. `api.ts` imports them without re-exporting, and the PWA
// already reaches for `ChatMessage` from here (`loadSession` returns them) — a public method whose
// return type you cannot name is a contract with a hole in it.
export type {
  ChatChunk,
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ModelClass,
  ModelInfo,
  ModelProvider,
  Readiness,
  ReadinessProgress,
  Role,
  ToolCall,
  ToolSchema,
  Usage,
} from "@00/agent-models";

export {
  createAgentRuntime,
  askFormFor,
  contextTokensOf,
  DEFAULT_CONTEXT_TOKENS,
  DEFAULT_MAX_STEPS,
  LOOP_ROUNDS,
  ONBOARDING_TOOL_NAMES,
  DEFAULT_WORKSPACE,
  OWN_TOOLS_FOOTER,
  providerOffersTools,
  SYSTEM_PROMPT_SHARE,
  dropOlderTurns,
} from "./runtime.js";
export type { AgentRuntimeOptionsExt, RuntimeExtensions } from "./runtime.js";

export {
  CHARS_PER_TOKEN,
  ContextManager,
  estimateTokens,
  IDENTITY_FILE_MAX_CHARS,
  IDENTITY_TRIM_CHARS,
  MEMORY_INDEX_MAX_CHARS,
  MEMORY_INDEX_TRIM_LINES,
  TRIMMABLE_IDENTITY_FILES,
  TRIM_ORDER,
} from "./context.js";
export type { ContextBudget, ContextManagerOptions, TrimStage } from "./context.js";

export { EventBus, EventRecorder, recordEvents } from "./events.js";
export type { AgentEventListener, RecordedEvent } from "./events.js";

export { ModelRouter } from "./model-router.js";
export type { RoutedModel } from "./model-router.js";

export { READ_ONLY_TOOL_NAMES, SHORT_PROMPT_CHARS, classifyCall, isReadOnlyTool } from "./brain-class.js";
export type { BrainCallContext } from "./brain-class.js";

export { PermissionManager, PERMISSIONS_PATH } from "./permissions.js";
export type { PermissionOutcome, PermissionScope, PermissionSource, StoredAnswer } from "./permissions.js";

export {
  SessionManager,
  SESSIONS_DIR,
  SESSION_VERSION,
  assertValidSessionId,
  entriesToMessages,
  parseSessionEntries,
  uuidv7, sessionTitle } from "./sessions.js";
export type { SessionFileEntry, SessionHeader, SessionMessageEntry, SessionSummary } from "./sessions.js";

export { ToolRegistry } from "./tool-registry.js";

export { LIGHT_TOOL_NAMES, fullTools, lightTools } from "./tools.js";
export type { FullToolsOptions, LightToolsOptions } from "./tools.js";
export {
  IMAGE_MAX_BYTES,
  IMAGE_MIME,
  SeenFiles,
  copyTool,
  deleteTool,
  editTool,
  findTool,
  grepTool,
  lsTool,
  moveTool,
  readPublicTool,
  readTool,
  statTool,
  writeTool,
} from "./tools-fs.js";
export { NoShell, bashTool } from "./tools-shell.js";
export type { Shell, ShellResult, ShellRunOptions } from "./tools-shell.js";
export { gitTools } from "./tools-git.js";
export type { GitOps } from "./tools-git.js";
export { noteDate, rememberTool } from "./tools-memory.js";

export {
  ENTITY_FILE_MAX_BYTES,
  OWNER_MARKER,
  TASK_DRAFT_STATUS,
  addAttachment,
  appendActivity,
  applyTaskTemplate,
  assignmentPatch,
  capturedFields,
  createTask,
  createTaskTemplate,
  deleteTask,
  deleteTaskTemplate,
  entityDir,
  entityExists,
  entityIdOk,
  getTask,
  getTaskTemplate,
  kindDir,
  listEntities,
  listTaskTemplates,
  listTasks,
  missingRequiredFields,
  newEntityId,
  patchEntity,
  readActivity,
  readEntity,
  restoreEntity,
  restoreTask,
  sanitizeEntityFilename,
  slugForTemplate,
  softDeleteEntity,
  sourceMessageIdOf,
  taskForMessage,
  taskIsClosed,
  taskSummary,
  updateTask,
  updateTaskTemplate,
  updateTaskTemplateData,
  whoDoesIt,
  writeEntity,
} from "./tasks-store.js";
export type {
  AgentIdentity,
  BrowserTaskFields,
  EntityActivity,
  EntityKind,
  TaskDoer,
  TaskQuery,
  TaskStore,
  TaskSummary,
  TaskTemplateWrite,
  TaskWrite,
  TemplateFillOptions,
  TemplateFillResult,
} from "./tasks-store.js";
export {
  LOCAL_TASK_ACTIONS,
  LOCAL_TASK_REFUSALS,
  TASK_TOOL_ACTIONS,
  assignArg,
  browserClientRef,
  overblastTaskTool,
  runTaskAction,
  taskForModel,
  templateForModel,
} from "./tools-tasks.js";
export type { TaskToolOptions, TaskToolParams } from "./tools-tasks.js";

export { APP_SHELL_MARKERS, HTTP_GET_MAX_BYTES, hostAllowed, httpGetTool, looksLikeAppShell, noProxyHere } from "./tools-net.js";
export type { HttpGetOptions } from "./tools-net.js";
// The send door and the sentence the person reads before it opens (contract revision 2026-09-18).
// `describeHttpPost` is exported because the DIALOG and the REQUEST must be built from one function:
// a host that summarised the call itself could show a body that is not the body that goes.
export {
  DEFAULT_POST_CONTENT_TYPE,
  HTTP_POST_PREVIEW_CHARS,
  describeHttpPost,
  httpPostTool,
  postAllowed,
  postBlocked,
  postBodyText,
  postContentType,
} from "./tools-net.js";
export type { HttpPostOptions, HttpPostSummary } from "./tools-net.js";
// What `http_get` does with a PAGE (contract revision 2026-09-11). Exported because the conversion
// is useful on its own — a host that already has HTML in hand should not have to fetch it again.
export { decodeEntities, htmlToText, resolveHref } from "./tools-html.js";
export { listSecretsTool } from "./tools-secrets.js";
export { placeholderFor, redact, resolveSecretArgs, secretNamesIn } from "./secrets.js";
export type { ResolvedArgs } from "./secrets.js";
export { ALREADY_ONBOARDED, BOOTSTRAP_FILE, PROFILE_PATH, SETUP_FILES, finishOnboardingTool, onboardingState, setupNotWritten } from "./tools-onboarding.js";
export type { OnboardingState, OnboardingToolOptions } from "./tools-onboarding.js";
export {
  CALLS_NOT_ANSWERABLE,
  COMMS_CHANNELS,
  COMMS_TOOL_NAMES,
  INBOX_LIST_DEFAULT,
  INBOX_LIST_MAX,
  REPLY_DECLINED,
  commsTools,
  inboxDraftTool,
  inboxListTool,
  inboxReadTool,
  inboxReplyTool,
  OUTGOING_ACTIONS,
  OUTGOING_EMAIL_ONLY,
  OUTGOING_NOT_HERE,
  OUTGOING_TOOL_NAMES,
  autoReplySentence,
  autoReplyStatusTool,
  emailAddressOf,
  outgoingMessageTool,
  outgoingTools,
} from "./tools-comms.js";
export type {
  CommsApprovalRequest,
  CommsBridge,
  CommsChannelName,
  CommsListQuery,
  CommsTarget,
  CommsToolMessage,
  CommsToolRow,
  CommsToolThread,
  AutoReplyStatus,
  OutgoingBridge,
  OutgoingEmailRequest,
  OutgoingEmailResult,
} from "./tools-comms.js";
// Cloud sessions from 00 Mini.
export {
  CLOUD_SESSION_TOOL_NAMES,
  cloudSessionStartTool,
  cloudSessionStatusTool,
  cloudSessionTools,
} from "./tools-cloud-sessions.js";
export type { CloudRunRequest, CloudRunView, CloudSessionsBridge } from "./tools-cloud-sessions.js";
// Collaborative artifacts from 00 Mini.
export {
  ARTIFACT_TOOL_NAMES,
  artifactCommentsTool,
  artifactPullTool,
  artifactReplyTool,
  artifactShareTool,
  artifactTools,
  artifactUpdateTool,
  readShareArgs,
} from "./tools-artifacts.js";
export type {
  ArtifactPullResult,
  ArtifactPullVersion,
  ArtifactShareRequest,
  ArtifactShareResult,
  ArtifactThread,
  ArtifactToolsOptions,
  ArtifactUpdateResult,
  ArtifactsBridge,
} from "./tools-artifacts.js";
// The public agent's knowledge, edited by talking to 00 Mini.
export {
  PUBLIC_KNOWLEDGE_MAX_CHARS,
  PUBLIC_KNOWLEDGE_PARTS,
  PUBLIC_KNOWLEDGE_TOOL_NAMES,
  applyKnowledgeEdit,
  diffLines,
  publicKnowledgeEditTool,
  publicKnowledgeReadTool,
  publicKnowledgeTools,
} from "./tools-public-knowledge.js";
export type { PublicKnowledgeApproval, PublicKnowledgeBridge, PublicKnowledgePart } from "./tools-public-knowledge.js";
export {
  MAC_RUN_DECLINED,
  MAC_RUN_DEFAULT_TIMEOUT_SEC,
  MAC_RUN_MAX_STREAM,
  MAC_RUN_MAX_TIMEOUT_SEC,
  MAC_RUN_NO_MAC,
  MAC_RUN_TOOL,
  formatMacRun,
  macRunTimeoutMs,
  macRunTool,
} from "./tools-mac.js";
export type { MacRunBridge, MacRunRequest, MacRunResult } from "./tools-mac.js";
export { searchWorkspaceTool } from "./tools-search.js";
export { Bm25Index, tokens } from "./retrieval/bm25.js";
export type { Bm25Document, Bm25Result } from "./retrieval/bm25.js";
export {
  INDEX_MAX_FILES,
  INDEX_MAX_FILE_BYTES,
  createWorkspaceIndex,
} from "./retrieval/workspace-index.js";
export type {
  WorkspaceChunk,
  WorkspaceHit,
  WorkspaceIndex,
  WorkspaceIndexOptions,
  WorkspaceIndexStats,
} from "./retrieval/workspace-index.js";

export {
  IDENTITY_FILES,
  MEMORY_INDEX_FILE,
  PUBLIC_PERSONA_MAX,
  WORKSPACE_NOTES,
  buildFullRules,
  buildLightRules,
  buildOnboardingRule,
  SETUP_WORK_FIRST,
} from "./prompt-text.js";
export { SETUP_TOOL_NAMES, onDeviceBrain, setupTableOf } from "./setup-table.js";
export {
  DEFAULT_MEDIA_DIR,
  MEDIA_TOOL_NAMES,
  VIDEO_TIMEOUT_MS,
  imageGenerateTool,
  MEDIA_DECLINED,
  MEDIA_IMAGE_MIME,
  imageFormatOf,
  mediaModelsTool,
  mediaRefusal,
  mediaSlug,
  mediaTools,
  sniffMedia,
  videoGenerateTool,
} from "./tools-media.js";
export type { MediaApprovalRequest, MediaDoor, MediaImageFormat, MediaModelRow, MediaToolsOptions } from "./tools-media.js";
export type { FullRulesOptions, LightRulesOptions } from "./prompt-text.js";

export { PathEscapeError, globToRegExp, normalizeSandbox, relativeToSandbox, resolveInSandbox } from "./sandbox.js";

export {
  FIND_DEFAULT_LIMIT,
  GREP_DEFAULT_LIMIT,
  GREP_MAX_LINE_CHARS,
  LS_DEFAULT_LIMIT,
  MAX_OUTPUT_CHARS,
  MAX_OUTPUT_LINES,
  PUBLIC_READ_MAX_CHARS,
  capToolOutput,
  truncateHead,
  truncateLine,
} from "./truncate.js";
export type { Truncation } from "./truncate.js";

export {
  ARGON2ID_ITERATIONS,
  ARGON2ID_MEMORY_KIB,
  ARGON2ID_PARALLELISM,
  KEY_BYTES,
  STAY_UNLOCKED_CHOICES_MS,
  STAY_UNLOCKED_DEFAULT_MS,
  STAY_UNLOCKED_MAX_MS,
  VAULT_IDLE_LOCK_MS,
  VAULT_PATH,
  VaultError,
  createVault,
} from "./vault.js";
export type {
  StoredVaultKey,
  Vault,
  VaultErrorCode,
  VaultFile,
  VaultKeyStore,
  VaultOptions,
  VaultStore,
} from "./vault.js";
