import { targetKey as key } from "./ResourceVersions";
import { ResourceScheduler } from "./ResourceScheduler";
import type {
  ActionContext, OpenOptions, ResourceProvider, ResourceView, WorkbenchAction, WorkbenchResource,
  WorkbenchSelection, WorkbenchTarget, WorkbenchView, ResourceExecution, WorkerExecution,
} from "./contract";

export interface WorkbenchTab extends ActionContext {
  id: string;
  title: string;
  status: "new" | "loading" | "ready" | "error";
  sources: readonly WorkbenchTarget[];
  generation: number;
  signal: AbortSignal;
  view?: ResourceView;
  error?: string;
  notice?: string;
  busy?: string;
}

interface Snapshot {
  tabs: readonly WorkbenchTab[];
  activeId: string;
  providers: readonly ResourceProvider[];
  actions: readonly WorkbenchAction[];
  canGoBack: boolean;
}

interface Lifetime {
  controller: AbortController;
  action?: AbortController;
  timer?: ReturnType<typeof setTimeout>;
}

const blank: WorkbenchTarget = { type: "", id: "" };
const failure = (error: unknown) => error instanceof Error && error.message
  ? error.message.slice(0, 200) : "Resource temporarily unavailable. Try again.";

function once(remove: () => void) {
  let installed = true;
  return () => {
    if (!installed) { return; }
    installed = false;
    remove();
  };
}

function withSource(tab: WorkbenchTab, source?: WorkbenchTarget) {
  if (!source || key(source) === key(tab.target)) { return tab; }
  const others = tab.sources.filter((item) => key(item) !== key(source));
  return { ...tab, source, sources: [...others, source] };
}

function validateExecution(execution?: ResourceExecution) {
  if (!execution || execution.mode === "native" || execution.mode === "sandbox") { return; }
  const { mode, timeoutMs = 10000 } = execution;
  if ((mode !== "worker" && mode !== "worker-canvas") || typeof execution.createWorker !== "function" ||
      typeof execution.input !== "function" || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 30000) {
    throw new Error("Invalid Workbench resource execution settings.");
  }
}

/** One instance per access scope. No global registry, data cache or chat dependency. */
export class WorkbenchStore {
  private sequence = 0;
  private destroyed = false;
  private listeners = new Set<() => void>();
  private views = new Map<string, { component: WorkbenchView; sandbox: boolean }>();
  private jobs = new ResourceScheduler();
  private visible = true;
  private lifetimes = new Map<string, Lifetime>();
  private visits: string[] = [];
  private links: { id: string; at: WorkbenchTarget["at"] }[] = [];
  private state: Snapshot;

  constructor() {
    const tab = this.createTab();
    this.state = { tabs: [tab], activeId: tab.id, providers: [], actions: [], canGoBack: false };
    this.visits.push(tab.id);
    this.jobs.activate(tab.id);
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.jobs.activate(visible ? this.state.activeId : undefined);
  }

