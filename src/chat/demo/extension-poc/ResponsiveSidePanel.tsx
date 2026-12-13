import { useEffect, useId, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { Workbench, type WorkbenchStore } from "../../../features/workbench";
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
    const [visited, setVisited] = useState(false);
    const [shown, setShown] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [narrow, setNarrow] = useState(false);
    const [inLayout, setInLayout] = useState(true);
    const [width, setWidth] = useState(46);
    const id = useId();
    const body = useRef<HTMLDivElement>(null);
    const toggle = useRef<HTMLButtonElement>(null);
    const visible = shown && !settings;
    const overlay = visible && (expanded || narrow);

    function show() {
        setVisited(true);
        setSettings(false);
        setShown(true);
    }

    function close() {
        setShown(false);
        setExpanded(false);
        toggle.current?.focus();
    }

    useImperativeHandle(dock, () => ({
        show,
        revealChat() {
            setExpanded(false);
            if (narrow) setShown(false);
        },
    }), [narrow]);

    useEffect(() => {
        if (!body.current || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(([entry]) => {
            if (!entry) return;
            setInLayout(entry.contentRect.width > 0);
            if (entry.contentRect.width > 0) setNarrow(entry.contentRect.width < 900);
        });
        observer.observe(body.current);
        return () => observer.disconnect();
    }, []);

    function resize(percent: number) {
        setWidth(Math.round(Math.min(65, Math.max(32, percent))));
    }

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
            <div className={styles.body} ref={body}>
                <section id={id} aria-labelledby={`${id}-title`} className={styles.panel} hidden={!settings}>
                    <h3 id={`${id}-title`} className={styles.panelTitle}>{title}</h3>
                    {panel}
                </section>
                <div className={styles.content} inert={overlay}>{children}</div>
                <aside className={styles.dock} id={id + "-workbench"} aria-label="工作台" hidden={!visible}
                       data-overlay={overlay} style={{"--dock-size": `${width}cqw`} as CSSProperties}
                       onKeyDown={(event) => {
                           if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) close();
                       }}>
                    {!overlay && <div role="separator" className={styles.handle} tabIndex={0}
                        title="拖动调整工作台宽度，双击还原" aria-label="调整工作台宽度" aria-orientation="vertical"
                        aria-valuemin={32} aria-valuemax={65} aria-valuenow={width}
                        onPointerDown={(event) => {
                            if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId);
                        }}
                        onPointerMove={(event) => {
                            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                            const rect = body.current!.getBoundingClientRect();
                            resize((rect.right - event.clientX) * 100 / rect.width);
                        }}
                        onDoubleClick={() => setWidth(46)}
                        onKeyDown={(event) => {
                            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                            event.preventDefault();
                            resize(width + (event.key === "ArrowLeft" ? 3 : -3));
                        }}/>}
                    {visited && <Workbench workbench={workbench} visible={visible && inLayout} expanded={expanded}
                                         onExpand={narrow ? undefined : () => setExpanded(!expanded)}
                                         onClose={close}/>}
                </aside>
            </div>
        </div>
    );
}
