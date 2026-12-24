window.guideNotes = {
  AgUiAgentSource: "Implements AnswerSource. It calls agent.runAgent and exposes separate channels for run events and messages.",
  AsyncQueue: "Turns start, finish and error callbacks into an async stream of branch events. The reader delivers reply text.",
  AgentMessageReader: "Notifies listeners when onMessagesChanged fires. Reads agent.messages directly without keeping a second copy.",
  CompareChatRuntime: "A turn can run multiple agents in parallel. Each source has its own branch, which you can inspect or cancel independently.",
  ChatRuntimeSnapshot: "Tracks runtime status, turn order, branch IDs and selections. Each branch has a reader for its messages.",
  BranchMessageHub: "Shares one subscription per reader and uses branch scopes to exclude prior messages and the current question.",
  ChatProvider: "Makes the runtime and application extensions available to descendants through React hooks.",
  TurnView: "Displays the question with renderInput and creates a BranchView for each visible reply. Selecting one hides the others by default.",
  BranchView: "Watches the branch state and messages. FrameListView groups the messages before the renderer selects their cards.",
};
window.guideSteps = [
  ["Queue the submission", "CommandComposer sends input to useChatSession. QueueScheduler picks a due item. The dispatch target calls runtime.send with the input and options. Simple pages can call send directly."],
  ["Create a turn", "The runtime creates a ChatTurn and a user message, then starts a ChatBranch for every requested source. The handle identifies the accepted turn and its branches."],
  ["Start the agent", "The source appends the question, calls runAgent with a subscriber and connects the abort signal to abortRun. Each agent maintains a separate message list."],
  ["Convert the stream", "SseAdapterAgent extends BackendTransportAgent. Each valid packet produces a RAW event followed by its AG-UI events. The SDK applies updates and calls subscribers."],
  ["Track the run", "AgentSubscriber emits branch-started, branch-completed or branch-error. The runtime reads the async queue and waits for the source stream to close before settling the branch."],
  ["Route the reply", "AgentMessageReader receives change notifications. FrameScheduler batches them. BranchMessageScope excludes earlier messages and the prompt, then reads once more at the end."],
  ["Render the turn", "ChatRuntimeView provides chat context and focus management. ChatRuntimeContent observes status and turn IDs. TurnView can show the question before any reply arrives."],
  ["Render one branch", "useBranchRenderState combines branch status with messages from the reader. BranchView passes nonempty replies to FrameListView for grouping."],
  ["Choose the card", "FrameMessage calls renderer.getCard. The first matching rule for the role wins. The selected card receives the message and its rendering context."],
];
