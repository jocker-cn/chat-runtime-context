import {useEffect, useState, type ReactNode} from "react";
import {chatData, type PocChatSession} from "./chatHistory";
import styles from "./ExtensionPocPage.module.css";

export function ExtensionPocSidebar({activeSessionId, settings, onSelectSession, onOpenSettings, canNavigate}: {
    activeSessionId?: string;
    settings: boolean;
    onSelectSession(id: string): void;
    onOpenSettings(): void;
    canNavigate(): boolean;
}) {
    return (
        <aside className={styles.sidebar} aria-label="工作台导航">
            <div className={styles.sidebarHeader}>
                <span className={styles.overline}>AI WORKSPACE</span>
                <h1>你的工作台</h1>
            </div>
            <ChatSessionList
                activeSessionId={activeSessionId}
                settings={settings}
                onSelect={onSelectSession}
                canNavigate={canNavigate}
                featureNav={(
                    <nav className={styles.featureNav} aria-label="功能选择">
                        <h2>功能</h2>
                        <button type="button" aria-current={settings ? "page" : undefined} onClick={onOpenSettings}>
                            <span className={styles.featureIcon} aria-hidden="true">
                                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
                                     strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M6 2.5v3M10 2.5v3M4.2 5.5h7.6v2a3.8 3.8 0 0 1-7.6 0v-2ZM8 11.3v2.2"/>
                                </svg>
                            </span>
                            插件管理
                        </button>
                    </nav>
                )}
            />
            <footer className={styles.sidebarFooter}>
                <small>会话保留在当前页面，刷新后重置。</small>
            </footer>
        </aside>
    );
}

/** Owns session directory data; it never creates or caches a chat Runtime. */
function ChatSessionList({activeSessionId, settings, onSelect, canNavigate, featureNav}: {
    activeSessionId?: string;
    settings: boolean;
    onSelect(id: string): void;
    canNavigate(): boolean;
    featureNav?: ReactNode;
}) {
    const [sessions, setSessions] = useState<PocChatSession[]>([]);
    const [error, setError] = useState("");
    useEffect(() => {
        let active = true;
        let request = 0;
        const load = async () => {
            const version = ++request;
            try {
                const items = await chatData.listSessions();
                if (!active || version !== request) return;
                setSessions(items);
                setError("");
                if (!activeSessionId && items[0]) onSelect(items[0].id);
            } catch (reason) {
                if (active) setError(String(reason));
            }
        };
        const unsubscribe = chatData.subscribe(() => { void load(); });
        void load();
        return () => { active = false; unsubscribe(); };
    }, [activeSessionId, onSelect]);

    const newChat = async () => {
        if (!canNavigate()) return;
        try {
            const session = await chatData.createSession();
            onSelect(session.id);
        } catch (reason) { setError(String(reason)); }
    };
    return (
        <>
            <button className={styles.newChatButton} type="button" onClick={() => { void newChat(); }}>
                <span className={styles.featureIcon} aria-hidden="true">
                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
                         strokeLinecap="round" strokeLinejoin="round">
                        <path d="M7.3 2.7H4.2A1.7 1.7 0 0 0 2.5 4.4v7.4a1.7 1.7 0 0 0 1.7 1.7h7.4a1.7 1.7 0 0 0 1.7-1.7V8.7"/>
                        <path d="M11.6 2.2a1.3 1.3 0 0 1 1.9 1.9L8.3 9.3l-2.4.5.5-2.4 5.2-5.2Z"/>
                    </svg>
                </span>
                新建对话
            </button>
            {featureNav}
            <section className={styles.historySection} aria-label="聊天历史">
                <h2>聊天历史</h2>
                {error && <p role="alert" className={styles.formError}>{error}</p>}
                <div className={styles.historyList}>
                    {sessions.map((session) => (
                        <button key={session.id} type="button" className={styles.historyItem}
                                title={session.title}
                                aria-current={!settings && activeSessionId === session.id ? "page" : undefined}
                                onClick={() => onSelect(session.id)}>
                            <span>{session.title}</span>
                        </button>
                    ))}
                </div>
            </section>
        </>
    );
}
