import {useCallback, useMemo, useRef, useState, useSyncExternalStore} from "react";
import {
    ChatRuntimeView, ChatTurnNavigationRail, useChatTurnNavigation,
    createChatExtensionStore, findChatMessageById,
    type ChatExtensionStore, type ChatViewportAdapter, type FrameCardProps,
} from "../../../core";
import {demoRenderer, type DemoChatExtensions} from "../demoRenderer";
import {getDemoMessageText, type DemoMessage} from "../demoMessage";
import {useChatSession, type ChatPageProps} from "./useChatSession";
import {ModelControls} from "./ModelControls";
import {FilePreview, useFilePreview, VoiceButton} from "./ComposerExtras";
import {
    CommandComposer, CommandMessageContent, PluginStatusBar,
    toCommandRequest, type ComposerApi, type CommandComposerProps,
} from "../../../features/plugin-command";
import {getPluginWorkspace, usePluginCatalog} from "../../../features/plugin-management";
import {compactMode} from "./plugins/compact";
import {pocResources} from "./plugins/resources";
import {stockCommands} from "../../../features/stocks/commands";
import styles from "./ExtensionPocPage.module.css";
import {PendoChatSidecar} from "./analytics/sidecars";
import {workflowModeExtension, type WorkflowMode} from "./WorkflowStatusCard";
import {useChatWorkbench} from "./workbench/chatWorkbench";
import type {WorkbenchStore} from "../../../features/workbench";
import {ResponsiveSidePanel} from "./ResponsiveSidePanel";

const workflowModes = [
    {id: "single", label: "Single line"},
    {id: "list", label: "Expandable list"},
    {id: "icons", label: "Status icons"},
] as const;

export interface ChatFeatures extends Pick<ChatPageProps, "defaultSecondaryEnabled"> {
    registerWorkbench?: (store: WorkbenchStore) => void;
    allowChatFromHere?: boolean;
    showApiRequest?: boolean;
}

type Reference = {id: string; text: string};

