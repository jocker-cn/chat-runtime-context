import {useEffect, useMemo, useRef, useState, type ChangeEvent} from "react";
import {createId, type PluginBindings, type PluginManifest} from "../../../features/plugin-command";
import styles from "./ComposerExtras.module.css";

const manifest: PluginManifest = {
    id: "chat.files", revision: 1, name: "Local", icon: "📎", resources: {},
    commands: [{
        id: "file", name: "File", aliases: ["文件", "图片", "attach", "upload"],
        description: "Choose files to preview on this device", select: "action",
    }],
};

type PreviewItem = {id: string; file: File};

function PaperclipIcon() {
    return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round">
        <path d="M5.5 10v5.5a6.5 6.5 0 0 0 13 0V6a4.25 4.25 0 0 0-8.5 0v9.5a2 2 0 0 0 4 0V8"/>
    </svg>;
}

function filePlugin(open: () => void) {
    const bindings: PluginBindings = {
        file: {
            MenuIcon: PaperclipIcon,
            // The preview owns the UI. Dismissing the chooser should leave no action notice.
            status: {},
            run() {
                open();
                return null;
            },
        },
    };
    return {manifest, bindings};
}

function takeSelection(input: HTMLInputElement) {
    const files = Array.from(input.files ?? [], file => ({id: createId(), file}));
    input.value = ""; // Selecting the same file again should fire change.
    return files;
}

export function useFilePreview() {
    const input = useRef<HTMLInputElement>(null);
    const [items, setItems] = useState<PreviewItem[]>([]);
    const plugin = useMemo(() => filePlugin(() => input.current?.click()), []);
    function choose({currentTarget}: ChangeEvent<HTMLInputElement>) {
        const added = takeSelection(currentTarget);
        if (added.length) { setItems(current => [...current, ...added]); }
    }
    function discard(selection: PreviewItem[]) {
        const removed = new Set(selection);
        if (removed.size) { setItems(current => current.filter(item => !removed.has(item))); }
    }
    const remove = (item: PreviewItem) => discard([item]);
    return {plugin, inputProps: {ref: input, onChange: choose}, items, remove, clear: () => discard(items)};
}

function Thumbnail({file}: {file: File}) {
    const image = useRef<HTMLImageElement>(null);
    const [failed, setFailed] = useState(false);
    const preview = !failed && typeof URL.createObjectURL === "function" &&
        /^image\/(png|jpeg|webp|gif|avif|bmp)$/i.test(file.type);
    useEffect(() => {
        if (!preview || !image.current) { return; }
        const url = URL.createObjectURL(file);
        image.current.src = url;
        return () => URL.revokeObjectURL(url);
    }, [file, preview]);

    if (preview) {
        return <img ref={image} alt={file.name} decoding="async" loading="lazy" onError={() => setFailed(true)}/>;
    }
    return <div className={styles.document}>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8ZM14 2v6h6M8 13h8M8 17h5"/>
        </svg>
        <span dir="auto">{file.name}</span>
        <small>{file.size < 1024 ? `${file.size} B` : `${Math.ceil(file.size / 1024)} KB`}</small>
    </div>;
}

export function FilePreview({items, onRemove}: {items: PreviewItem[]; onRemove(item: PreviewItem): void}) {
    if (!items.length) { return null; }
    return <div className={styles.preview} role="group" aria-label="File previews">
        <ul className={styles.files}>
            {items.map(item => (
                <li key={item.id} title={item.file.name}>
                    <Thumbnail file={item.file}/>
                    <button type="button" aria-label={`Remove ${item.file.name}`} title="Remove file" onClick={() => onRemove(item)}>
                        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor"
                             strokeLinecap="round" strokeWidth="1.7" aria-hidden="true">
                            <path d="m4 4 8 8m0-8-8 8"/>
                        </svg>
                    </button>
                </li>
            ))}
        </ul>
        <small>Local preview only · Files won’t be sent</small>
    </div>;
}

export function VoiceButton() {
    return <button type="button" className={styles.voice} aria-label="Voice input" title="Voice input unavailable" disabled>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="8.5" y="2" width="7" height="13" rx="3.5"/>
            <path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>
        </svg>
    </button>;
}
