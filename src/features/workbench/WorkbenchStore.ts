import { ResourceScheduler } from "./ResourceScheduler";
import type {
  ActionContext, OpenOptions, ResourceProvider, ResourceView, WorkbenchAction,
  WorkbenchSelection, WorkbenchTarget, WorkbenchView,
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
const key = (value: WorkbenchTarget) => JSON.stringify([value.type, value.id, value.revision]);
const failure = (error: unknown) => error instanceof Error && error.message
  ? error.message.slice(0, 200) : "资源暂时不可用，请重试。";

function once(remove: () => void) {
  let installed = true;
  return () => {
    if (!installed) return;
    installed = false;
    remove();
  };
}

function withSource(tab: WorkbenchTab, source?: WorkbenchTarget) {
  if (!source || key(source) === key(tab.target)) return tab;
  const others = tab.sources.filter((item) => key(item) !== key(source));
  return { ...tab, source, sources: [...others, source] };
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
      return Promise.reject(new Error("该资源没有注册后台计算。"));
    }
    return this.jobs.run(type, execution, input, signal);
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(patch: Partial<Snapshot>) {
    if (this.destroyed) return;
    this.state = { ...this.state, ...patch, canGoBack: !!this.links.length };
    if (patch.activeId && this.visible) this.jobs.activate(patch.activeId);
    this.listeners.forEach((listener) => listener());
  }

  private check(id: string, duplicate: boolean) {
    if (this.destroyed || !id || duplicate) throw new Error(`无法注册工作台能力：${id}`);
  }

  registerProvider(provider: ResourceProvider) {
    this.check(provider.type, !!this.provider(provider.type));
    const execution = provider.execution;
    if (execution && execution.mode !== "native" && execution.mode !== "sandbox") {
      const { mode, timeoutMs = 10000 } = execution;
      if ((mode !== "worker" && mode !== "worker-canvas") || typeof execution.createWorker !== "function" ||
          typeof execution.input !== "function" || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 30000) {
        throw new Error("工作台资源运行配置无效。");
      }
    }
    this.publish({ providers: [...this.state.providers, provider] });
    return once(() => {
      if (this.provider(provider.type) !== provider) return;
      this.jobs.cancel(provider.type);
      this.publish({ providers: this.state.providers.filter((entry) => entry !== provider) });
      for (const tab of this.state.tabs) {
        if (tab.target.type === provider.type) this.close(tab.id);
        else if (tab.sources.some((item) => item.type === provider.type)) {
          const sources = tab.sources.filter((item) => item.type !== provider.type);
          this.cancelAction(tab.id);
          this.update(tab.id, { sources, source: sources.at(-1), busy: undefined });
        }
      }
    });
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
      if (this.views.get(id) !== view) return;
      this.views.delete(id);
      for (const tab of this.state.tabs) if (tab.view?.view === id) this.close(tab.id);
    });
  }

  registerAction(action: WorkbenchAction) {
    this.check(action.id, this.state.actions.some((item) => item.id === action.id));
    this.publish({ actions: [...this.state.actions, action] });
    return once(() => {
      if (!this.state.actions.includes(action)) return;
      this.publish({ actions: this.state.actions.filter((item) => item !== action) });
      for (const tab of this.state.tabs) if (tab.busy === action.id) this.cancelAction(tab.id);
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
    if (!lifetime) return;
    clearTimeout(lifetime.timer);
    lifetime.action?.abort();
    lifetime.controller.abort();
  }

  private visit(id: string) {
    this.visits = this.visits.filter((value) => value !== id);
    this.visits.push(id);
  }

  newTab() {
    if (this.destroyed) throw new Error("工作台已关闭。");
    const tab = this.createTab();
    this.links = [];
    this.cancelAction(this.state.activeId);
    this.visit(tab.id);
    this.publish({ tabs: [...this.state.tabs, tab], activeId: tab.id });
    return tab.id;
  }

  activate(id: string) {
    if (!this.tab(id) || this.state.activeId === id) return;
    this.cancelAction(this.state.activeId);
    this.links = [];
    this.visit(id);
    this.publish({ activeId: id });
  }

  move(id: string, to: number) {
    const tabs = [...this.state.tabs];
    const from = tabs.findIndex((tab) => tab.id === id);
    if (from < 0 || from === to || to < 0 || to >= tabs.length) return;
    tabs.splice(to, 0, ...tabs.splice(from, 1));
    this.publish({ tabs });
  }

  close(id: string) {
    if (!this.tab(id)) return;
    this.release(id);
    this.links = this.links.filter((item) => item.id !== id);
    this.visits = this.visits.filter((item) => item !== id);
    let tabs = this.state.tabs.filter((tab) => tab.id !== id);
    let activeId = this.state.activeId;
    if (!tabs.length) tabs = [this.createTab()];
    if (activeId === id) {
      const from = this.links.pop();
      activeId = from?.id ?? this.visits.at(-1) ?? tabs[0]!.id;
      if (from) tabs = tabs.map((tab) => this.restorePosition(tab, from));
      this.visit(activeId);
    }
    this.publish({ tabs, activeId });
  }

  private restorePosition(tab: WorkbenchTab, origin: { id: string; at: WorkbenchTarget["at"] }) {
    return tab.id === origin.id && tab.target.at !== origin.at
      ? { ...tab, target: { ...tab.target, at: origin.at } } : tab;
  }

  back() {
    const origin = this.links.pop();
    if (!origin) return;
    this.cancelAction(this.state.activeId);
    this.visit(origin.id);
    this.publish({ activeId: origin.id, tabs: this.state.tabs.map((tab) => this.restorePosition(tab, origin)) });
  }

  /** Returns the allocated tab immediately. Resolution and mounting have independent failure paths. */
  open(target: WorkbenchTarget, options: OpenOptions = {}) {
    if (this.destroyed) throw new Error("工作台已关闭。");
    const provider = this.provider(target.type);
    if (!target.id || !provider || provider.canOpen?.(target) === false) throw new Error("资源不可用或无权访问。");
    const focus = options.focus !== false;
    const current = this.tab(this.state.activeId)!;
    const reuse = options.mode !== "new" && this.state.tabs.find((tab) => key(tab.target) === key(target));
    const replace = focus && current.status === "new" && options.mode !== "new";
    if (focus) this.cancelAction(current.id);
    let tab: WorkbenchTab;
    if (reuse) {
      this.cancelAction(reuse.id);
      tab = withSource({ ...this.tab(reuse.id)!, target }, options.source);
    } else {
      if (replace) this.release(current.id);
      tab = withSource({
        ...this.createTab(replace ? current.id : undefined), target, title: "正在打开…", status: "loading",
      }, options.source);
    }

    if (focus) {
      if (current.id !== tab.id && options.source && key(options.source) === key(current.target)) {
        const previous = this.links.findIndex((item) => item.id === tab.id);
        if (previous >= 0) this.links.splice(previous);
        else this.links.push({ id: current.id, at: current.target.at });
      } else if (current.id !== tab.id) this.links = [];
      this.visit(tab.id);
    }

    let tabs = [...this.state.tabs];
    if (reuse && replace) {
      this.release(current.id);
      this.visits = this.visits.filter((id) => id !== current.id);
      tabs = tabs.filter((item) => item.id !== current.id);
    }
    if (reuse || replace) tabs = tabs.map((item) => item.id === tab.id ? tab : item);
    else tabs.push(tab);
    this.publish({ tabs, activeId: focus ? tab.id : this.state.activeId });
    if (!reuse) void this.load(tab, provider);
    return tab.id;
  }

  private async load(tab: WorkbenchTab, provider: ResourceProvider) {
    const lifetime = this.lifetimes.get(tab.id);
    if (!lifetime || tab.signal.aborted) return;
    lifetime.timer = setTimeout(() => this.fail(tab, new Error("资源加载超时。")), 15000);
    try {
      if (provider.canOpen?.(tab.target) === false) throw new Error("资源不可用或无权访问。");
      const { output: resolved, ...view } = await provider.resolve(tab.target, tab.signal);
      if (tab.signal.aborted) return;
      const renderer = this.views.get(view.view);
      const execution = provider.execution;
      if (!provider.views.includes(view.view) || !renderer || renderer.sandbox !== (execution?.mode === "sandbox") ||
          !view.title || provider.canOpen?.(tab.target) === false) throw new Error("该资源没有可用的视图。");
      clearTimeout(lifetime.timer);
      let output = !execution || execution.mode === "native" ? resolved : undefined;
      if (execution?.mode === "worker" || execution?.mode === "worker-canvas") {
        const input = execution.input(tab.target);
        if (input !== undefined) {
          this.update(tab.id, { title: view.title, view });
          output = await this.jobs.run(provider.type, execution, input, tab.signal, {
            id: tab.id, allowed: () => provider.canOpen?.(tab.target) !== false,
          });
          if (tab.signal.aborted) return;
          if (this.views.get(view.view) !== renderer || provider.canOpen?.(tab.target) === false) {
            throw new Error("资源不可用或无权访问。");
          }
        }
      }
      this.update(tab.id, { title: view.title, view, output, status: "ready" });
    } catch (error) {
      this.fail(tab, error);
    } finally {
      clearTimeout(lifetime.timer);
    }
  }

  retry(id: string) {
    const tab = this.tab(id);
    if (!tab || tab.status !== "error") return;
    if (!tab.target.type) {
      const fresh = this.createTab(id);
      this.publish({ tabs: this.state.tabs.map((item) => item.id === id ? fresh : item) });
      return;
    }
    const provider = this.provider(tab.target.type);
    if (!provider) return;
    this.release(id);
    const next: WorkbenchTab = {
      ...this.createTab(id), target: tab.target, sources: tab.sources, source: tab.source,
      title: tab.title, status: "loading",
    };
    this.publish({ tabs: this.state.tabs.map((item) => item.id === id ? next : item) });
    void this.load(next, provider);
  }

  fail(tab: WorkbenchTab, error: unknown) {
    if (tab.signal.aborted || this.tab(tab.id)?.generation !== tab.generation) return;
    this.release(tab.id);
    this.update(tab.id, {
      status: "error", error: failure(error), selection: null, output: undefined, busy: undefined,
      title: this.tab(tab.id)?.view?.title ?? "打开失败",
    });
  }

  setSelection(tab: WorkbenchTab, selection: WorkbenchSelection | null) {
    if (tab.signal.aborted || tab.id !== this.state.activeId || tab.status !== "ready") return;
    this.cancelAction(tab.id);
    this.update(tab.id, { selection, notice: undefined });
  }

  follow(tab: WorkbenchTab, target: WorkbenchTarget) {
    if (tab.signal.aborted || tab.id !== this.state.activeId) return;
    try {
      this.open(target, { source: tab.target });
    } catch (error) {
      this.update(tab.id, { notice: failure(error) });
    }
  }

  cancelAction(id: string) {
    const lifetime = this.lifetimes.get(id);
    if (!lifetime?.action) return;
    const action = lifetime.action;
    lifetime.action = undefined;
    action.abort();
    this.update(id, { busy: undefined });
  }

  async run(id: string, action: WorkbenchAction) {
    const tab = this.tab(id);
    const lifetime = this.lifetimes.get(id);
    if (!tab || tab.status !== "ready" || this.state.activeId !== id || !lifetime ||
        lifetime.action || !this.state.actions.includes(action)) return;
    const controller = new AbortController();
    lifetime.action = controller;
    this.update(id, { busy: action.id, notice: undefined });
    try {
      const provider = this.provider(tab.target.type);
      if (!provider || provider.canOpen?.(tab.target) === false || !action.when(tab) || action.enabled?.(tab) === false) {
        throw new Error("当前操作不可用。");
      }
      const result = action.run(tab, controller.signal);
      if (result) await result;
      if (!controller.signal.aborted && action.clearSelection) this.update(id, { selection: null });
    } catch (error) {
      if (!controller.signal.aborted) this.update(id, { notice: failure(error) });
    } finally {
      if (lifetime.action === controller) {
        lifetime.action = undefined;
        if (!controller.signal.aborted) this.update(id, { busy: undefined });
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
