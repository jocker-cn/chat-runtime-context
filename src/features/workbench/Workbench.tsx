import {
  Component, memo, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type DragEvent, type KeyboardEvent, type ReactNode, type RefObject,
} from "react";
import type { WorkbenchAction } from "./contract";
import type { WorkbenchStore, WorkbenchTab } from "./WorkbenchStore";
import { Icon } from "./Icon";
import { NewTab } from "./NewTab";
import styles from "./Workbench.module.css";

export interface WorkbenchSlots {
  toolbarEnd?: ReactNode;
  tabTitle?(tab: WorkbenchTab): ReactNode;
  newTab?: ReactNode;
}

export interface WorkbenchProps {
  className?: string;
  slots?: WorkbenchSlots;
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
  return <div className={[styles.shell, props.className].filter(Boolean).join(" ")} data-workbench="shell" hidden={props.visible === false}>
    <Boundary key={reset} fallback={<div className={styles.empty} role="alert">
      <strong>Workbench is temporarily unavailable.</strong>
      <button type="button" onClick={() => setReset(reset + 1)}>重新载入工作台</button>
      {props.onClose && <button type="button" onClick={props.onClose}>关闭工作台</button>}
    </div>}>
      <Workspace {...props} />
    </Boundary>
  </div>;
}

type Snapshot = ReturnType<WorkbenchStore["getSnapshot"]>;
interface Tabs {
  workbench: WorkbenchStore;
  state: Snapshot;
  slots?: WorkbenchSlots;
  prefix: string;
  visible: boolean;
}

function Workspace(props: WorkbenchProps) {
  const { workbench, visible = true } = props;
  const state = useSyncExternalStore(workbench.subscribe, workbench.getSnapshot, workbench.getSnapshot);
  useLayoutEffect(() => {
    workbench.setVisible(visible);
    return () => workbench.setVisible(false);
  }, [visible, workbench]);
  const tabs = { state, prefix: useId(), workbench, visible, slots: props.slots };
  return <>
    <TabBar {...tabs} controls={props}/>
    {state.tabs.map((tab) => <TabPanel key={tab.id} {...tabs} tab={tab}/>)}
  </>;
}

function useActiveTab({ visible, workbench, state: { activeId, tabs } }: Tabs) {
  const strip = useRef<HTMLDivElement>(null);
  const active = tabs.find((tab) => tab.id === activeId);
  useEffect(() => {
    if (!visible) { workbench.cancelAction(activeId); return; }
    const container = strip.current;
    if (!container) { return; }
    const reveal = () => container.querySelector('[aria-selected="true"]')?.parentElement?.scrollIntoView?.({
      block: "nearest", inline: "nearest",
    });
    return observeStrip(container, reveal);
  }, [activeId, active?.title, visible, workbench]);
  return { strip, active };
}

function observeStrip(container: HTMLElement, reveal: () => void) {
  reveal();
  if (typeof ResizeObserver === "undefined") { return; }
  const observer = new ResizeObserver(reveal);
  observer.observe(container);
  return () => observer.disconnect();
}

function TabBar({ controls, ...tabs }: Tabs & { controls: WorkbenchProps }) {
  const { workbench, state: { canGoBack } } = tabs;
  const { active, strip } = useActiveTab(tabs);
  return <div className={styles.top} data-workbench="toolbar">
    {canGoBack && <button type="button" className={styles.icon} title="返回" aria-label="返回" onClick={() => workbench.back()}>
      <Icon name="back" />
    </button>}
    <TabStrip {...tabs} strip={strip}/>
    {active?.status !== "new" && <button type="button" className={styles.icon} aria-label="新建标签页"
      title="新建标签页" onClick={() => workbench.newTab()}><Icon name="plus" /></button>}
    {controls.slots?.toolbarEnd}
    <PanelControls {...controls}/>
  </div>;
}

function PanelControls({ onExpand, onClose, expanded }: WorkbenchProps) {
  return <>
    <div className={styles.spacer}/>
    {onExpand && <button type="button" className={styles.icon} aria-label={expanded ? "还原工作台" : "展开工作台"}
      title={expanded ? "还原工作台" : "展开工作台"} onClick={onExpand}>
      <Icon name={expanded ? "shrink" : "expand"} />
    </button>}
    {onClose && <button type="button" className={styles.icon} aria-label="收起工作台" title="收起工作台" onClick={onClose}>
      <Icon name="panel" size={19} />
    </button>}
  </>;
}

interface Strip extends Tabs {
  strip: RefObject<HTMLDivElement | null>;
}

function focusActive(strip: Strip["strip"]) {
  requestAnimationFrame(() => strip.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus());
}

function tabKey(event: KeyboardEvent, index: number, { workbench, state: { tabs }, strip }: Strip) {
  const { key } = event;
  const id = tabs[index]!.id;
  if (key === "Delete") { workbench.close(id); }
  else if (key === "Home" || key === "End") { workbench.activate(tabs[key === "Home" ? 0 : tabs.length - 1]!.id); }
  else if (key === "ArrowLeft" || key === "ArrowRight") {
    const step = key === "ArrowLeft" ? -1 : 1;
    if (event.shiftKey) { workbench.move(id, index + step); }
    else { workbench.activate(tabs[(index + step + tabs.length) % tabs.length]!.id); }
  } else { return; }
  event.preventDefault();
  focusActive(strip);
}