  /** Inline previews share the provider and the CPU budget, without creating a tab. */
  preparePreview(type: string, input: unknown, signal: AbortSignal) {
    const execution = this.provider(type)?.execution;
    if (execution?.mode !== "worker" && execution?.mode !== "worker-canvas") {
      return Promise.reject(new Error("No worker is registered for this resource."));
    }
    return this.jobs.run(type, execution, input, signal);
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(patch: Partial<Snapshot>) {
    if (this.destroyed) { return; }
    this.state = { ...this.state, ...patch, canGoBack: !!this.links.length };
    if (patch.activeId && this.visible) { this.jobs.activate(patch.activeId); }
    this.listeners.forEach((listener) => listener());
  }

  private check(id: string, duplicate: boolean) {
    if (this.destroyed || !id || duplicate) { throw new Error(`Cannot register Workbench capability "${id}".`); }
  }

  /** One native or worker-backed view. Publish its provider and scoped actions together. */
  register({ View, title, icon, actions = [], resolve, ...resource }: WorkbenchResource) {
    const { type } = resource;
    const scoped = actions.map((action): WorkbenchAction => ({
      ...action,
      id: action.id && type + "." + action.id,
      when: (context) => context.target.type === type && (action.when?.(context) ?? true),
    }));
    return this.installProvider({
      ...resource, views: [type],
      async resolve(target, signal) {
        const details = resolve && await resolve(target, signal);
        return {
          view: type, title: details?.title ?? title ?? target.id,
          icon: details?.icon ?? icon, output: details?.output,
        };
      },
    }, scoped, View);
  }

  registerProvider(provider: ResourceProvider) {
    return this.installProvider(provider, []);
  }

  private installProvider(provider: ResourceProvider, actions: WorkbenchAction[], View?: WorkbenchView) {
    this.check(provider.type, !!this.provider(provider.type));
    validateExecution(provider.execution);
    const ids = new Set(this.state.actions.map(action => action.id));
    for (const action of actions) {
      this.check(action.id, ids.has(action.id));
      ids.add(action.id);
    }
    const removeView = View && this.registerView(provider.type, View);
    this.publish({
      providers: [...this.state.providers, provider],
      actions: actions.length ? [...this.state.actions, ...actions] : this.state.actions,
    });
    return once(() => {
      this.unregisterProvider(provider, actions);
      removeView?.();
    });
  }

  private unregisterProvider(provider: ResourceProvider, actions: WorkbenchAction[]) {
    if (this.provider(provider.type) !== provider) { return; }
    this.jobs.cancel(provider.type);
    this.publish({
      providers: this.state.providers.filter((entry) => entry !== provider),
      actions: actions.length ? this.state.actions.filter(action => !actions.includes(action)) : this.state.actions,
    });
    for (const tab of this.state.tabs) {
      if (tab.target.type === provider.type) {
        this.close(tab.id);
      } else if (tab.sources.some((item) => item.type === provider.type)) {
        const sources = tab.sources.filter((item) => item.type !== provider.type);
        this.cancelAction(tab.id);
        this.update(tab.id, { sources, source: sources.at(-1), busy: undefined });
      }
    }
  }

  registerView(id: string, component: WorkbenchView) {
    return this.installView(id, component, false);
  }

  /** Only for host-reviewed iframe adapters, never for a component from a resource payload. */
  registerSandboxView(id: string, component: WorkbenchView) {
    return this.installView(id, component, true);
  }

  private installView(id: string, component: WorkbenchView, sandbox: boolean) {
    this.check(id, this.views.has(id));
    const view = { component, sandbox };
    this.views.set(id, view);
    return once(() => {
      if (this.views.get(id) !== view) { return; }
      this.views.delete(id);
      for (const tab of this.state.tabs) {
        if (tab.view?.view === id) { this.close(tab.id); }
      }
    });
  }

  registerAction(action: WorkbenchAction) {
    this.check(action.id, this.state.actions.some((item) => item.id === action.id));
    this.publish({ actions: [...this.state.actions, action] });
    return once(() => {
      if (!this.state.actions.includes(action)) { return; }
      this.publish({ actions: this.state.actions.filter((item) => item !== action) });
      for (const tab of this.state.tabs) {
        if (tab.busy === action.id) { this.cancelAction(tab.id); }
      }
    });
  }

  getView(id: string) { return this.views.get(id)?.component; }
  private provider(type: string) { return this.state.providers.find((item) => item.type === type); }
  private tab(id: string) { return this.state.tabs.find((item) => item.id === id); }

  private createTab(id = `tab-${++this.sequence}`): WorkbenchTab {
    const controller = new AbortController();
    this.lifetimes.set(id, { controller });
    return {
      id, signal: controller.signal, generation: ++this.sequence, status: "new", title: "新标签页",
      target: blank, sources: [], selection: null,
    };
  }

  private update(id: string, patch: Partial<WorkbenchTab>) {
    this.publish({ tabs: this.state.tabs.map((tab) => tab.id === id ? { ...tab, ...patch } : tab) });
  }

  private release(id: string) {
    const lifetime = this.lifetimes.get(id);
    this.lifetimes.delete(id);
    if (!lifetime) { return; }
    clearTimeout(lifetime.timer);
    lifetime.action?.abort();
    lifetime.controller.abort();
  }

  private visit(id: string) {
    this.visits = this.visits.filter((value) => value !== id);
    this.visits.push(id);
  }

  newTab() {
    if (this.destroyed) { throw new Error("Workbench is closed."); }
    const tab = this.createTab();
    this.links = [];
    this.cancelAction(this.state.activeId);
    this.visit(tab.id);
    this.publish({ tabs: [...this.state.tabs, tab], activeId: tab.id });
    return tab.id;
  }

  activate(id: string) {
    if (!this.tab(id) || this.state.activeId === id) { return; }
    this.cancelAction(this.state.activeId);
    this.links = [];
    this.visit(id);
    this.publish({ activeId: id });
  }

  move(id: string, to: number) {
    const tabs = [...this.state.tabs];
    const from = tabs.findIndex((tab) => tab.id === id);
    if (from < 0 || from === to || to < 0 || to >= tabs.length) { return; }
    tabs.splice(to, 0, ...tabs.splice(from, 1));
    this.publish({ tabs });
  }

  close(id: string) {
    if (!this.tab(id)) { return; }
    this.release(id);
    this.links = this.links.filter((item) => item.id !== id);
    this.visits = this.visits.filter((item) => item !== id);
    const remaining = this.state.tabs.filter((tab) => tab.id !== id);
    const tabs = remaining.length ? remaining : [this.createTab()];
    if (this.state.activeId !== id) { return this.publish({ tabs }); }
    const from = this.links.pop();
    const activeId = from?.id ?? this.visits.at(-1) ?? tabs[0]!.id;
    this.visit(activeId);
    this.publish({ tabs: from ? tabs.map((tab) => this.restorePosition(tab, from)) : tabs, activeId });
  }

  private restorePosition(tab: WorkbenchTab, origin: { id: string; at: WorkbenchTarget["at"] }) {
    return tab.id === origin.id && tab.target.at !== origin.at
      ? { ...tab, target: { ...tab.target, at: origin.at } } : tab;
  }

  back() {
    const origin = this.links.pop();
    if (!origin) { return; }
    this.cancelAction(this.state.activeId);
    this.visit(origin.id);
    this.publish({ activeId: origin.id, tabs: this.state.tabs.map((tab) => this.restorePosition(tab, origin)) });
  }

  /** Returns the allocated tab immediately. Resolution and mounting have independent failure paths. */
  open(target: WorkbenchTarget, options: OpenOptions = {}) {
    if (this.destroyed) { throw new Error("Workbench is closed."); }
    const provider = this.provider(target.type);
    if (!target.id || !provider || provider.canOpen?.(target) === false) { throw new Error("Resource unavailable or access denied."); }
    const current = this.tab(this.state.activeId)!;
    if (options.focus !== false) { this.cancelAction(current.id); }
    const { tab, reused, replace } = this.allocate(current, target, options);
    if (options.focus !== false) { this.navigate(current, tab.id, options.source); }
    const tabs = this.place(tab, reused, replace ? current.id : undefined);
    this.publish({ tabs, activeId: options.focus === false ? this.state.activeId : tab.id });
    if (!reused) { void this.load(tab, provider); }
    return tab.id;
  }

  private allocate(current: WorkbenchTab, target: WorkbenchTarget, options: OpenOptions) {
    const existing = options.mode !== "new" && this.state.tabs.find((tab) => key(tab.target) === key(target));
    const replace = options.focus !== false && current.status === "new" && options.mode !== "new";
    if (existing) {
      this.cancelAction(existing.id);
      const tab = withSource({ ...this.tab(existing.id)!, target }, options.source);
      return { tab, reused: true, replace };
    }
    if (replace) { this.release(current.id); }
    const fresh = this.createTab(replace ? current.id : undefined);
    const tab = withSource({ ...fresh, target, title: "正在打开…", status: "loading" }, options.source);
    return { tab, reused: false, replace };
  }

  private navigate(current: WorkbenchTab, id: string, source?: WorkbenchTarget) {
    if (current.id !== id && source && key(source) === key(current.target)) {
      const previous = this.links.findIndex((item) => item.id === id);
      if (previous >= 0) { this.links.splice(previous); }
      else { this.links.push({ id: current.id, at: current.target.at }); }
    } else if (current.id !== id) {
      this.links = [];
    }
    this.visit(id);
  }

  private place(tab: WorkbenchTab, reused: boolean, replacedId?: string) {
    let tabs = this.state.tabs;
    if (reused && replacedId) {
      this.release(replacedId);
      this.visits = this.visits.filter((id) => id !== replacedId);
      tabs = tabs.filter((item) => item.id !== replacedId);
    }
    if (!reused && !replacedId) { return [...tabs, tab]; }
    return tabs.map((item) => item.id === tab.id ? tab : item);
  }

  private async load(tab: WorkbenchTab, provider: ResourceProvider) {
    const lifetime = this.lifetimes.get(tab.id);
    if (!lifetime || tab.signal.aborted) { return; }
    lifetime.timer = setTimeout(() => this.fail(tab, new Error("Resource loading timed out.")), 15000);
    try {
      const { output, ...view } = await this.resolveView(tab, provider);
      if (tab.signal.aborted) { return; }
      clearTimeout(lifetime.timer);
      await this.prepareView(tab, provider, view, output);
    } catch (error) {
      this.fail(tab, error);
    } finally {
      clearTimeout(lifetime.timer);
    }
  }

  private resolveView(tab: WorkbenchTab, provider: ResourceProvider) {
    if (provider.canOpen?.(tab.target) === false) { throw new Error("Resource unavailable or access denied."); }
    return provider.resolve(tab.target, tab.signal);
  }

  private checkView(tab: WorkbenchTab, provider: ResourceProvider, view: ResourceView) {
    const renderer = this.views.get(view.view);
    const sandbox = provider.execution?.mode === "sandbox";
    if (!provider.views.includes(view.view) || !renderer || renderer.sandbox !== sandbox ||
        !view.title || provider.canOpen?.(tab.target) === false) {
      throw new Error("No view is available for this resource.");
    }
  }

  private prepareView(tab: WorkbenchTab, provider: ResourceProvider, view: ResourceView, resolved: unknown) {
    this.checkView(tab, provider, view);
    const execution = provider.execution;
    if (execution?.mode === "worker" || execution?.mode === "worker-canvas") {
      const input = execution.input(tab.target);
      if (input !== undefined) {
        return this.compute(tab, provider, view, execution, input);
      }
    }
    const output = !execution || execution.mode === "native" ? resolved : undefined;
    this.update(tab.id, { title: view.title, view, output, status: "ready" });
  }

  private async compute(tab: WorkbenchTab, provider: ResourceProvider, view: ResourceView,
    execution: WorkerExecution, input: unknown) {
    const renderer = this.views.get(view.view);
    this.update(tab.id, { title: view.title, view });
    const allowed = () => provider.canOpen?.(tab.target) !== false;
    const output = await this.jobs.run(provider.type, execution, input, tab.signal, { id: tab.id, allowed });
    if (tab.signal.aborted) { return; }
    if (this.views.get(view.view) !== renderer || !allowed()) { throw new Error("Resource unavailable or access denied."); }
    this.update(tab.id, { title: view.title, view, output, status: "ready" });
  }

  retry(id: string) {
    const tab = this.tab(id);
    if (!tab || tab.status !== "error") { return; }
    const provider = this.provider(tab.target.type);
    if (tab.target.type && !provider) { return; }
    this.release(id);
    const fresh = this.createTab(id);
    const next: WorkbenchTab = provider ? {
      ...fresh, target: tab.target, sources: tab.sources, source: tab.source, title: tab.title, status: "loading",
    } : fresh;
    this.publish({ tabs: this.state.tabs.map((item) => item.id === id ? next : item) });
    if (provider) { void this.load(next, provider); }
  }

  fail(tab: WorkbenchTab, error: unknown) {
    if (tab.signal.aborted || this.tab(tab.id)?.generation !== tab.generation) { return; }
    this.release(tab.id);
    this.update(tab.id, {
      status: "error", error: failure(error), selection: null, output: undefined, busy: undefined,
      title: this.tab(tab.id)?.view?.title ?? "Failed to open",
    });
  }

  setSelection(tab: WorkbenchTab, selection: WorkbenchSelection | null) {
    if (tab.signal.aborted || tab.id !== this.state.activeId || tab.status !== "ready") { return; }
    this.cancelAction(tab.id);
    this.update(tab.id, { selection, notice: undefined });
  }

  follow(tab: WorkbenchTab, target: WorkbenchTarget) {
    if (tab.signal.aborted || tab.id !== this.state.activeId) { return; }
    try {
      this.open(target, { source: tab.target });
    } catch (error) {
      this.update(tab.id, { notice: failure(error) });
    }
  }

  cancelAction(id: string) {
    const lifetime = this.lifetimes.get(id);
    if (!lifetime?.action) { return; }
    const action = lifetime.action;
    lifetime.action = undefined;
    action.abort();
    this.update(id, { busy: undefined });
  }

  async run(id: string, action: WorkbenchAction) {
    const tab = this.tab(id);
    const lifetime = this.lifetimes.get(id);
    if (!tab || tab.status !== "ready" || this.state.activeId !== id || !lifetime ||
        lifetime.action || !this.state.actions.includes(action)) { return; }
    const controller = new AbortController();
    lifetime.action = controller;
    this.update(id, { busy: action.id, notice: undefined });
    await this.execute(tab, action, lifetime, controller);
  }

  private executeAction(tab: WorkbenchTab, action: WorkbenchAction, signal: AbortSignal) {
    const provider = this.provider(tab.target.type);
    if (!provider || provider.canOpen?.(tab.target) === false || !action.when(tab) || action.enabled?.(tab) === false) {
      throw new Error("This action is unavailable.");
    }
    return action.run(tab, signal);
  }

  private async execute(tab: WorkbenchTab, action: WorkbenchAction, lifetime: Lifetime, controller: AbortController) {
    const { signal } = controller;
    try {
      const result = this.executeAction(tab, action, signal);
      if (result) { await result; }
      if (!signal.aborted && action.clearSelection) { this.update(tab.id, { selection: null }); }
    } catch (error) {
      if (!signal.aborted) { this.update(tab.id, { notice: failure(error) }); }
    } finally {
      if (lifetime.action === controller) {
        lifetime.action = undefined;
        if (!signal.aborted) { this.update(tab.id, { busy: undefined }); }
      }
    }
  }

  dispose() {
    this.destroyed = true;
    this.jobs.dispose();
    for (const id of this.lifetimes.keys()) this.release(id);
    this.listeners.clear();
    this.views.clear();
    this.visits = [];
    this.links = [];
    this.state = { tabs: [], activeId: "", providers: [], actions: [], canGoBack: false };
  }
}
