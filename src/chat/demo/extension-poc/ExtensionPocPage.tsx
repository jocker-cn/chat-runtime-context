import {useCallback, useMemo, useRef, useState, useSyncExternalStore, type RefObject} from "react";
import {
    ChatRuntimeView, ChatTurnNavigationRail, useChatTurnNavigation,
    createChatExtensionStore, findChatMessageById,
    type ChatExtensionStore, type ChatViewportAdapter, type FrameCardProps,
} from "../../../core";
import {demoRenderer, type DemoChatExtensions} from "../demoRenderer";
import {getDemoMessageText, type DemoMessage} from "../demoMessage";
import {useChatSession, type ChatPageProps} from "./useChatSession";
import {ModelControls} from "./ModelControls";
import {
    CommandComposer, CommandMessageContent,
    toCommandRequest, type ComposerApi, type CommandComposerProps, type CommandCatalog,
} from "../../../features/plugin-command/composer";
import {getPluginWorkspace, usePluginCatalog} from "../../../features/plugin-command";
import {compactMode} from "./plugins/compact";
import {pocResources} from "./plugins/resources";
import {stockCommands} from "../../../features/stocks/commands";
import styles from "./ExtensionPocPage.module.css";
import {PendoChatSidecar} from "./analytics/sidecars";
import {workflowModeExtension, type WorkflowMode} from "./WorkflowStatusCard";
import {useChatWorkbench} from "./workbench/chatWorkbench";
import {ResponsiveSidePanel} from "./ResponsiveSidePanel";

const workflowModes = [
    {id: "single", label: "Single line"},
    {id: "list", label: "Expandable list"},
    {id: "icons", label: "Status icons"},
] as const;

type Session = ReturnType<typeof useChatSession>;
type Reference = { id: string; text: string };
type ChatActions = ReturnType<typeof useChatActions>;