function dropTab(event: DragEvent, drag: RefObject<string>, workbench: WorkbenchStore, index: number) {
  if (!drag.current) { return; }
  event.preventDefault();
  workbench.move(drag.current, index);
  drag.current = "";
}

function TabStrip(props: Strip) {
  const { state: { activeId, tabs }, strip, workbench } = props;
  const drag = useRef("");
  return <div className={styles.strip} ref={strip} role="tablist" aria-label="工作台标签">
    {tabs.map((tab, index) => <div className={styles.tab} key={tab.id} role="presentation"
      draggable data-workbench="tab" data-active={tab.id === activeId}
      onDragStart={(event) => { drag.current = tab.id; event.dataTransfer.effectAllowed = "move"; }}
      onDragEnd={() => { drag.current = ""; }}
      onDragOver={(event) => { if (drag.current) { event.preventDefault(); } }}
      onDrop={(event) => dropTab(event, drag, workbench, index)}>
      <TabButtons group={props} tab={tab} index={index}/>
    </div>)}
  </div>;
}

function TabButtons({ group, tab, index }: { group: Strip; tab: WorkbenchTab; index: number }) {
  const { state: { activeId }, prefix, strip, workbench } = group;
  return <>
    <button type="button" role="tab" title={tab.title} aria-label={tab.title} aria-selected={tab.id === activeId}
      id={prefix + tab.id} aria-controls={prefix + "body-" + tab.id} tabIndex={tab.id === activeId ? 0 : -1}
      onClick={() => workbench.activate(tab.id)} onKeyDown={(event) => tabKey(event, index, group)}>
      <Icon name={tab.status === "new" ? "plus" : tab.view?.icon ?? "document"} size={15} />
      <span>{group.slots?.tabTitle?.(tab) ?? tab.title}</span>
    </button>
    <button type="button" className={styles.dismiss} title="关闭标签" aria-label={`关闭标签：${tab.title}`}
      tabIndex={tab.id === activeId ? 0 : -1} onClick={() => { workbench.close(tab.id); focusActive(strip); }}>
      <Icon name="close" size={14} />
    </button>
  </>;
}

interface TabProps {
  tab: WorkbenchTab;
  workbench: WorkbenchStore;
}

const loading = <div className={styles.empty} role="status">正在加载…</div>;

function TabPanel({ workbench, state, prefix, visible, tab, slots }: Tabs & TabProps) {
  const active = visible && state.activeId === tab.id;
  return <section className={styles.body} role="tabpanel" id={prefix + "body-" + tab.id}
    aria-labelledby={prefix + tab.id} hidden={tab.id !== state.activeId} aria-busy={tab.status === "loading"}>
    {tab.status === "error" ? <ResourceFailure tab={tab} workbench={workbench}/>
      : <Boundary key={tab.generation} fallback={null} onFailure={(error) => workbench.fail(tab, error)}>
        <Suspense fallback={loading}>
          {tab.status === "new" && (slots?.newTab ?? <NewTab workbench={workbench} providers={state.providers} active={active}/>)}
          {tab.status === "loading" && loading}
          {tab.status === "ready" && <Resource workbench={workbench} tab={tab} registered={state.actions} active={active}/>}
        </Suspense>
      </Boundary>}
  </section>;
}

function ResourceFailure({ tab, workbench }: TabProps) {
  return <div role="alert" className={styles.empty}>
    <strong>Cannot display this resource.</strong><span>{tab.error}</span>
    <div>
      <button type="button" onClick={() => workbench.retry(tab.id)}>重试</button>
      <button type="button" onClick={() => workbench.close(tab.id)}>关闭标签</button>
    </div>
  </div>;
}

interface ResourceProps extends TabProps {
  registered: readonly WorkbenchAction[];
  active: boolean;
}

function Actions({ workbench, tab, registered }: ResourceProps) {
  const actions = registered.filter((action) => action.when(tab));
  if (!actions.length) { return null; }
  return <div className={styles.actions} data-workbench="actions" role="group" aria-label="资源操作">
    {actions.map((action) => <button type="button" key={action.id} data-primary={action.primary}
      disabled={!!tab.busy || action.enabled?.(tab) === false} aria-busy={tab.busy === action.id}
      onClick={() => void workbench.run(tab.id, action)}>
      {action.label}
    </button>)}
  </div>;
}

// Dock resizing and unrelated tabs must not rebuild a reader or an interactive chart.
const Resource = memo(function Resource(props: ResourceProps) {
  const { workbench, tab, active } = props;
  const View = workbench.getView(tab.view!.view);
  if (!View) { throw new Error("The view has been unloaded."); }
  return <>
    <Actions {...props}/>
    {tab.notice && <p className={styles.notice} role="alert">{tab.notice}</p>}
    <div className={styles.view} data-workbench="view" data-resource-type={tab.target.type}>
      <View target={tab.target} output={tab.output} selection={tab.selection} active={active} signal={tab.signal}
        setSelection={(value) => { if (active) { workbench.setSelection(tab, value); } }}
        requestOpen={(target) => { if (active) { workbench.follow(tab, target); } }}
        fail={(error) => workbench.fail(tab, error)}/>
    </div>
  </>;
});
