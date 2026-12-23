export type {
  ChatBranch,
  BranchMessageSelector,
  BranchMessageSelectorContext,
  ChatBranchSelection,
  ChatBranchSelectionInput,
  ChatBranchStatus,
  ChatCancelTarget,
  ChatMetadata,
  ChatLocalMessageOptions,
  ChatMode,
  ChatRunHandle,
  ChatRunOptions,
  ChatRuntime,
  ChatRuntimeResetOptions,
  ChatRuntimeSnapshot,
  ChatRuntimeStatus,
  ChatTurn,
  MessageReader,
} from "./contracts/chat-runtime";

export {
  BaseChatRuntime,
  createInitialChatRuntimeSnapshot,
} from "./runtime/BaseChatRuntime";
export type {
  CreateChatRuntimeSnapshotOptions,
} from "./runtime/BaseChatRuntime";
export {
  CompareChatRuntime,
} from "./runtime/CompareChatRuntime";
export type {
  ChatInputMessageFactory,
  CompareChatRuntimeHistoryBranch,
  CompareChatRuntimeHistoryTurn,
  MainBranchHistoryTurn,
  CompareChatRuntimeOptions,
} from "./runtime/CompareChatRuntime";
export {
  SingleAgentRuntime,
} from "./runtime/SingleAgentRuntime";
export type {
  SingleAgentRuntimeOptions,
} from "./runtime/SingleAgentRuntime";

export {
  createChatRuntimeQueueTarget,
} from "./queue/createChatRuntimeQueueTarget";
export type {
  CreateChatRuntimeQueueTargetOptions,
} from "./queue/createChatRuntimeQueueTarget";

export {
  addAssistantErrorMessage,
  addUserErrorMessage,
  clearErrorMessagesBeforeSend,
  errorMessageCleanupPolicy,
  removeAssistantErrorResponse,
  removeUserErrorMessage,
} from "./operations/errorMessages";
export type {
  AssistantErrorMessageInput,
  UserErrorMessageInput,
} from "./operations/errorMessages";
export { clearTransientMessages } from "./operations/transientMessages";
export type {
  TransientMessageCleanupPolicy,
} from "./operations/transientMessages";
export { findChatMessageById } from "./operations/messageLookup";
export { removeLastTurn } from "./operations/turns";

export {
  createMainBranchHistoryTurns,
  createMultiBranchHistoryTurns,
} from "./history/createMainBranchHistoryTurns";
export type {
  CreateMainBranchHistoryTurnsOptions,
  CreateMultiBranchHistoryTurnsOptions,
  HistorySource,
  HistoryBranchMessageContext,
  HistoryBranchMessagePredicate,
  HistoryBranchMetadataFactory,
  HistoryCreatedAtFactory,
  HistoryInputMessagePredicate,
  HistorySelectionFactory,
  HistoryTurnIdFactory,
  HistoryTurnMetadataFactory,
} from "./history/createMainBranchHistoryTurns";

export {
  AgUiAgentSource,
  createAgUiAgentSource,
} from "./source/AgUiAgentSource";
export type {
  AgUiAgentInput,
  AgUiAgentSourceOptions,
} from "./source/AgUiAgentSource";

export type {
  AnswerSource,
  AnswerSourceConfig,
  ChatSourceEvent,
  ChatSourceMessageContext,
  ChatSourceRunContext,
  DeleteSourceMessagesContext,
} from "./source/answer-source";
export {
  createMessageStore,
} from "./source/message-store";
export type {
  MessageStore,
} from "./source/message-store";

export {
  ChatProvider,
  useBranchMessages,
  useChatBranch,
  useChatBranchSelection,
  useChatExtensions,
  useChatMode,
  useChatRuntime,
  useChatSelector,
  useChatSnapshot,
  useChatStatus,
  useChatTurn,
  useChatTurnIds,
  useSelectBranch,
  useSelectedBranchId,
} from "./context/ChatContext";
export type {
  ChatProviderProps,
} from "./context/ChatContext";

export {
  createChatExtensionStore,
  useChatExtension,
} from "./extensions/ChatExtensionStore";
export type {
  ChatExtensionStore,
  ExtensionTarget,
} from "./extensions/ChatExtensionStore";

export {
  createFrameRenderer,
} from "./frame/createFrameRenderer";
export type {
  CreateFrameRendererOptions,
  FrameCardComponent,
  FrameCardCondition,
  FrameCardProps,
  FrameCardRegistration,
  FrameRenderer,
  FrameRendererCards,
} from "./frame/createFrameRenderer";
export {
  FrameSlot,
} from "./frame/FrameSlot";
export type {
  FrameSlotProps,
} from "./frame/FrameSlot";
export {
  groupAdjacentMessages,
} from "./frame/messageGroups";
export type {
  MessageGroup,
  MessageGroupContext,
  MessageRenderContext,
} from "./frame/types";
export {
  BranchView,
} from "./view/BranchView";
export type {
  BranchViewProps,
} from "./view/BranchView";
export {
  ChatRuntimeView,
  chatRuntimeClassNames,
} from "./view/ChatRuntimeView";
export type {
  ChatRuntimeClassNames,
  ChatRuntimeViewProps,
} from "./view/ChatRuntimeView";
export {
  TurnView,
} from "./view/TurnView";
export type {
  TurnInputRenderer,
  TurnViewProps,
} from "./view/TurnView";

export * from "./plugins/chat-turn-navigation";
