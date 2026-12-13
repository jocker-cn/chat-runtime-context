import {
  Component, memo, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type KeyboardEvent, type ReactNode,
} from "react";
import type { WorkbenchAction } from "./contract";
import type { WorkbenchStore, WorkbenchTab } from "./WorkbenchStore";
import { Icon } from "./Icon";
import { NewTab } from "./NewTab";
import styles from "./Workbench.module.css";
import "../../theme/tokens.css";

export interface WorkbenchProps {
  workbench: WorkbenchStore;
  visible?: boolean;
  expanded?: boolean;
  onExpand?(): void;
  onClose?(): void;
}

class Boundary extends Component<{
  children: ReactNode;
  onFailure?(error: Error): void;
  fallback: ReactNode;
}, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { this.props.onFailure?.(error); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function Workbench(props: WorkbenchProps) {
  const [reset, setReset] = useState(0);
  return <div className={styles.shell} hidden={props.visible === false}>
    <Boundary key={reset} fallback={<div className={styles.empty} role="alert">
      <strong>工作台暂时不可用</strong>
      <button type="button" onClick={() => setReset(reset + 1)}>重新载入工作台</button>
      {props.onClose && <button type="button" onClick={props.onClose}>关闭工作台</button>}
    </div>}>
      <Workspace {...props} />
    </Boundary>
  </div>;
}

function Workspace({ workbench, visible = true, expanded, onExpand, onClose }: WorkbenchProps) {
  const { tabs, activeId, canGoBack, providers, actions } = useSyncExternalStore(
    workbench.subscribe, workbench.getSnapshot, workbench.getSnapshot,
  );
  useLayoutEffect(() => {
    workbench.setVisible(visible);
    return () => workbench.setVisible(false);
  }, [visible, workbench]);
  const prefix = useId();
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef("");
  const active = tabs.find((tab) => tab.id === activeId);
  useEffect(() => {
    if (!visible) { workbench.cancelAction(activeId); return; }
    const tabs = strip.current;
    if (!tabs) return;
    const reveal = () => tabs.querySelector('[aria-selected="true"]')?.parentElement?.scrollIntoView?.({
      block: "nearest", inline: "nearest",
    });
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(tabs);
    return () => observer.disconnect();
  }, [activeId, active?.title, visible, workbench]);

  function focusActive() {
    requestAnimationFrame(() => strip.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus());
  }

  function tabKey(event: KeyboardEvent, index: number) {
    const { key } = event;
    const id = tabs[index]!.id;
    if (key === "Delete") workbench.close(id);
    else if (key === "Home" || key === "End") workbench.activate(tabs[key === "Home" ? 0 : tabs.length - 1]!.id);
    else if (key === "ArrowLeft" || key === "ArrowRight") {
      const step = key === "ArrowLeft" ? -1 : 1;
      if (event.shiftKey) workbench.move(id, index + step);
      else workbench.activate(tabs[(index + step + tabs.length) % tabs.length]!.id);
    } else return;
    event.preventDefault();
    focusActive();
  }

  return <>
    <div className={styles.top}>
      {canGoBack && <button type="button" className={styles.icon} title="返回" aria-label="返回" onClick={() => workbench.back()}>
        <Icon name="back" />
      </button>}
      <div className={styles.strip} ref={strip} role="tablist" aria-label="工作台标签">
        {tabs.map((tab, index) => <div className={styles.tab} key={tab.id} role="presentation"
          draggable data-active={tab.id === activeId}
          onDragStart={(event) => { drag.current = tab.id; event.dataTransfer.effectAllowed = "move"; }}
          onDragEnd={() => { drag.current = ""; }}
          onDragOver={(event) => { if (drag.current) event.preventDefault(); }}
          onDrop={(event) => {
            if (drag.current) { event.preventDefault(); workbench.move(drag.current, index); drag.current = ""; }
          }}>
          <button type="button" role="tab" title={tab.title} aria-selected={tab.id === activeId}
            id={prefix + tab.id} aria-controls={prefix + "body-" + tab.id} tabIndex={tab.id === activeId ? 0 : -1}
            onClick={() => workbench.activate(tab.id)} onKeyDown={(event) => tabKey(event, index)}>
            <Icon name={tab.status === "new" ? "plus" : tab.view?.icon ?? "document"} size={15} />
            <span>{tab.title}</span>
          </button>
          <button type="button" className={styles.dismiss} title="关闭标签" aria-label={`关闭标签：${tab.title}`}
            tabIndex={tab.id === activeId ? 0 : -1} onClick={() => { workbench.close(tab.id); focusActive(); }}>
            <Icon name="close" size={14} />
          </button>
        </div>)}
      </div>
      {active?.status !== "new" && <button type="button" className={styles.icon} aria-label="新建标签页"
        title="新建标签页" onClick={() => workbench.newTab()}><Icon name="plus" /></button>}
      <div className={styles.spacer}/>
      {onExpand && <button type="button" className={styles.icon} aria-label={expanded ? "还原工作台" : "展开工作台"}
        title={expanded ? "还原工作台" : "展开工作台"} onClick={onExpand}>
        <Icon name={expanded ? "shrink" : "expand"} />
      </button>}
      {onClose && <button type="button" className={styles.icon} aria-label="收起工作台" title="收起工作台" onClick={onClose}>
        <Icon name="panel" size={19} />
      </button>}
    </div>
    {tabs.map((tab) => <section key={tab.id} className={styles.body} role="tabpanel" id={prefix + "body-" + tab.id}
      aria-labelledby={prefix + tab.id} hidden={tab.id !== activeId} aria-busy={tab.status === "loading"}>
      {tab.status === "error" ?
        <div role="alert" className={styles.empty}>
          <strong>无法显示该资源</strong><span>{tab.error}</span>
          <div>
            <button type="button" onClick={() => workbench.retry(tab.id)}>重试</button>
            <button type="button" onClick={() => workbench.close(tab.id)}>关闭标签</button>
          </div>
        </div>
        : <Boundary key={tab.generation} fallback={null} onFailure={(error) => workbench.fail(tab, error)}>
          <Suspense fallback={<div className={styles.empty} role="status">正在加载…</div>}>
            {tab.status === "new" && <NewTab workbench={workbench} providers={providers} active={visible && activeId === tab.id}/>}
            {tab.status === "loading" && <div className={styles.empty} role="status">正在加载…</div>}
            {tab.status === "ready" && <Resource workbench={workbench} tab={tab} registered={actions} active={visible && activeId === tab.id}/>}
          </Suspense>
        </Boundary>}
    </section>)}
  </>;
}

// Dock resizing and unrelated tabs must not rebuild a reader or an interactive chart.
const Resource = memo(function Resource({ workbench, tab, active, registered }: {
  registered: readonly WorkbenchAction[];
  workbench: WorkbenchStore;
  tab: WorkbenchTab;
  active: boolean;
}) {
  const View = workbench.getView(tab.view!.view);
  if (!View) throw new Error("视图已卸载。");
  const actions = registered.filter((action) => action.when(tab));
  return <>
    {!!actions.length && <div className={styles.actions} role="group" aria-label="资源操作">
      {actions.map((action) => <button type="button" key={action.id} data-primary={action.primary}
        disabled={!!tab.busy || action.enabled?.(tab) === false} aria-busy={tab.busy === action.id}
        onClick={() => void workbench.run(tab.id, action)}>
        {action.label}
      </button>)}
    </div>}
    {tab.notice && <p className={styles.notice} role="alert">{tab.notice}</p>}
    <div className={styles.view}>
      <View target={tab.target} output={tab.output} selection={tab.selection} active={active} signal={tab.signal}
        setSelection={(value) => { if (active) workbench.setSelection(tab, value); }}
        requestOpen={(target) => { if (active) workbench.follow(tab, target); }}
        fail={(error) => workbench.fail(tab, error)}/>
    </div>
  </>;
});
