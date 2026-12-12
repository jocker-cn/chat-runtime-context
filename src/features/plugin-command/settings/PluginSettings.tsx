import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DefinitionDirectory, DefinitionEditor, DefinitionManager } from "../../ai-config/ui/DefinitionManager";
import { SkillLibrary } from "../../ai-config/ui/SkillLibrary";
import base from "../../ai-config/ui/DefinitionManager.module.css";
import { CommandCatalog } from "../catalog";
import { CommandComposer } from "../composer/CommandComposer";
import { createId, type CommandSubmission, type PluginManifest } from "../contract";
import { bindingsFor, resourceOptions, validateConfiguration } from "../plugins/providers";
import { ResourceEditor } from "./ResourceEditor";
import { getPluginWorkspace, type PluginWorkspace } from "./pluginWorkspace";
import styles from "./PluginSettings.module.css";

interface SettingsProps {
  active?: boolean;
  onDirtyChange?(dirty: boolean): void;
  workspace?: PluginWorkspace;
}

export function PluginSettings({ active = true, onDirtyChange, workspace = getPluginWorkspace() }: SettingsProps) {
  const [library, setLibrary] = useState(false);
  const [visited, setVisited] = useState(false);
  useEffect(() => { void workspace.skills.start(); }, [workspace]);
  return (
    <div className={styles.settings}>
      <nav aria-label="插件管理">
        <button type="button" aria-pressed={!library} onClick={() => setLibrary(false)}>插件</button>
        <button type="button" aria-pressed={library} onClick={() => { setVisited(true); setLibrary(true); }}>Skill 资源库</button>
      </nav>
      <div hidden={library}>
        {active && <PluginDirectory workspace={workspace} onDirtyChange={onDirtyChange}/>}
      </div>
      {visited && <div hidden={!library}>
        <SkillLibrary workspace={workspace.skills} legacySkills={workspace.legacySkills}/>
      </div>}
    </div>
  );
}

function newPlugin(): PluginManifest {
  return { id: `local:${createId()}`, revision: 0, name: "", description: "", resources: {}, commands: [] };
}