/** One session owns the transcript, navigation, workbench and composer. */
export function ExtensionPocPage(props: ChatPageProps & ChatFeatures) {
    const {
        controller, title, ready, historyError, retry, formError, setFormError,
        secondaryEnabled, setSecondaryEnabled, send, example,
    } = useChatSession(props);
    const [compact, setCompact] = useState(false);
    const files = useFilePreview();
    const internal = useMemo(() => [files.plugin, compactMode(setCompact), stockCommands], [files.plugin]);
    const catalog = usePluginCatalog(getPluginWorkspace(pocResources), internal);
    const composer = useRef<ComposerApi>(null);
    const [reference, setReference] = useState<Reference>();

    const viewportRef = useRef<HTMLDivElement>(null);
    const {store: workbench, messages, dock} = useChatWorkbench(controller, composer, viewportRef, setFormError, props.registerWorkbench);
    const viewportAdapter = useMemo(() => createSessionViewportAdapter(() => viewportRef.current), []);
    const navigation = useChatTurnNavigation({runtime: controller.runtime, viewportAdapter, getPreview: previewTurn});

    const editCommandDraft = useCallback((message: DemoMessage) => {
        if (!composer.current || !message.commandDraft) { return; }
        if (composer.current.getDraft().length && !window.confirm("用这条消息替换当前草稿？")) { return; }
        const original = message.referencedMessageId && findChatMessageById(controller.runtime, message.referencedMessageId);
        setReference(original ? {id: original.id, text: controller.readText(original)} : undefined);
        composer.current.restoreDraft(message.commandDraft);
    }, [controller]);

    const navigateToMessage = useCallback((id: string) => {
        const found = revealReferencedMessage(viewportRef.current, id);
        setFormError(found ? "" : "The original message was deleted or is hidden in this branch.");
    }, [setFormError]);

    const sessionExtensions = useMemo<DemoChatExtensions>(() => Object.assign(createChatExtensionStore(), {
        allowMessageEditing: !example,
        showApiRequest: !example && props.showApiRequest !== false,
        workbench: messages,
        readMessageText: controller.readText,
        responseTraces: example ? undefined : controller.responseTraces,
        resolveResponseTrace: controller.resolveResponseTrace,
        resolveMessageById: (id: string) => findChatMessageById(controller.runtime, id),
        chatFromHere: example || props.allowChatFromHere === false ? undefined : (message: DemoMessage) => setReference({id: message.id, text: controller.readText(message)}),
        renderUserContent: (message: DemoMessage) => <CommandMessageContent
            catalog={catalog} draft={message.commandDraft} text={getDemoMessageText(message)}/>,
        editCommandDraft,
        navigateToMessage,
        getWorkflowMode,
    }), [controller, example, messages, editCommandDraft, navigateToMessage, catalog, props.showApiRequest, props.allowChatFromHere]);
    const readWorkflowMode = () => sessionExtensions.getWorkflowMode?.();
    const workflowMode = useSyncExternalStore(
        useCallback((notify: () => void) => sessionExtensions.subscribe(...workflowModeExtension, notify), [sessionExtensions]),
        readWorkflowMode,
        readWorkflowMode,
    );

    const onSend: CommandComposerProps["onSend"] = send && (async (submission, draft) => {
        await send({
            text: submission.text,
            referencedMessageId: reference?.id,
            command: toCommandRequest(catalog, submission),
            commandDraft: draft.some((part) => part.kind === "ref") ? draft : undefined,
        });
        files.clear();
        setReference((current) => current?.id === reference?.id ? undefined : current);
    });

    if (!ready && !historyError) {
        return <div className={styles.chatEmpty} aria-busy="true">
            <p role="status">正在加载聊天记录…</p>
        </div>;
    }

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
                    <button type="button" onClick={retry}>重试加载</button>
                </p>}
                <div className={styles.chatBody}>
                    <ChatTurnNavigationRail navigation={navigation} ariaLabel="对话轮次导航"
                                            className={styles.navigationRail} markerClassName={styles.navigationMarker}
                                            tooltipClassName={styles.navigationTooltip}/>
                    <div ref={viewportRef} className={styles.chatViewport}>
                        <ChatRuntimeView runtime={controller.runtime} renderer={demoRenderer} extensions={sessionExtensions}
                                         renderInput={renderDemoInput}
                                         classNames={{root: styles.runtime, branch: styles.branch}}
                                         empty={ready && <p className={styles.chatEmpty}>从下方输入框开始对话。</p>}
                                         loadingIndicator={<p className={styles.loading}>正在生成回复…</p>}/>
                    </div>
                </div>

                <div className={styles.composerArea}>
                    {formError && <p className={styles.formError} role="alert">{formError}</p>}
                    <input type="file" hidden multiple aria-label="Choose local files" {...files.inputProps}/>
                    <CommandComposer catalog={catalog} ref={composer} disabled={!ready} onSend={onSend}
                                     slots={{
                                         editorTop: <>
                                             <FilePreview items={files.items} onRemove={files.remove}/>
                                             <PluginStatusBar/>
                                         </>,
                                         toolbarEnd: <><ModelControls/><VoiceButton/></>,
                                     }}>
                        {reference && <div className={styles.selectedChip}>
                            <strong>Chat from here</strong>
                            <button type="button" className={styles.referenceLink} title={reference.text}
                                    aria-label="定位引用的原消息"
                                    onClick={() => navigateToMessage(reference.id)}>{reference.text}</button>
                            <button type="button" onClick={() => setReference(undefined)} aria-label="移除引用">×</button>
                        </div>}
                    </CommandComposer>
                </div>
            </ResponsiveSidePanel>
        </section>
    );
}

function previewTurn({inputMessage, selectedMessages}: {
    inputMessage: DemoMessage;
    selectedMessages?: readonly DemoMessage[];
}) {
    const title = getDemoMessageText(inputMessage);
    const response = selectedMessages?.find((message) => message.role === "assistant");
    const body = response && getDemoMessageText(response).slice(0, 500).replace(/^ {0,3}(?:`{3,}|~{3,})[ \t]*chart\b[\s\S]*/im, "〔图表〕");
    return {title, body, ariaLabel: `预览：${title}`};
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
