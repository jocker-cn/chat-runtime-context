import {useId, useState, type ReactNode} from "react";
import styles from "./ResponsiveSidePanel.module.css";

type ResponsiveSidePanelProps = {
    title: string;
    header: ReactNode;
    panel: ReactNode;
    children: ReactNode;
};

export function ResponsiveSidePanel({title, header, panel, children}: ResponsiveSidePanelProps) {
    const [open, setOpen] = useState(false);
    const id = useId();

    return (
        <div className={styles.layout}>
            <header className={styles.toolbar}>
                {header}
                <button
                    className={styles.trigger}
                    type="button"
                    aria-label={title}
                    aria-expanded={open}
                    aria-controls={id}
                    title={title}
                    onClick={() => setOpen((value) => !value)}
                >
                    <span className={styles.settingsIcon} aria-hidden="true"><i/><i/><i/></span>
                </button>
            </header>
            <div className={styles.body}>
                <section id={id} aria-labelledby={`${id}-title`} className={styles.panel} hidden={!open}>
                    <h3 id={`${id}-title`} className={styles.panelTitle}>{title}</h3>
                    {panel}
                </section>
                <div className={styles.content}>{children}</div>
            </div>
        </div>
    );
}
