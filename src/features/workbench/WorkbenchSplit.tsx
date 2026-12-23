import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref, type RefObject, type PointerEvent, type KeyboardEvent } from "react";
import { Workbench, type WorkbenchProps } from "./Workbench";
import type { WorkbenchStore } from "./WorkbenchStore";
import styles from "./WorkbenchSplit.module.css";

export interface WorkbenchSplitHandle {
  /** Return to the caller without closing the active tab. */
  revealMain(): void;
}

export interface WorkbenchSplitProps extends Pick<WorkbenchProps, "className" | "slots"> {
  workbench: WorkbenchStore;
  visible: boolean;
  onClose(): void;
  children: ReactNode;
  id?: string;
  ref?: Ref<WorkbenchSplitHandle>;
}

function useSplitSize() {
  const [size, setSize] = useState({ narrow: false, inLayout: true });
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!body.current || typeof ResizeObserver === "undefined") { return; }
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) { return; }
      const width = entry.contentRect.width;
      setSize((last) => ({ inLayout: width > 0, narrow: width > 0 ? width < 900 : last.narrow }));
    });
    observer.observe(body.current);
    return () => observer.disconnect();
  }, []);
  return { body, ...size };
}

function useSplitPanel({ visible, ref, onClose }: WorkbenchSplitProps) {
  const { body, inLayout, narrow } = useSplitSize();
  const [visited, setVisited] = useState(visible);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (visible) { setVisited(true); } else { setExpanded(false); }
  }, [visible]);
  useImperativeHandle(ref, () => ({
    revealMain() {
      if (narrow) { close(); } else { setExpanded(false); }
    },
  }), [narrow, onClose]);
  function close() { setExpanded(false); onClose(); }
  return { body, inLayout, narrow, expanded, setExpanded, visited, close };
}

interface HandleProps {
  body: RefObject<HTMLDivElement | null>;
  width: number;
  setWidth(width: number): void;
}

function resizeHandlers({ body, width, setWidth }: HandleProps) {
  const resize = (percent: number) => setWidth(Math.round(Math.min(65, Math.max(32, percent))));
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) { return; }
    const rect = body.current!.getBoundingClientRect();
    resize((rect.right - event.clientX) * 100 / rect.width);
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") { return; }
    event.preventDefault();
    resize(width + (event.key === "ArrowLeft" ? 3 : -3));
  }
  return { onPointerMove, onKeyDown };
}

function ResizeHandle(props: HandleProps) {
  return <div role="separator" className={styles.handle} tabIndex={0}
    title="拖动调整工作台宽度，双击还原" aria-label="调整工作台宽度" aria-orientation="vertical"
    aria-valuemin={32} aria-valuemax={65} aria-valuenow={props.width}
    onPointerDown={(event) => {
      if (event.button === 0) { event.currentTarget.setPointerCapture(event.pointerId); }
    }}
    onDoubleClick={() => props.setWidth(46)} {...resizeHandlers(props)}/>;
}

type Panel = ReturnType<typeof useSplitPanel>;

function Dock({ id, visible, workbench, panel, slots }: Pick<WorkbenchSplitProps, "id" | "visible" | "workbench" | "slots"> & { panel: Panel }) {
  const [width, setWidth] = useState(46);
  const { expanded, narrow, body, close, visited, setExpanded, inLayout } = panel;
  const overlay = visible && (expanded || narrow);
  return <aside className={styles.dock} id={id} aria-label="工作台" hidden={!visible}
    data-overlay={overlay} style={{ inlineSize: overlay ? undefined : `${width}cqw` }}
    onKeyDown={(event) => {
      if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) { close(); }
    }}>
    {!overlay && <ResizeHandle body={body} width={width} setWidth={setWidth}/>}
    {(visited || visible) && <Workbench workbench={workbench} slots={slots} visible={visible && inLayout} expanded={expanded}
      onExpand={narrow ? undefined : () => setExpanded(!expanded)} onClose={close}/>}
  </aside>;
}

/** The host decides what to open and when. The split owns sizing and narrow-screen behavior. */
export function WorkbenchSplit(props: WorkbenchSplitProps) {
  const panel = useSplitPanel(props);
  const { id, visible, children, workbench } = props;
  return <div className={[styles.split, props.className].filter(Boolean).join(" ")} data-workbench="split" ref={panel.body}>
    <div className={styles.main} inert={visible && (panel.expanded || panel.narrow)}>{children}</div>
    <Dock id={id} slots={props.slots} visible={visible} workbench={workbench} panel={panel}/>
  </div>;
}
