import {useCallback, useRef, useState} from "react";
import {ExtensionPocPage} from "./ExtensionPocPage";
import {ExtensionPocSidebar} from "./ExtensionPocSidebar";
import {PluginSettings} from "../../../features/plugin-command";
import styles from "./ExtensionPocPage.module.css";
import "../../../theme/tokens.css";
import {ExtensionPocAnalytics, PendoWorkspaceSidecar} from "./analytics/sidecars";

export function ExtensionPocLayout() {
    const [sessionId, setSessionId] = useState<string>();
    const [settings, setSettings] = useState(false);
    const [visited, setVisited] = useState(false);
    const settingsDirty = useRef(false);
    const onDirtyChange = useCallback((dirty: boolean) => { settingsDirty.current = dirty; }, []);
    const canNavigate = useCallback(() => {
        if (!settingsDirty.current) return true;
        if (!window.confirm("尚有未保存的配置修改，确定放弃吗？")) return false;
        settingsDirty.current = false;
        return true;
    }, []);
    const openChat = useCallback((id: string) => {
        if (!canNavigate()) return;
        setSessionId(id);
        setSettings(false);
    }, [canNavigate]);
    const openSettings = () => {
        setVisited(true);
        setSettings(true);
    };
    return (
        <ExtensionPocAnalytics><main className={styles.page}>
            <PendoWorkspaceSidecar view={settings ? "plugin" : "chat"}/>
            <ExtensionPocSidebar activeSessionId={sessionId} settings={settings}
                                 onSelectSession={openChat} onOpenSettings={openSettings} canNavigate={canNavigate}/>
            <div className={styles.contentArea}>
                <div hidden={settings} className={styles.conversationArea}>
                    {sessionId && <ExtensionPocPage key={sessionId} sessionId={sessionId}/>}
                </div>
                <section className={styles.settingsPage} aria-label="插件管理页面" hidden={!settings}>
                    {visited && <PluginSettings active={settings} onDirtyChange={onDirtyChange}/>}
                </section>
            </div>
        </main></ExtensionPocAnalytics>
    );
}
