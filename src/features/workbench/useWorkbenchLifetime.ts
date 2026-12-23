import { useEffect, useRef } from "react";
import type { WorkbenchStore } from "./WorkbenchStore";

export type WorkbenchSetup = (store: WorkbenchStore) => void | (() => void);

interface Owner {
  store: WorkbenchStore;
  generation: number;
  cleanup: ReturnType<WorkbenchSetup>;
}

/** Install once per committed store. Replaying an effect or replacing an inline setup must preserve its tabs. */
export function useWorkbenchLifetime(store: WorkbenchStore, setup?: WorkbenchSetup) {
  const current = useRef<Owner | null>(null);
  useEffect(() => {
    if (current.current?.store !== store) {
      current.current = { store, generation: 0, cleanup: setup?.(store) };
    }
    const owner = current.current;
    // A rerender and an immediate unmount can queue two cleanups in the same tick.
    const generation = ++owner.generation;
    return () => queueMicrotask(() => {
      if (generation !== owner.generation) { return; }
      try { owner.cleanup?.(); } finally { store.dispose(); }
    });
  }, [store, setup]);
}
