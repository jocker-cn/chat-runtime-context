import { Component, createContext, memo, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { keyOf, type StatusContentProps } from "../contract";
import type { ActiveStatus } from "./ComposerSession";
import styles from "./ComposerSlots.module.css";

interface StatusContextValue {
  items: readonly ActiveStatus[];
  dismiss(item: ActiveStatus): void;
  registerBar(): () => void;
}

export const StatusContext = createContext<StatusContextValue | null>(null);

function DefaultStatus({ label, dismiss }: StatusContentProps) {
  return (
    <div className={styles.defaultStatus}>
      <span role="status" title={label}>{label}</span>
      <button type="button" aria-label={`Dismiss ${label}`} onClick={dismiss}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
          strokeWidth="1.5" strokeLinecap="round"><path d="m4 4 8 8m0-8-8 8"/></svg>
      </button>
    </div>
  );
}

// A broken custom status must leave the editor and its own dismiss action usable.
class StatusBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

const StatusItem = memo(function StatusItem({ item, dismiss }: {
  item: ActiveStatus; dismiss: StatusContextValue["dismiss"];
}) {
  const { entry, data } = item;
  const { layout = "inline", width, Content } = entry.binding.status!;
  const close = () => dismiss(item);
  const fallback = <DefaultStatus label={data.label} dismiss={close}/>;
  return (
    <div className={styles.statusItem} data-status-layout={layout} style={layout === "inline" ? { width } : undefined}>
      {Content ? (
        <StatusBoundary fallback={fallback}>
          <Content label={data.label} value={structuredClone(data.value)} dismiss={close}/>
        </StatusBoundary>
      ) : fallback}
    </div>
  );
});

// A toolbar may already render a bar inside a host component. Do not render a second copy.
export function usePluginStatuses(items: readonly ActiveStatus[], dismiss: StatusContextValue["dismiss"]) {
  const [bars, setBars] = useState(0);
  const registerBar = useCallback(() => {
    setBars(count => count + 1);
    return () => setBars(count => count - 1);
  }, []);
  const context = useMemo(() => ({ items, dismiss, registerBar }), [items, dismiss, registerBar]);
  return { context, fallback: bars === 0 && items.length ? <StatusItems/> : null };
}

/** An explicit placement takes precedence over the default above the editor. */
export function PluginStatusBar() {
  const register = useContext(StatusContext)?.registerBar;
  useLayoutEffect(() => register?.(), [register]);
  return <StatusItems/>;
}

const StatusItems = memo(function StatusItems() {
  const context = useContext(StatusContext);
  if (!context?.items.length) { return null; }
  return (
    <div className={styles.statusBar} role="group" aria-label="Plugin statuses">
      {context.items.map((item) => (
        <StatusItem key={keyOf(item.entry)} item={item} dismiss={context.dismiss}/>
      ))}
    </div>
  );
});
