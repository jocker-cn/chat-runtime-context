import {useCallback, useRef, useState} from "react";
import {ExtensionPocPage} from "./ExtensionPocPage";
import {ExtensionPocSidebar, type ChatDestination} from "./ExtensionPocSidebar";
import {pocResources, pocPluginIcons} from "./plugins/resources";
import {getPluginWorkspace, PluginSettings} from "../../../features/plugin-command";
import styles from "./ExtensionPocPage.module.css";
import "../../../theme/tokens.css";
import {ExtensionPocAnalytics, PendoWorkspaceSidecar} from "./analytics/sidecars";

type ChatPage = ChatDestination & {key: number};

function selectChat(current: ChatPage | undefined, destination: ChatDestination): ChatPage {
    if (current?.kind === destination.kind &&
        (current.kind !== "session" || destination.kind === "session" && current.id === destination.id)) {
        return current;
    }
    return {...destination, key: (current?.key ?? 0) + 1};
}

function useSettingsNavigation() {
    const [settings, setSettings] = useState(false);
    const [visited, setVisited] = useState(false);
    const settingsDirty = useRef(false);
    const onDirtyChange = useCallback((dirty: boolean) => { settingsDirty.current = dirty; }, []);
    const canNavigate = useCallback(() => {
        if (settingsDirty.current && !window.confirm("尚有未保存的配置修改，确定放弃吗？")) { return false; }
        settingsDirty.current = false;
        return true;
    }, []);
    const openSettings = () => { setVisited(true); setSettings(true); };
    return {settings, visited, onDirtyChange, canNavigate, openSettings, setSettings};
}

function useChatNavigation(canNavigate: () => boolean, setSettings: (open: boolean) => void) {
    const [chat, setChat] = useState<ChatPage>();
    const openChat = useCallback((destination: ChatDestination) => {
        if (!canNavigate()) { return; }
        setChat((current) => selectChat(current, destination));
        setSettings(false);
    }, [canNavigate, setSettings]);
    const onCreated = useCallback((id: string) => {
        // Keep the initiating page alive until it hands its first submission to the new runtime.
        setChat((current) => current?.kind === "empty" ? {kind: "session", id, key: current.key} : current);
    }, []);
    return {chat, openChat, onCreated};
}

function WorkspaceContent({chat, onCreated, settings, visited, onDirtyChange}: {
    chat?: ChatPage; onCreated(id: string): void; settings: boolean; visited: boolean; onDirtyChange(dirty: boolean): void;
}) {
    return <div className={styles.contentArea}>
        <div hidden={settings} className={styles.conversationArea}>
            {chat && <ExtensionPocPage key={chat.key} sessionId={chat.kind === "session" ? chat.id : undefined}
                                       example={chat.kind === "example"} onCreated={onCreated}/>}
        </div>
        <section className={styles.settingsPage} aria-label="插件管理页面" hidden={!settings}>
            {visited && <PluginSettings workspace={getPluginWorkspace(pocResources)} active={settings}
                                        systemIcons={pocPluginIcons} onDirtyChange={onDirtyChange}/>}
        </section>
    </div>;
}

export function ExtensionPocLayout() {
    const {settings, visited, onDirtyChange, canNavigate, openSettings, setSettings} = useSettingsNavigation();
    const {chat, openChat, onCreated} = useChatNavigation(canNavigate, setSettings);
    return (
        <ExtensionPocAnalytics><main className={styles.page}>
            <PendoWorkspaceSidecar view={settings ? "plugin" : "chat"}/>
            <ExtensionPocSidebar selection={chat} settings={settings}
                                 onSelectSession={openChat} onOpenSettings={openSettings} canNavigate={canNavigate}/>
            <WorkspaceContent chat={chat} onCreated={onCreated} settings={settings}
                              visited={visited} onDirtyChange={onDirtyChange}/>
        </main></ExtensionPocAnalytics>
    );
}
