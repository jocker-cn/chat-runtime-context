import { useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { WorkbenchSplit, type WorkbenchSplitHandle, type WorkbenchStore } from "../../../features/workbench";
import type { WorkbenchDock } from "./workbench/chatWorkbench";
import styles from "./ResponsiveSidePanel.module.css";

type ResponsiveSidePanelProps = {
    title: string;
    header: ReactNode;
    panel: ReactNode;
    children: ReactNode;
    workbench: WorkbenchStore;
    dock: Ref<WorkbenchDock>;
};

export function ResponsiveSidePanel({title, header, panel, children, workbench, dock}: ResponsiveSidePanelProps) {
    const [settings, setSettings] = useState(false);
    const [shown, setShown] = useState(false);
    const id = useId();
    const split = useRef<WorkbenchSplitHandle>(null);
    const toggle = useRef<HTMLButtonElement>(null);
    const visible = shown && !settings;

    function show() {
        setSettings(false);
        setShown(true);
    }

    function close() {
        setShown(false);
        toggle.current?.focus();
    }

    useImperativeHandle(dock, () => ({
        show,
        revealChat: () => split.current?.revealMain(),
    }), []);

    return (
        <div className={styles.layout}>
            <header className={styles.toolbar}>
                {header}
                <div className={styles.controls}>
                    <button
                        className={styles.trigger}
                        type="button"
                        aria-label={title}
                        aria-expanded={settings}
                        aria-controls={id}
                        title={title}
                        onClick={() => setSettings((value) => !value)}
                    >
                        <span className={styles.settingsIcon} aria-hidden="true"><i/><i/><i/></span>
                    </button>
                    <button ref={toggle} type="button" className={styles.trigger} title={visible ? "收起工作台" : "打开工作台"}
                            aria-label="工作台" aria-expanded={visible} aria-controls={id + "-workbench"}
                            onClick={visible ? close : show}>
                        <svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none" aria-hidden>
                            <rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/>
                        </svg>
                    </button>
                </div>
            </header>
            <WorkbenchSplit ref={split} workbench={workbench} visible={visible} onClose={close} id={id + "-workbench"}>
                <div className={styles.body}>
                    <section id={id} aria-labelledby={`${id}-title`} className={styles.panel} hidden={!settings}>
                        <h3 id={`${id}-title`} className={styles.panelTitle}>{title}</h3>
                        {panel}
                    </section>
                    <div className={styles.content}>{children}</div>
                </div>
            </WorkbenchSplit>
        </div>
    );
}