function previewTurn({inputMessage, selectedMessages}: {
    inputMessage: DemoMessage;
    selectedMessages?: readonly DemoMessage[];
}) {
    const title = getDemoMessageText(inputMessage);
    const response = selectedMessages?.find((message) => message.role === "assistant");
    const body = response && getDemoMessageText(response).slice(0, 500).replace(/^ {0,3}(?:`{3,}|~{3,})[ \t]*chart\b[\s\S]*/im, "〔图表〕");
    return {title, body, ariaLabel: `预览：${title}`};
}

function useChatActions({controller, example, setFormError}: Session) {
    const viewport = useRef<HTMLDivElement>(null);
    const composer = useRef<ComposerApi>(null);
    const [reference, setReference] = useState<Reference>();
    const {store, messages, dock} = useChatWorkbench(controller, composer, viewport, setFormError);
    const extensions = useMemo<DemoChatExtensions>(() => {
        const navigateToMessage = (id: string) => {
            setFormError(revealReferencedMessage(viewport.current, id) ? "" : "The original message was deleted or is hidden in this branch.");
        };
        const actions = messageActions(controller, composer, setReference, example);
        return Object.assign(createChatExtensionStore(), actions, {workbench: messages, navigateToMessage});
    }, [controller, messages, example, setFormError]);
    return {viewport, composer, store, dock, extensions, reference, setReference};
}

function messageActions(controller: Session["controller"], composer: RefObject<ComposerApi | null>,
                        setReference: (value?: Reference) => void, example: boolean) {
    const resolveMessageById = (id: string) => findChatMessageById(controller.runtime, id);
    const refer = (message?: DemoMessage) => setReference(message && {id: message.id, text: controller.readText(message)});
    return {
        allowMessageEditing: !example, showApiRequest: !example,
        responseTraces: example ? undefined : controller.responseTraces,
        readMessageText: controller.readText, resolveResponseTrace: controller.resolveResponseTrace,
        getWorkflowMode, resolveMessageById, renderUserContent,
        chatFromHere: example ? undefined : refer,
        editCommandDraft: (message: DemoMessage) => restoreMessage(composer.current, message, () => {
            refer(message.referencedMessageId ? resolveMessageById(message.referencedMessageId) : undefined);
        }),
    };
}

function renderUserContent(message: DemoMessage) {
    return <CommandMessageContent draft={message.commandDraft} text={getDemoMessageText(message)}/>;
}

function restoreMessage(composer: ComposerApi | null, message: DemoMessage, restoreReference: () => void) {
    if (!composer || !message.commandDraft) { return; }
    if (composer.getDraft().length && !window.confirm("用这条消息替换当前草稿？")) { return; }
    restoreReference();
    composer.restoreDraft(message.commandDraft);
}

function WorkflowModes({store}: {store: DemoChatExtensions}) {
    const subscribe = useCallback((notify: () => void) => store.subscribe(...workflowModeExtension, notify), [store]);
    const readMode = () => store.getWorkflowMode?.();
    const selected = useSyncExternalStore(subscribe, readMode, readMode);
    return <div className={styles.workflowModes} role="group" aria-label="工作流展示">
        <p>工作流展示</p>
        {workflowModes.map(({id, label}) => (
            <button type="button" key={id} aria-pressed={selected === id}
                    onClick={() => store.set<WorkflowMode>(...workflowModeExtension, id)}>
                {label}
            </button>
        ))}
    </div>;
}

function ChatSettings({extensions, session}: {extensions: DemoChatExtensions; session: Session}) {
    return <div className={styles.chatSettings}>
        <WorkflowModes store={extensions}/>
        <label className={styles.agentToggle}>
            <span>
                <strong>Agent B</strong>
                <small>开启后按轮次与 Agent A 对比</small>
            </span>
            <input type="checkbox" checked={session.secondaryEnabled}
                   onChange={(event) => session.setSecondaryEnabled(event.target.checked)}/>
        </label>
    </div>;
}

function ReferenceChip({actions}: {actions: ChatActions}) {
    const {reference, extensions, setReference} = actions;
    if (!reference) { return null; }
    return <div className={styles.selectedChip}>
        <strong>Chat from here</strong>
        <button type="button" className={styles.referenceLink} title={reference.text} aria-label="定位引用的原消息"
                onClick={() => extensions.navigateToMessage?.(reference.id)}>{reference.text}</button>
        <button type="button" onClick={() => setReference(undefined)} aria-label="移除引用">×</button>
    </div>;
}

function commandSender(catalog: CommandCatalog, send: Session["send"], actions: ChatActions): CommandComposerProps["onSend"] {
    if (!send) { return; }
    const {reference, setReference} = actions;
    return async (submission, draft) => {
        await send({
            text: submission.text, referencedMessageId: reference?.id,
            command: toCommandRequest(catalog, submission),
            commandDraft: draft.some((part) => part.kind === "ref") ? draft : undefined,
        });
        setReference((current) => current?.id === reference?.id ? undefined : current);
    };
}

interface ChatContent {
    session: Session;
    actions: ChatActions;
}

function SessionComposer({session, actions, catalog}: ChatContent & {catalog: CommandCatalog}) {
    return <div className={styles.composerArea}>
        {session.formError && <p className={styles.formError} role="alert">{session.formError}</p>}
        <CommandComposer catalog={catalog} ref={actions.composer} toolbarExtra={<ModelControls/>}
                         disabled={!session.ready} onSend={commandSender(catalog, session.send, actions)}>
            <ReferenceChip actions={actions}/>
        </CommandComposer>
    </div>;
}

function Conversation({session: {controller: {runtime}, ready}, actions: {viewport, extensions}}: ChatContent) {
    const viewportAdapter = useMemo(() => createSessionViewportAdapter(() => viewport.current), [viewport]);
    const navigation = useChatTurnNavigation({runtime, viewportAdapter, getPreview: previewTurn});
    return <div className={styles.chatBody}>
        <ChatTurnNavigationRail navigation={navigation} ariaLabel="对话轮次导航" className={styles.navigationRail}
                                markerClassName={styles.navigationMarker} tooltipClassName={styles.navigationTooltip}/>
        <div ref={viewport} className={styles.chatViewport}>
            <ChatRuntimeView runtime={runtime} renderer={demoRenderer} extensions={extensions} renderInput={renderDemoInput}
                             classNames={{root: styles.runtime, branch: styles.branch}}
                             empty={ready && <p className={styles.chatEmpty}>从下方输入框开始对话。</p>}
                             loadingIndicator={<p className={styles.loading}>正在生成回复…</p>}/>
        </div>
    </div>;
}

function SessionPanel({session, actions, catalog}: ChatContent & {catalog: CommandCatalog}) {
    const header = <div className={styles.chatHeader}><h2>{session.title}</h2>
        {session.example && <small>本地示例 · 仅体验，不发送或保存</small>}
    </div>;
    return <ResponsiveSidePanel title="聊天设置" workbench={actions.store} dock={actions.dock} header={header}
                                panel={<ChatSettings extensions={actions.extensions} session={session}/>}>
        {session.historyError && <p role="alert" className={styles.historyRetry}>{session.historyError}
            <button type="button" onClick={session.retry}>重试加载</button>
        </p>}
        <Conversation session={session} actions={actions}/>
        <SessionComposer session={session} actions={actions} catalog={catalog}/>
    </ResponsiveSidePanel>;
}

/** The page owns a single chat. Cards receive only the registered message interactions. */
export function ExtensionPocPage(props: ChatPageProps) {
    const session = useChatSession(props);
    const actions = useChatActions(session);
    const [compact, setCompact] = useState(false);
    const internal = useMemo(() => [compactMode(setCompact), stockCommands], []);
    const catalog = usePluginCatalog(getPluginWorkspace(pocResources), internal);
    if (!session.ready && !session.historyError) {
        return <div className={styles.chatEmpty} aria-busy="true"><p role="status">正在加载聊天记录…</p></div>;
    }
    const {runtime, queue} = session.controller;
    return <section className={styles.chatColumn} data-compact={compact} aria-label={`聊天：${session.title}`}>
        {!session.example && <PendoChatSidecar runtime={runtime} queue={queue} secondaryEnabled={session.secondaryEnabled}/>}
        <SessionPanel session={session} actions={actions} catalog={catalog}/>
    </section>;
}

function getWorkflowMode(this: ChatExtensionStore): WorkflowMode {
    return this.get<WorkflowMode>(...workflowModeExtension) ?? "icons";
}

function createSessionViewportAdapter(getViewport: () => HTMLElement | null): ChatViewportAdapter {
    return {
        getScrollElement: getViewport,
        revealItem: (item, options) => {
            findMessageElement(getViewport(), "data-turn-id", item.turnId)?.scrollIntoView({
                behavior: options.behavior === "instant" ? "auto" : options.behavior,
                block: options.align, inline: "nearest",
            });
        },
    };
}

function revealReferencedMessage(viewport: HTMLElement | null, messageId: string) {
    const element = findMessageElement(viewport, "data-message-id", messageId);
    if (!element) { return false; }
    element.scrollIntoView({behavior: "smooth", block: "center", inline: "nearest"});
    element.focus({preventScroll: true});
    return true;
}

function findMessageElement(viewport: HTMLElement | null, attribute: string, value: string) {
    // Comparing values avoids turning arbitrary message IDs into CSS selectors.
    return Array.from(viewport?.querySelectorAll<HTMLElement>(`[${attribute}]`) ?? [])
        .find((element) => element.getAttribute(attribute) === value);
}

function renderDemoInput(props: FrameCardProps<DemoMessage>) {
    const Card = demoRenderer.getCard(props.message, props.context);
    return <Card {...props}/>;
}
