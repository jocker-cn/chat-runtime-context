import { useState } from "react";
import { Icon } from "./icons";
import { createId, type Command, type PluginManifest, type Resource } from "../contract";
import { commandFor, type ResourceOption } from "../plugins/providers";
import styles from "./PluginSettings.module.css";

const selection = { reference: "插入引用", picker: "打开选择器", action: "立即执行" };
const submission = { text: "仅发送可见文字", reference: "发送版本化引用", prepare: "发送前生成参数" };

const groups = ["Skill", "MCP", "Agent", "其他"] as const;
const group = ({ type }: Resource) => type === "skill" ? "Skill" : type === "mcp" ? "MCP" : type === "agent" ? "Agent" : "其他";
const same = (a: Resource, b: Resource) => a.type === b.type && a.target === b.target && a.revision === b.revision;

export function addResource(draft: PluginManifest, option: ResourceOption): PluginManifest {
  const id = createId();
  return { ...draft, resources: { ...draft.resources, [id]: option.resource }, commands: [...draft.commands, commandFor(id, option)] };
}

export function ResourceEditor({ draft, options, update, createMcp, preview }: {
  draft: PluginManifest;
  options: ResourceOption[];
  update?(value: PluginManifest): void;
  createMcp?(): void;
  preview?(resource: Resource): (() => void) | undefined;
}) {
  const editable = !!update;
  const [category, setCategory] = useState<typeof groups[number]>("Skill");
  const [query, setQuery] = useState("");
  const available = options.filter((option) => group(option.resource) === category
    && option.name.toLowerCase().includes(query.toLowerCase().trim()));
  const { resources, commands } = draft;
  function remove(id: string) {
    const next = { ...resources };
    delete next[id];
    update?.({ ...draft, resources: next, commands: commands.filter((item) => item.resource !== id) });
  }
  return (
    <section className={styles.resourceSection} aria-label="资源与命令">
      {editable && <>
        <h3>添加资源</h3>
        <div className={styles.categories} role="group" aria-label="资源分类">
          {groups.map((name) => (
            <button type="button" key={name} aria-pressed={category === name}
              onClick={() => { setCategory(name); setQuery(""); }}>{name}</button>
          ))}
        </div>
        {category === "Skill" && options.filter((opt) => group(opt.resource) === category).length > 5 &&
          <input type="search" aria-label="搜索可用 Skill" placeholder="搜索可用 Skill"
            value={query} onChange={(e) => setQuery(e.target.value)}/>}
        <div className={styles.options}>
          {available.map((option) => {
            const added = Object.values(resources).some((resource) => same(resource, option.resource));
            return (
              <button key={option.resource.target} type="button" disabled={added} onClick={() => update(addResource(draft, option))}
                aria-label={`${added ? "已添加" : "添加"} ${option.name}`}>
                <span>{option.name}</span><Icon name={added ? "check" : "plus"}/>
              </button>
            );
          })}
          {!available.length && <p className={styles.hint}>暂无匹配的资源。</p>}
          {category === "MCP" && <button type="button" className={styles.addService} onClick={createMcp}>
            新增 MCP 服务<Icon name="plus"/>
          </button>}
        </div>
        <p className={styles.hint}>添加后自动生成命令。展开命令可调整名称、选择方式和发送行为。</p>
      </>}
      {!!Object.keys(resources).length && <h3>{editable ? "已添加" : "资源与命令"} · {Object.keys(resources).length}</h3>}
      {Object.entries(resources).map(([id, source]) => {
        const current = options.find(({ resource: item }) => item.type === source.type && item.target === source.target);
        const option = current && same(current.resource, source) ? current : current && ["skill", "mcp"].includes(source.type)
          ? { resource: source, name: current.name.replace(/v\d+$/, `v${source.revision}`) } : undefined;
        const open = preview?.(source);
        return (
          <article className={styles.resource} key={id}>
            <header>
              <strong>{option?.name ?? `${source.target} · ${source.type}`}</strong>
              {open && <button type="button" onClick={open} aria-label={`查看详情 ${option?.name ?? source.target}`}>查看详情</button>}
              {editable && <>
                {current && current !== option && <button type="button" onClick={() => update({
                  ...draft, resources: { ...resources, [id]: current.resource },
                })}>更新至 v{current.resource.revision}</button>}
                <button type="button" disabled={!option} onClick={() =>
                  update({ ...draft, commands: [...commands, commandFor(id, option!)] })}>＋ 命令</button>
                <button type="button" aria-label={`移除资源 ${option?.name ?? source.target}`} onClick={() => remove(id)}>移除</button>
              </>}
            </header>
            {commands.filter((command) => command.resource === id).map((command) => {
              const summary = <span className={styles.overview}>
                <span>{command.name || "未命名命令"}</span>
                <small>{selection[command.select]}{command.select !== "action" && ` · ${submission[command.submit]}`}</small>
              </span>;
              return editable && option ? (
                <details key={command.id}>
                  <summary>{summary}</summary>
                  <CommandEditor command={command} option={option}
                    change={(next) => update({ ...draft, commands: commands.map((c) => c.id === command.id ? next : c) })}
                    remove={() => update({ ...draft, commands: commands.filter((c) => c.id !== command.id) })}/>
                </details>
              ) : <div key={command.id}>{summary}</div>;
            })}
            {!commands.some((item) => item.resource === id) && <p className={styles.hint}>仅作为资源，不在输入框展示。</p>}
          </article>
        );
      })}
    </section>
  );
}

function CommandEditor({ command, option, change, remove }: {
  command: Command; option: ResourceOption; change(item: Command): void; remove(): void;
}) {
  const template = commandFor(command.resource!, option, command.id);
  const [aliases, setAliases] = useState(command.aliases?.join(", ") ?? "");
  const submit = command.select === "action" ? undefined : command.submit;
  return (
    <div className={styles.command}>
      <div className={styles.row}>
        <label>命令名称<input value={command.name} maxLength={160} onChange={(e) => change({ ...command, name: e.target.value })}/></label>
        <label>搜索别名<input value={aliases} placeholder="用逗号分隔" onChange={(e) => {
          setAliases(e.target.value);
          change({ ...command, aliases: e.target.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean) });
        }}/></label>
      </div>
      <label>命令说明<input value={command.description ?? ""} maxLength={500} placeholder="在候选菜单中展示"
        onChange={(e) => change({ ...command, description: e.target.value })}/></label>
      <div className={styles.row}>
        <label>选中时
          <select value={command.select} onChange={(e) => {
            const common = {
              id: command.id, name: command.name, resource: command.resource!,
              aliases: command.aliases, description: command.description,
            };
            change(e.target.value === "reference" ? { ...common, select: "reference", submit: "text" } : { ...template, ...common });
          }}>
            <option value={template.select}>{selection[template.select]}</option>
            {template.select !== "reference" && <option value="reference">插入名称引用</option>}
          </select>
        </label>
        {command.select !== "action" && (
          <label>发送时
            <select value={submit} onChange={(e) => change({ ...command, submit: e.target.value } as Command)}>
              {template.select === command.select && template.submit !== "text" &&
                <option value={template.submit}>{submission[template.submit]}</option>}
              <option value="text">{submission.text}</option>
            </select>
          </label>
        )}
      </div>
      <div className={styles.row}>
        {command.select === "picker" && <label className={styles.check}>
          <input type="checkbox" checked={command.editable ?? false}
            onChange={(e) => change({ ...command, editable: e.target.checked })}/>允许点击引用重新选择
        </label>}
        <button type="button" onClick={remove}>移除命令</button>
      </div>
    </div>
  );
}
