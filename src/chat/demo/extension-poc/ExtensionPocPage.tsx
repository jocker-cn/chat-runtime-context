import {useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore} from "react";
import {
    ChatRuntimeView, ChatTurnNavigationRail, useChatTurnNavigation,
    createChatExtensionStore, findChatMessageById,
    type ChatExtensionStore, type ChatViewportAdapter, type FrameCardProps,
} from "../../../core";
import {demoRenderer, type DemoChatExtensions} from "../demoRenderer";
import {getDemoMessageText, type DemoMessage} from "../demoMessage";
import {createExtensionPocRuntime, type ChatSubmission} from "./extensionPocRuntime";
import {chatData, type PocChatSession} from "./chatHistory";
import {chartExample} from "./chartExample";
import {ModelControls} from "./ModelControls";
import {
    CommandComposer, CommandMessageContent, getPluginWorkspace,
    toCommandRequest, usePluginCatalog, type ComposerApi,
} from "../../../features/plugin-command";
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

/** A single session page. History, Runtime and message interactions stay here. */
export function ExtensionPocPage({sessionId, example = false, onCreated}: {
    sessionId?: string;
    example?: boolean;
    onCreated?(id: string): void;
}) {
    const threadId = sessionId ?? (example ? "chart-example" : "empty-draft");
    const [session, setSession] = useState<PocChatSession & {messages: DemoMessage[]} | undefined>(() => {
        if (sessionId) { return; }
        return {id: threadId, title: example ? "图表示例" : "新对话", messages: example ? chartExample() : []};
    });
    const history = session?.id === threadId ? session.messages : undefined;
    const title = session?.id === threadId ? session.title : "新对话";
    const [historyError, setHistoryError] = useState("");
    const [reload, setReload] = useState(0);
    useEffect(() => {
        if (!sessionId || session?.id === sessionId) { return; }
        let active = true;
        setHistoryError("");
        void Promise.all([chatData.getSession(sessionId), chatData.getHistory(sessionId)]).then(([metadata, messages]) => {
            if (!active) { return; }
            setSession({...metadata, messages});
        }).catch((reason: unknown) => {
            if (active) { setHistoryError(reason instanceof Error ? reason.message : "聊天记录暂时无法加载。"); }
        });
        return () => {
            active = false;
        };
    }, [sessionId, session?.id, reload]);

    const controller = useMemo(() => createExtensionPocRuntime({
        threadId,
        sseUrl: import.meta.env.VITE_COPILOT_SSE_URL,
        history,
    }), [threadId, history]);
    const lifecycle = useRef(0);
    const currentController = useRef(controller);
    const mounted = useRef(false);
    useEffect(() => {
        currentController.current = controller;
        mounted.current = true;
        const version = ++lifecycle.current;
        // Loading, StrictMode remounts and opening settings must not rewrite an unchanged transcript.
        let last = history ? controller.historyKey() : undefined;
        let active = true;
        const save = () => {
            if (!sessionId || !history) { return; }
            const next = controller.historyKey();
            if (next === last) { return; }
            last = next;
            void chatData.saveHistory(sessionId, controller.readHistory()).catch((reason: unknown) => {
                if (last === next) { last = undefined; }
                if (active) { setFormError(`聊天记录保存失败，${reason instanceof Error ? reason.message : String(reason)}`); }
            });
        };
        const unsubscribe = controller.runtime.subscribe(() => {
            const status = controller.runtime.getSnapshot().status;
            if (status !== "running" && status !== "closed") { save(); }
        });
        return () => {
            active = false;
            mounted.current = false;
            unsubscribe();
            save();
            queueMicrotask(() => {
                if (currentController.current !== controller || lifecycle.current === version) { void controller.dispose(); }
            });
        };
    }, [controller, history, sessionId]);

    const [compact, setCompact] = useState(false);
    const internal = useMemo(() => [compactMode(setCompact), stockCommands], []);
    const catalog = usePluginCatalog(getPluginWorkspace(pocResources), internal);
    const composer = useRef<ComposerApi>(null);
    const [secondaryEnabled, setSecondaryEnabled] = useState(true);
    const [reference, setReference] = useState<{ id: string; text: string }>();
    const [formError, setFormError] = useState("");
    const viewportRef = useRef<HTMLDivElement>(null);
    const {store: workbench, messages, dock} = useChatWorkbench(controller, composer, viewportRef, setFormError);
    const viewportAdapter = useMemo(() => createSessionViewportAdapter(() => viewportRef.current), []);
    const getPreview = useCallback(({inputMessage, selectedMessages}: {
        inputMessage: DemoMessage;
        selectedMessages?: readonly DemoMessage[];
    }) => {
        const title = getDemoMessageText(inputMessage);
        const response = selectedMessages?.find((message) => message.role === "assistant");
        const body = response && getDemoMessageText(response).slice(0, 500).replace(/^ {0,3}(?:`{3,}|~{3,})[ \t]*chart\b[\s\S]*/im, "〔图表〕");
        return {title, body, ariaLabel: `预览：${title}`};
    }, []);
    const navigation = useChatTurnNavigation({runtime: controller.runtime, viewportAdapter, getPreview});
    useEffect(() => {
        controller.setSecondaryAgentEnabled(secondaryEnabled);
    }, [controller, secondaryEnabled]);
    const sessionExtensions = useMemo<DemoChatExtensions>(() => Object.assign(createChatExtensionStore(), {
        allowMessageEditing: !example,
        showApiRequest: !example,
        workbench: messages,
        readMessageText: controller.readText,
        getWorkflowMode,
        responseTraces: example ? undefined : controller.responseTraces,
        resolveResponseTrace: controller.resolveResponseTrace,
        resolveMessageById: (id: string) => findChatMessageById(controller.runtime, id),
        renderUserContent: (message: DemoMessage) => (
            <CommandMessageContent draft={message.commandDraft} text={getDemoMessageText(message)}/>
        ),
        editCommandDraft: (message: DemoMessage) => {
            if (!composer.current || !message.commandDraft) { return; }
            if (composer.current.getDraft().length && !window.confirm("用这条消息替换当前草稿？")) { return; }
            const original = message.referencedMessageId && findChatMessageById(controller.runtime, message.referencedMessageId);
            setReference(original ? {id: original.id, text: controller.readText(original)} : undefined);
            composer.current.restoreDraft(message.commandDraft);
        },
        chatFromHere: example ? undefined : (message: DemoMessage) => setReference({id: message.id, text: controller.readText(message)}),
        navigateToMessage: (id: string) => {
            setFormError(revealReferencedMessage(viewportRef.current, id) ? "" : "原消息已删除或当前分支不可见。");
        },
    }), [controller, messages, example]);
    const readWorkflowMode = () => sessionExtensions.getWorkflowMode?.();
    const workflowMode = useSyncExternalStore(
        useCallback((notify: () => void) => sessionExtensions.subscribe(...workflowModeExtension, notify), [sessionExtensions]),
        readWorkflowMode,
        readWorkflowMode,
    );
    const [starting, setStarting] = useState(false);
    const created = useRef<PocChatSession>(undefined);
    const firstMessage = useRef<ChatSubmission>(undefined);
    const enqueue = (id: string, message: ChatSubmission) => {
        controller.queue.enqueue(message);
        setReference((current) => current?.id === message.referencedMessageId ? undefined : current);
        setFormError("");
        if (title !== "新对话") { return; }
        const characters = Array.from(message.text.trim().replace(/\s+/g, " "));
        const name = characters.slice(0, 24).join("") + (characters.length > 24 ? "…" : "");
        setSession((current) => current?.id === id ? {...current, title: name} : current);
        void chatData.renameSession(id, name).catch((reason: unknown) => setFormError(String(reason)));
    };
    const sendMessage = async (message: ChatSubmission) => {
        if (sessionId) { return enqueue(sessionId, message); }
        if (!onCreated || example) { return; }
        // No real session yet. A failed create/read rejects onSend and keeps the editor draft intact.
        const version = lifecycle.current;
        setStarting(true);
        try {
            const metadata = created.current ??= await chatData.createSession();
            if (!mounted.current || lifecycle.current !== version) { return; }
            const messages = await chatData.getHistory(metadata.id);
            if (!mounted.current || lifecycle.current !== version) { return; }
            firstMessage.current = message;
            setSession({...metadata, messages});
            onCreated(metadata.id);
        } finally {
            setStarting(false);
        }
    };
    const handoff = useEffectEvent(enqueue);
    useEffect(() => {
        if (!history || !sessionId || sessionId !== created.current?.id || !firstMessage.current) { return; }
        const message = firstMessage.current;
        firstMessage.current = undefined;
        handoff(sessionId, message);
    }, [sessionId, history]);

    if (!history && !historyError) { return <div className={styles.chatEmpty} aria-busy="true">
        <p role="status">正在加载聊天记录…</p>
    </div>; }

    return (
        <section className={styles.chatColumn} data-compact={compact} aria-label={`聊天：${title}`}>
            {!example && <PendoChatSidecar runtime={controller.runtime} queue={controller.queue} secondaryEnabled={secondaryEnabled}/>}
            <ResponsiveSidePanel
                title="聊天设置" workbench={workbench} dock={dock}
                header={<div className={styles.chatHeader}><h2>{title}</h2>
                    {example && <small>本地示例 · 仅体验，不发送或保存</small>}
                </div>}
                panel={(
                    <div className={styles.chatSettings}>
                        <div className={styles.workflowModes} role="group" aria-label="工作流展示">
                            <p>工作流展示</p>
                            {workflowModes.map(({id, label}) => (
                                <button type="button" key={id} aria-pressed={workflowMode === id}
                                        onClick={() => sessionExtensions.set<WorkflowMode>(...workflowModeExtension, id)}>
                                    {label}
                                </button>
                            ))}
                        </div>
                        <label className={styles.agentToggle}>
                            <span>
                                <strong>Agent B</strong>
                                <small>开启后按轮次与 Agent A 对比</small>
                            </span>
                            <input
                                type="checkbox"
                                checked={secondaryEnabled}
                                onChange={(event) => setSecondaryEnabled(event.target.checked)}
                            />
                        </label>
                    </div>
                )}
            >
                {historyError && <p role="alert" className={styles.historyRetry}>{historyError}
                    <button type="button" onClick={() => setReload((value) => value + 1)}>重试加载</button>
                </p>}
                <div className={styles.chatBody}>
                    <ChatTurnNavigationRail navigation={navigation} ariaLabel="对话轮次导航"
                                            className={styles.navigationRail} markerClassName={styles.navigationMarker}
                                            tooltipClassName={styles.navigationTooltip}/>
                    <div ref={viewportRef} className={styles.chatViewport}>
                        <ChatRuntimeView runtime={controller.runtime} renderer={demoRenderer} extensions={sessionExtensions}
                                         renderInput={renderDemoInput}
                                         classNames={{root: styles.runtime, branch: styles.branch}}
                                         empty={history && <p className={styles.chatEmpty}>从下方输入框开始对话。</p>}
                                         loadingIndicator={<p className={styles.loading}>正在生成回复…</p>}/>
                    </div>
                </div>

                <div className={styles.composerArea}>
                    {formError && <p className={styles.formError} role="alert">{formError}</p>}
                    <CommandComposer catalog={catalog} ref={composer} toolbarExtra={<ModelControls/>} disabled={!history}
                        onSend={example || starting || (!sessionId && !onCreated) ? undefined : (submission, draft) => sendMessage({
                            text: submission.text, referencedMessageId: reference?.id,
                            command: toCommandRequest(catalog, submission),
                            commandDraft: draft.some((part) => part.kind === "ref") ? draft : undefined,
                        })}>
                        {reference && <div className={styles.selectedChip}>
                            <strong>Chat from here</strong>
                            <button type="button" className={styles.referenceLink} title={reference.text}
                                    aria-label="定位引用的原消息"
                                    onClick={() => sessionExtensions.navigateToMessage?.(reference.id)}>{reference.text}</button>
                            <button type="button" onClick={() => setReference(undefined)} aria-label="移除引用">×</button>
                        </div>}
                    </CommandComposer>
                </div>
            </ResponsiveSidePanel>
        </section>
    );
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
