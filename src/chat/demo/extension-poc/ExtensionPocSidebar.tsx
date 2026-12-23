import {useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode} from "react";
import {chatData, type PocChatSession} from "./chatHistory";
import type {ChatExample} from "./useChatSession";
import styles from "./ExtensionPocPage.module.css";

export type ChatDestination = {kind: "session"; id: string} | {kind: "empty"} | {kind: "example"; id: ChatExample};

const examples = [
    {id: "chart", label: "图表示例", icon: "M2 2v12h12M5 10l3-4 2 2 4-5"},
    {id: "release", label: "两轮对话示例", icon: "M2 2.5h12v9H7l-4 2.5v-2.5H2zM5 5.5h6M5 8.5h4"},
] as const;

export function ExtensionPocSidebar({selection, settings, onSelectSession, onOpenSettings, canNavigate, sidebarTools}: {
    sidebarTools?: (collapsed: boolean) => ReactNode;
    selection?: ChatDestination;
    settings: boolean;
    onSelectSession(destination: ChatDestination): void;
    onOpenSettings(): void;
    canNavigate(): boolean;
}) {
    const [collapsed, setCollapsed] = useState(() => globalThis.matchMedia?.("(max-width: 700px)").matches ?? false);
    const historyId = useId();
    const toggleLabel = collapsed ? "展开侧边栏" : "收起侧边栏";
    return (
        <aside className={styles.sidebar} aria-label="工作台导航" data-collapsed={collapsed}>
            <div className={styles.sidebarHeader}>
                {!collapsed && <h1>你的工作台</h1>}
                <button type="button" className={styles.sidebarToggle} title={toggleLabel} aria-label={toggleLabel}
                        aria-controls={historyId} aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)}>
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                         strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                        <rect x="3" y="4" width="18" height="16" rx="3"/>
                        <path d="M9 4v16"/>
                    </svg>
                </button>
            </div>
            <ChatSessionList
                collapsed={collapsed}
                historyId={historyId}
                selection={selection}
                settings={settings}
                onSelect={onSelectSession}
                canNavigate={canNavigate}
                featureNav={(
                    <nav className={styles.featureNav} aria-label="功能选择">
                        <h2>功能</h2>
                        <button type="button" aria-label="插件管理" title={collapsed ? "插件管理" : undefined}
                                aria-current={settings ? "page" : undefined} onClick={onOpenSettings}>
                            <span className={styles.featureIcon} aria-hidden="true">
                                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
                                     strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M6 2.5v3M10 2.5v3M4.2 5.5h7.6v2a3.8 3.8 0 0 1-7.6 0v-2ZM8 11.3v2.2"/>
                                </svg>
                            </span>
                            {!collapsed && "插件管理"}
                        </button>
                        {sidebarTools?.(collapsed)}
                        {examples.map(({id, label, icon}) => (
                            <button key={id} type="button" aria-label={label} title={collapsed ? label : undefined}
                                    aria-current={!settings && selection?.kind === "example" && selection.id === id ? "page" : undefined}
                                    onClick={() => onSelectSession({kind: "example", id})}>
                                <span className={styles.featureIcon} aria-hidden="true">
                                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"
                                         strokeLinecap="round" strokeLinejoin="round">
                                        <path d={icon}/>
                                    </svg>
                                </span>
                                {!collapsed && <>{label}<small aria-hidden="true">本地</small></>}
                            </button>
                        ))}
                    </nav>
                )}
            />
            {!collapsed && <footer className={styles.sidebarFooter}>
                <small>{selection?.kind === "example" ? "示例内容仅在本页展示。" : "聊天记录由工作区保存。"}</small>
            </footer>}
        </aside>
    );
}

/** Owns session directory data; it never creates or caches a chat Runtime. */
function ChatSessionList({selection, settings, onSelect, canNavigate, featureNav, collapsed, historyId}: {
    collapsed: boolean;
    historyId: string;
    selection?: ChatDestination;
    settings: boolean;
    onSelect(destination: ChatDestination): void;
    canNavigate(): boolean;
    featureNav?: ReactNode;
}) {
    const [sessions, setSessions] = useState<PocChatSession[]>([]);
    const [retry, setRetry] = useState(0);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    // A pending POST may refresh the directory, but must not replace a more recent navigation.
    const navigation = useRef(0);
    useLayoutEffect(() => () => { navigation.current++; }, [selection, settings]);
    const selectInitial = useEffectEvent((first?: PocChatSession) => {
        if (!selection && !settings && !creating) { onSelect(first ? {kind: "session", id: first.id} : {kind: "empty"}); }
    });
    useEffect(() => watchDirectory((items) => {
        setSessions(items);
        setLoading(false);
        selectInitial(items[0]);
    }), [retry]);

    const newChat = async () => {
        if (creating || !canNavigate()) { return; }
        const origin = navigation.current;
        setCreating(true);
        const session = await chatData.createSession().catch(() => undefined);
        setCreating(false);
        if (origin !== navigation.current) { return; }
        onSelect(session ? {kind: "session", id: session.id} : {kind: "empty"});
    };
    return (
        <>
            <button className={styles.newChatButton} type="button" aria-label="新建对话" title={collapsed ? "新建对话" : undefined}
                    disabled={creating} onClick={() => { void newChat(); }}>
                <span className={styles.featureIcon} aria-hidden="true">
                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
                         strokeLinecap="round" strokeLinejoin="round">
                        <path d="M7.3 2.7H4.2A1.7 1.7 0 0 0 2.5 4.4v7.4a1.7 1.7 0 0 0 1.7 1.7h7.4a1.7 1.7 0 0 0 1.7-1.7V8.7"/>
                        <path d="M11.6 2.2a1.3 1.3 0 0 1 1.9 1.9L8.3 9.3l-2.4.5.5-2.4 5.2-5.2Z"/>
                    </svg>
                </span>
                {!collapsed && "新建对话"}
            </button>
            {featureNav}
            <section id={historyId} hidden={collapsed} className={styles.historySection} aria-label="聊天历史">
                <h2>聊天历史</h2>
                {!loading && !sessions.length && <div className={styles.historyEmpty}>
                    暂无对话
                    <button type="button" aria-label="刷新聊天历史" onClick={() => {
                        setLoading(true);
                        setRetry((value) => value + 1);
                    }}>刷新</button>
                </div>}
                <div className={styles.historyList}>
                    {sessions.map((session) => (
                        <button key={session.id} type="button" className={styles.historyItem}
                                title={session.title}
                                aria-current={!settings && selection?.kind === "session" && selection.id === session.id ? "page" : undefined}
                                onClick={() => onSelect({kind: "session", id: session.id})}>
                            <span>{session.title}</span>
                        </button>
                    ))}
                </div>
            </section>
        </>
    );
}

function watchDirectory(receive: (items: PocChatSession[]) => void) {
    let request = 0;
    const load = async () => {
        const version = ++request;
        const items = await chatData.listSessions().catch(() => []);
        if (version === request) { receive(items); }
    };
    const unsubscribe = chatData.subscribe(load);
    void load();
    return () => {
        request++;
        unsubscribe();
    };
}