function PluginDirectory({ workspace, onDirtyChange }: SettingsProps & { workspace: PluginWorkspace }) {
  const installed = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot);
  const skills = useSyncExternalStore(workspace.skills.subscribe, workspace.skills.getSnapshot);
  const [query, setQuery] = useState("");
  const [original, setOriginal] = useState(installed[0]!.manifest);
  const [draft, setDraft] = useState(original);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<CommandCatalog>();
  const selected = installed.find(({ manifest }) => manifest.id === draft.id);
  const editable = draft.id.startsWith("local:");
  const dirty = JSON.stringify(original) !== JSON.stringify(draft);
  const filtered = installed.filter(({ manifest }) =>
    [manifest.name, manifest.description, ...manifest.commands.map((command) => command.name)]
      .some((name) => name?.toLowerCase().includes(query.trim().toLowerCase())));
  const options = resourceOptions(skills.published);

  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!draft.id.startsWith("skill:")) return;
    const latest = selected?.manifest ?? installed[0]!.manifest;
    if (draft.revision !== latest.revision || draft.id !== latest.id || draft.name !== latest.name) {
      setOriginal(latest);
      update(latest);
    }
  }, [installed, draft, selected]);

  function update(value: PluginManifest) {
    setDraft(value);
    setPreview(undefined);
    setNotice("");
    setError("");
  }
  function select(manifest: PluginManifest) {
    if (dirty && !window.confirm("尚有未保存的配置修改，确定放弃吗？")) return;
    setOriginal(manifest);
    update(manifest);
  }

  function run(operation: () => void) {
    setNotice("");
    setError("");
    try { operation(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "配置操作失败。"); }
  }

  function publish() {
    if (!draft.name.trim()) throw new Error("请填写插件名称。");
    const manifest = workspace.publish(draft);
    setOriginal(manifest);
    update(manifest);
    setNotice(`已发布「${manifest.name}」v${manifest.revision}。`);
  }
  function remove() {
    if (!window.confirm(`删除「${draft.name}」及其命令？`)) return;
    workspace.remove(draft.id);
    const next = installed[0]!.manifest;
    setOriginal(next);
    update(next);
  }
  function tryPlugin() {
    if (preview) { setPreview(undefined); return; }
    const candidate = editable ? validateConfiguration({ ...draft, revision: draft.revision + Number(dirty || !draft.revision) }, skills.published) : draft;
    const catalog = new CommandCatalog();
    catalog.register(candidate, bindingsFor(candidate));
    setPreview(catalog);
  }

  const status = dirty ? "未发布的修改" : draft.revision ? `已发布 v${draft.revision}` : "新建插件";
  return (
    <DefinitionManager label="插件配置管理" directory={
      <DefinitionDirectory title="插件" count={installed.length}
        tools={<button type="button" onClick={() => select(newPlugin())}>＋ 新建插件</button>}
        search={<input type="search" aria-label="搜索插件" placeholder="搜索插件或命令" value={query} onChange={(e) => setQuery(e.target.value)}/>}>
        {filtered.map(({ manifest, enabled, unavailable }) => (
          <button type="button" key={manifest.id} className={base.entry} aria-label={manifest.name}
            aria-pressed={draft.id === manifest.id} onClick={() => select(manifest)}>
            <strong>{manifest.name}</strong>
            <small>{manifest.commands.length} 个命令 · v{manifest.revision} · {unavailable ? "资源缺失" : enabled ? "已启用" : "已停用"}</small>
          </button>
        ))}
        {!filtered.length && <p className={base.empty}>没有匹配的插件。</p>}
      </DefinitionDirectory>
    }>
      <DefinitionEditor label="插件设置" title={draft.name || "新建插件"} status={status} actions={<>
        {selected && <button type="button" onClick={() => run(() => workspace.setEnabled(draft.id, !selected.enabled))}>
          {selected.enabled ? "停用" : "启用"}
        </button>}
        {editable && !!draft.revision && <button type="button" className={base.danger} onClick={() => run(remove)}>删除插件</button>}
        <button type="button" disabled={!draft.commands.length} onClick={() => run(tryPlugin)}>{preview ? "关闭试用" : "试用命令"}</button>
        {editable && <button type="button" className={base.primary} disabled={!dirty} onClick={() => run(publish)}>发布插件</button>}
      </>}>
        {workspace.loadError && <p className={base.error} role="alert">{workspace.loadError}</p>}
        {skills.status === "error" && <p className={base.error} role="alert">{skills.error}
          <button type="button" onClick={() => void workspace.skills.start()}>重试加载资源</button></p>}
        {selected?.unavailable && <p className={base.error} role="alert">{selected.unavailable}</p>}
        {error && <p className={`${base.feedback} ${base.error}`} role="alert">{error}</p>}
        {notice && <p className={base.feedback} role="status">{notice}</p>}
        {preview && <Preview catalog={preview}/>}
        {editable ? (
          <section className={base.section} aria-label="基本信息">
            <div className={styles.row}>
              <label>插件名称<input maxLength={160} value={draft.name} placeholder="例如，我的投研助手"
                onChange={(e) => update({ ...draft, name: e.target.value })}/></label>
              <label>图标<input maxLength={4} value={draft.icon ?? ""} placeholder="可选字符"
                onChange={(e) => update({ ...draft, icon: e.target.value })}/></label>
            </div>
            <label>插件说明<input maxLength={500} value={draft.description ?? ""} placeholder="描述这组能力的用途"
              onChange={(e) => update({ ...draft, description: e.target.value })}/></label>
          </section>
        ) : (
          <section className={base.section}>
            <p className={base.hint}>{draft.description}</p>
            <p className={base.hint}>{selected?.source === "skill" ? "由已发布的 Skill 自动生成，请前往资源库编辑。" : "工作区提供的插件。新建插件可以复用其中的资源。"}</p>
          </section>
        )}
        {selected?.source === "skill" && !(draft.id === "skill:release-skill" && draft.revision === 1) &&
          <RegisterSkill key={`${draft.id}@${draft.revision}`} plugin={draft} workspace={workspace}/>}
        <ResourceEditor key={draft.id} draft={draft} editable={editable} options={options} update={update}/>
      </DefinitionEditor>
    </DefinitionManager>
  );
}

function Preview({ catalog }: { catalog: CommandCatalog }) {
  const [result, setResult] = useState<CommandSubmission>();
  const root = useRef<HTMLElement>(null);
  useEffect(() => { root.current?.scrollIntoView?.({ block: "start" }); }, []);
  return (
    <section ref={root} className={base.section} aria-label="试用命令">
      <p className={base.hint}>试用仅显示本次插件的命令，发送结果只在此处预览。</p>
      <CommandComposer catalog={catalog} menuPlacement="below" onSend={(data) => setResult(data)}/>
      {result && <pre className={styles.payload}>{JSON.stringify(result, null, 2)}</pre>}
    </section>
  );
}

function RegisterSkill({ workspace, plugin }: { workspace: PluginWorkspace; plugin: PluginManifest }) {
  const pending = useRef<AbortController>(undefined);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => () => pending.current?.abort(), []);
  const register = async () => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setStatus("");
    setError("");
    try {
      await workspace.registerSkill({ id: plugin.resources.skill!.target, revision: plugin.revision }, controller.signal);
      if (!controller.signal.aborted) setStatus(`已登记 v${plugin.revision}，可以在聊天中使用。`);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "登记失败。");
    } finally {
      pending.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  return (
    <section className={base.section}>
      <h3>服务端登记</h3>
      <p className={base.hint}>此 Skill 保存在本机。点击登记会把 v{plugin.revision} 的 SKILL.md 工作流指令发送到当前服务端会话，供模型在引用时使用。附件不会上传，服务会话过期后需重新登记。</p>
      <div><button type="button" disabled={busy} onClick={() => void register()}>{busy ? "正在登记…" : "登记此版本"}</button></div>
      {status && <p role="status">{status}</p>}
      {error && <p className={base.error} role="alert">{error}</p>}
    </section>
  );
}
