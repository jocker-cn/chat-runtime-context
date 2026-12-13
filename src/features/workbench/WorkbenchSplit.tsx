import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Workbench } from "./Workbench";
import type { WorkbenchStore } from "./WorkbenchStore";
import styles from "./WorkbenchSplit.module.css";

export interface WorkbenchSplitHandle {
  /** Return to the caller without closing the active tab. */
  revealMain(): void;
}

/** The host decides what to open and when. The split owns sizing and narrow-screen behavior. */
export function WorkbenchSplit({ workbench, visible, onClose, children, id, ref }: {
  workbench: WorkbenchStore;
  visible: boolean;
  onClose(): void;
  children: ReactNode;
  id?: string;
  ref?: Ref<WorkbenchSplitHandle>;
}) {
  const [visited, setVisited] = useState(visible);
  const [expanded, setExpanded] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [inLayout, setInLayout] = useState(true);
  const [width, setWidth] = useState(46);
  const body = useRef<HTMLDivElement>(null);
  const overlay = visible && (expanded || narrow);

  function close() {
    setExpanded(false);
    onClose();
  }

  useImperativeHandle(ref, () => ({
    revealMain() {
      setExpanded(false);
      if (narrow) onClose();
    },
  }), [narrow, onClose]);

  useEffect(() => {
    if (visible) setVisited(true);
    else setExpanded(false);
  }, [visible]);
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
    <div className={styles.split} ref={body}>
      <div className={styles.main} inert={overlay}>{children}</div>
      <aside className={styles.dock} id={id} aria-label="工作台" hidden={!visible}
             data-overlay={overlay} style={{inlineSize: overlay ? undefined : `${width}cqw`}}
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
          {(visited || visible) && <Workbench workbench={workbench} visible={visible && inLayout} expanded={expanded}
                               onExpand={narrow ? undefined : () => setExpanded(!expanded)}
                               onClose={close}/>}
      </aside>
    </div>
  );
}
