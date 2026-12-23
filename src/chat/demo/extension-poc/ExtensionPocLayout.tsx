import {useCallback, useRef, useState, type ReactNode} from "react";
import {ExtensionPocPage, type ChatFeatures} from "./ExtensionPocPage";
import {ExtensionPocSidebar, type ChatDestination} from "./ExtensionPocSidebar";
import {pocResources, pocPluginIcons} from "./plugins/resources";
import {getPluginWorkspace, PluginSettings} from "../../../features/plugin-management";
import styles from "./ExtensionPocPage.module.css";
import "../../../theme/tokens.css";
import {ExtensionPocAnalytics, PendoWorkspaceSidecar} from "./analytics/sidecars";

type LayoutProps = ChatFeatures & { sidebarTools?: (collapsed: boolean, openSession: (id: string, reload?: boolean) => void) => ReactNode };

export function ExtensionPocLayout({sidebarTools, ...features}: LayoutProps = {}) {
    const [chat, setChat] = useState<ChatDestination & {key: number}>();
    const [settings, setSettings] = useState(false);
    const [visited, setVisited] = useState(false);
    const settingsDirty = useRef(false);
    const onDirtyChange = useCallback((dirty: boolean) => { settingsDirty.current = dirty; }, []);
    const canNavigate = useCallback(() => {
        if (!settingsDirty.current) { return true; }
        if (!window.confirm("尚有未保存的配置修改，确定放弃吗？")) { return false; }
        settingsDirty.current = false;
        return true;
    }, []);
    const openChat = useCallback((destination: ChatDestination, reload = false) => {
        if (!canNavigate()) { return; }
        setChat((current) => {
            if (!reload && current?.kind === destination.kind &&
                (current.kind === "empty" || destination.kind !== "empty" && current.id === destination.id)) {
                return current;
            }
            return {...destination, key: (current?.key ?? 0) + 1};
        });
        setSettings(false);
    }, [canNavigate]);
    const onCreated = useCallback((id: string) => {
        // Keep the initiating page alive until it hands its first submission to the new runtime.
        setChat((current) => current?.kind === "empty" ? {kind: "session", id, key: current.key} : current);
    }, []);
    const openSettings = () => {
        setVisited(true);
        setSettings(true);
    };
    return (
        <ExtensionPocAnalytics><main className={styles.page}>
            <PendoWorkspaceSidecar view={settings ? "plugin" : "chat"}/>
            <ExtensionPocSidebar selection={chat} settings={settings}
                                 sidebarTools={collapsed => sidebarTools?.(collapsed, (id, reload) => openChat({kind: "session", id}, reload))}
                                 onSelectSession={openChat} onOpenSettings={openSettings} canNavigate={canNavigate}/>
            <div className={styles.contentArea}>
                <div hidden={settings} className={styles.conversationArea}>
                    {chat && <ExtensionPocPage {...features} key={chat.key} sessionId={chat.kind === "session" ? chat.id : undefined}
                                               example={chat.kind === "example" ? chat.id : undefined} onCreated={onCreated}/>}
                </div>
                <section className={styles.settingsPage} aria-label="插件管理页面" hidden={!settings}>
                    {visited && <PluginSettings workspace={getPluginWorkspace(pocResources)} active={settings}
                                               systemIcons={pocPluginIcons} onDirtyChange={onDirtyChange}/>}
                </section>
            </div>
        </main></ExtensionPocAnalytics>
    );
}
