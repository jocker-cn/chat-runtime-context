import {useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState} from "react";
import {chatData, type PocChatSession} from "./chatHistory";
import styles from "./ExtensionPocPage.module.css";

export type ChatDestination = {kind: "session"; id: string} | {kind: "empty"} | {kind: "example"};

interface SidebarProps {
    selection?: ChatDestination;
    settings: boolean;
    onSelectSession(destination: ChatDestination): void;
    onOpenSettings(): void;
    canNavigate(): boolean;
}

function SidebarHeader({collapsed, historyId, toggle}: {collapsed: boolean; historyId: string; toggle(): void}) {
    const toggleLabel = collapsed ? "展开侧边栏" : "收起侧边栏";
    return <div className={styles.sidebarHeader}>
        {!collapsed && <h1>你的工作台</h1>}
        <button type="button" className={styles.sidebarToggle} title={toggleLabel} aria-label={toggleLabel}
                aria-controls={historyId} aria-expanded={!collapsed} onClick={toggle}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                 strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="3"/>
                <path d="M9 4v16"/>
            </svg>
        </button>
    </div>;
}

function FeatureButton({name, path, local, collapsed, active, onClick}: {
    name: string; path: string; local?: boolean; collapsed: boolean; active: boolean; onClick(): void;
}) {
    return <button type="button" aria-label={name} title={collapsed ? name : undefined}
                   aria-current={active ? "page" : undefined} onClick={onClick}>
        <span className={styles.featureIcon} aria-hidden="true">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={local ? 1.4 : 1.5}
                 strokeLinecap="round" strokeLinejoin="round">
                <path d={path}/>
            </svg>
        </span>
        {!collapsed && <>{name}{local && <small aria-hidden="true">本地</small>}</>}
    </button>;
}

function FeatureNav({collapsed, selection, settings, onSelectSession, onOpenSettings}: SidebarProps & {collapsed: boolean}) {
    return <nav className={styles.featureNav} aria-label="功能选择">
        <h2>功能</h2>
        <FeatureButton name="插件管理" active={settings} collapsed={collapsed} onClick={onOpenSettings}
                       path="M6 2.5v3M10 2.5v3M4.2 5.5h7.6v2a3.8 3.8 0 0 1-7.6 0v-2ZM8 11.3v2.2"/>
        <FeatureButton name="图表示例" local active={!settings && selection?.kind === "example"} collapsed={collapsed}
                       onClick={() => onSelectSession({kind: "example"})} path="M2 2v12h12M5 10l3-4 2 2 4-5"/>
    </nav>;
}

// A pending POST may refresh the directory, but must not replace a more recent navigation.
function useNewSession({selection, settings, onSelectSession, canNavigate}: SidebarProps) {
    const [creating, setCreating] = useState(false);
    const navigation = useRef(0);
    useLayoutEffect(() => () => { navigation.current++; }, [selection, settings]);
    const newChat = async () => {
        if (creating || !canNavigate()) { return; }
        const origin = navigation.current;
        setCreating(true);
        const session = await chatData.createSession().catch(() => undefined);
        setCreating(false);
        if (origin !== navigation.current) { return; }
        onSelectSession(session ? {kind: "session", id: session.id} : {kind: "empty"});
    };
    return {creating, newChat};
}

function NewSessionButton({collapsed, creating, newChat}: {collapsed: boolean; creating: boolean; newChat(): void}) {
    return <button className={styles.newChatButton} type="button" aria-label="新建对话" title={collapsed ? "新建对话" : undefined}
            disabled={creating} onClick={newChat}>
        <span className={styles.featureIcon} aria-hidden="true">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
                 strokeLinecap="round" strokeLinejoin="round">
                <path d="M7.3 2.7H4.2A1.7 1.7 0 0 0 2.5 4.4v7.4a1.7 1.7 0 0 0 1.7 1.7h7.4a1.7 1.7 0 0 0 1.7-1.7V8.7"/>
                <path d="M11.6 2.2a1.3 1.3 0 0 1 1.9 1.9L8.3 9.3l-2.4.5.5-2.4 5.2-5.2Z"/>
            </svg>
        </span>
        {!collapsed && "新建对话"}
    </button>;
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

/** The directory stays mounted when collapsed and never creates or caches a chat Runtime. */
function useDirectory({selection, settings, onSelectSession}: SidebarProps, creating: boolean) {
    const [sessions, setSessions] = useState<PocChatSession[]>();
    const [retry, setRetry] = useState(0);
    const selectInitial = useEffectEvent((first?: PocChatSession) => {
        if (selection || settings || creating) { return; }
        onSelectSession(first ? {kind: "session", id: first.id} : {kind: "empty"});
    });
    useEffect(() => watchDirectory((items) => {
        setSessions(items);
        selectInitial(items[0]);
    }), [retry]);
    const refresh = () => { setSessions(undefined); setRetry((value) => value + 1); };
    return {sessions, refresh};
}

function ChatSessionList({sidebar, collapsed, creating, historyId}: {
    sidebar: SidebarProps; collapsed: boolean; creating: boolean; historyId: string;
}) {
    const {sessions, refresh} = useDirectory(sidebar, creating);
    const selected = !sidebar.settings && sidebar.selection?.kind === "session" ? sidebar.selection.id : undefined;
    return <section id={historyId} hidden={collapsed} className={styles.historySection} aria-label="聊天历史">
        <h2>聊天历史</h2>
        {sessions?.length === 0 && <div className={styles.historyEmpty}>
            暂无对话
            <button type="button" aria-label="刷新聊天历史" onClick={refresh}>刷新</button>
        </div>}
        <HistoryList sessions={sessions ?? []} selected={selected} onSelect={sidebar.onSelectSession}/>
    </section>;
}

function HistoryList({sessions, selected, onSelect}: {
    sessions: PocChatSession[]; selected?: string; onSelect: SidebarProps["onSelectSession"];
}) {
    return <div className={styles.historyList}>
        {sessions.map(({id, title}) => (
            <button key={id} type="button" className={styles.historyItem} title={title}
                    aria-current={selected === id ? "page" : undefined}
                    onClick={() => onSelect({kind: "session", id})}>
                <span>{title}</span>
            </button>
        ))}
    </div>;
}

export function ExtensionPocSidebar(props: SidebarProps) {
    const [collapsed, setCollapsed] = useState(() => globalThis.matchMedia?.("(max-width: 700px)").matches ?? false);
    const historyId = useId();
    const {creating, newChat} = useNewSession(props);
    return <aside className={styles.sidebar} aria-label="工作台导航" data-collapsed={collapsed}>
        <SidebarHeader collapsed={collapsed} historyId={historyId} toggle={() => setCollapsed((value) => !value)}/>
        <NewSessionButton collapsed={collapsed} creating={creating} newChat={newChat}/>
        <FeatureNav {...props} collapsed={collapsed}/>
        <ChatSessionList sidebar={props} historyId={historyId} collapsed={collapsed} creating={creating}/>
        {!collapsed && <footer className={styles.sidebarFooter}>
            <small>{props.selection?.kind === "example" ? "示例内容仅在本页展示。" : "聊天记录由工作区保存。"}</small>
        </footer>}
    </aside>;
}
