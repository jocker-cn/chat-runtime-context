import { useEffect, useRef } from "react";
import type { WorkbenchStore } from "./WorkbenchStore";

/** Release the owned instance on scope change or unmount, including under StrictMode effect replay. */
export function useWorkbenchLifetime(store: WorkbenchStore) {
  const current = useRef<WorkbenchStore | null>(null);
  useEffect(() => {
    current.current = store;
    return () => {
      current.current = null;
      queueMicrotask(() => {
        if (current.current !== store) { store.dispose(); }
      });
    };
  }, [store]);
}
