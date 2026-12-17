import {useEffect, useId, useRef, useState} from "react";
import styles from "./ModelControls.module.css";

const model = "DeepSeek";
const tools = [
    {name: "Web search", path: "M4 10h12M10 3c4 3 4 11 0 14C6 14 6 6 10 3ZM17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Z"},
    {name: "Data analysis", path: "M3 3v14h14M7 13V9m4 4V5m4 8v-3"},
    {name: "File search", path: "M9 17H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l4 4v1m-4-5v5h4m2 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm-1 2 3 3"},
];

function ModeIcon({deep}: {deep: boolean}) {
    return <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d={deep ? "M10 10C8 7 7 6 5 6a4 4 0 1 0 0 8c4 0 6-8 10-8a4 4 0 1 1 0 8c-2 0-3-1-5-4Z"
            : "M11 2 4 11h5l-1 7 8-10h-6Z"}/>
    </svg>;
}

/** Local preview only. Deliberately has no catalog, persistence or request binding. */
export function ModelControls() {
    const [open, setOpen] = useState(false);
    const [deep, setDeep] = useState(false);
    const [enabled, setEnabled] = useState([true, true, false]);
    const root = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const panelId = useId();
    const mode = deep ? "DeepThink" : "Fast";

    const toggleTool = (index: number) => setEnabled((list) =>
        list.map((value, i) => i === index ? !value : value)
    );
    useEffect(() => {
        if (!open) { return; }
        return listenForDismissal((event) => {
            if (!root.current?.contains(event.target as Node)) { setOpen(false); }
        }, () => {
            setOpen(false);
            trigger.current?.focus();
        });
    }, [open]);

    return (
        <div ref={root} className={styles.controls}>
            <button type="button" ref={trigger} className={styles.trigger} aria-expanded={open}
                    aria-controls={open ? panelId : undefined} aria-label={`Model and tools, ${model} ${mode}`}
                    onClick={() => setOpen(!open)}>
                <span>{model}</span><strong>{mode}</strong><ModeIcon deep={deep}/>
            </button>
            {open && <section className={styles.panel} id={panelId} aria-label="Model and tools">
                <header><strong>{model}</strong><small>Preview only</small></header>
                <div role="group" aria-label="Tools" className={styles.tools}>
                    {tools.map(({name, path}, index) => (
                        <button key={name} type="button" role="switch" aria-checked={enabled[index]}
                                onClick={() => toggleTool(index)}>
                            <svg viewBox="0 0 20 20" aria-hidden="true"><path d={path}/></svg>
                            {name}<span aria-hidden="true"/>
                        </button>
                    ))}
                </div>
                <div className={styles.modes}>
                    <button type="button" aria-pressed={!deep} onClick={() => setDeep(false)}><ModeIcon deep={false}/>Fast</button>
                    <button type="button" aria-pressed={deep} onClick={() => setDeep(true)}>DeepThink<ModeIcon deep/></button>
                </div>
                <div className={styles.track}>
                    <input type="range" min="0" max="1" step="1" aria-label="Thinking mode" aria-valuetext={mode}
                           value={Number(deep)} onChange={(event) => setDeep(event.target.valueAsNumber === 1)}/>
                    <span data-deep={deep}><ModeIcon deep={deep}/></span>
                </div>
            </section>}
        </div>
    );
}

function listenForDismissal(outside: (event: Event) => void, close: () => void) {
    const escape = (event: KeyboardEvent) => {
        if (event.key === "Escape" && !event.isComposing) { close(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
        document.removeEventListener("pointerdown", outside);
        document.removeEventListener("focusin", outside);
        document.removeEventListener("keydown", escape);
    };
}
