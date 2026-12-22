import { useState } from "react";
import { Icon } from "./icons";
import { createId, type Command, type PluginManifest, type Resource } from "../../plugin-command";
import { commandFor, sameResource as same, type ResourceOption } from "../plugins/providers";
import styles from "./PluginSettings.module.css";

const selection = { reference: "插入引用", picker: "打开选择器", action: "立即执行" };
const submission = { text: "仅发送可见文字", reference: "发送版本化引用", prepare: "发送前生成参数" };

const groups = ["Skill", "MCP", "Agent", "其他"] as const;
const group = ({ type }: Resource) => type === "skill" ? "Skill" : type === "mcp" ? "MCP" : type === "agent" ? "Agent" : "其他";

export function addResource(draft: PluginManifest, option: ResourceOption): PluginManifest {
  const id = createId();
  return { ...draft, resources: { ...draft.resources, [id]: option.resource }, commands: [...draft.commands, commandFor(id, option)] };
}

interface EditorProps {
  draft: PluginManifest;
  options: ResourceOption[];
  update?(value: PluginManifest): void;
  createMcp?(): void;
  preview?(resource: Resource): (() => void) | undefined;
}

type Editable = EditorProps & Required<Pick<EditorProps, "update">>;

function useResourceSearch(options: ResourceOption[]) {
  const [category, setCategory] = useState<typeof groups[number]>("Skill");
  const [query, setQuery] = useState("");
  const resources = options.filter((option) => group(option.resource) === category);
  const available = resources.filter((option) => option.name.toLowerCase().includes(query.toLowerCase().trim()));
  function select(name: typeof groups[number]) {
    setCategory(name);
    setQuery("");
  }
  return { category, query, setQuery, select, available, searchable: category === "Skill" && resources.length > 5 };
}

function Categories({ category, query, setQuery, select, searchable }: ReturnType<typeof useResourceSearch>) {
  return <>
    <h3>添加资源</h3>
    <div className={styles.categories} role="group" aria-label="资源分类">
      {groups.map((name) => (
        <button type="button" key={name} aria-pressed={category === name} onClick={() => select(name)}>{name}</button>
      ))}
    </div>
    {searchable && <input type="search" aria-label="搜索可用 Skill" placeholder="搜索可用 Skill"
      value={query} onChange={(e) => setQuery(e.target.value)}/>}
  </>;
}

function ResourceButton({ draft, update, option }: Pick<Editable, "draft" | "update"> & { option: ResourceOption }) {
  const added = Object.values(draft.resources).some((resource) => same(resource, option.resource));
  return <button type="button" disabled={added} onClick={() => update(addResource(draft, option))}
    aria-label={`${added ? "已添加" : "添加"} ${option.name}`}>
    <span>{option.name}</span><Icon name={added ? "check" : "plus"}/>
  </button>;
}

function AddResources({ draft, options, createMcp, update }: Editable) {
  const search = useResourceSearch(options);
  return <>
    <Categories {...search}/>
    <div className={styles.options}>
      {search.available.map((option) => <ResourceButton key={option.resource.target} draft={draft} update={update} option={option}/>)}
      {!search.available.length && <p className={styles.hint}>暂无匹配的资源。</p>}
      {search.category === "MCP" && <button type="button" className={styles.addService} onClick={createMcp}>
        新增 MCP 服务<Icon name="plus"/>
      </button>}
    </div>
    <p className={styles.hint}>添加后自动生成命令。展开命令可调整名称、选择方式和发送行为。</p>
  </>;
}

function resourceVersion(source: Resource, options: ResourceOption[]) {
  const current = options.find(({ resource }) => resource.type === source.type && resource.target === source.target);
  if (!current || same(current.resource, source)) { return { current, option: current }; }
  const option = ["skill", "mcp"].includes(source.type)
    ? { ...current, resource: source, name: current.name.replace(/v\d+$/, `v${source.revision}`) } : undefined;
  return { current, option };
}

function removeResource(draft: PluginManifest, id: string) {
  const resources = { ...draft.resources };
  delete resources[id];
  return { ...draft, resources, commands: draft.commands.filter((item) => item.resource !== id) };
}

interface ResourceProps extends Pick<EditorProps, "draft" | "update" | "preview"> {
  id: string;
  source: Resource;
  current?: ResourceOption;
  option?: ResourceOption;
}

function ResourceActions({ draft, update, id, current, option, source }: ResourceProps) {
  if (!update) { return null; }
  const upgrade = current && current !== option ? current.resource : undefined;
  return <>
    {upgrade && <button type="button" onClick={() => update({
      ...draft, resources: { ...draft.resources, [id]: upgrade },
    })}>更新至 v{upgrade.revision}</button>}
    <button type="button" disabled={!option} onClick={() =>
      update({ ...draft, commands: [...draft.commands, commandFor(id, option!)] })}>＋ 命令</button>
    <button type="button" aria-label={`移除资源 ${option?.name ?? source.target}`}
      onClick={() => update(removeResource(draft, id))}>移除</button>
  </>;
}

function ResourceRow(props: ResourceProps) {
  const { draft, id, source, option, preview } = props;
  const open = preview?.(source);
  const commands = draft.commands.filter((command) => command.resource === id);
  return <article className={styles.resource}>
    <header>
      <strong>{option?.name ?? `${source.target} · ${source.type}`}</strong>
      {open && <button type="button" onClick={open} aria-label={`查看详情 ${option?.name ?? source.target}`}>查看详情</button>}
      <ResourceActions {...props}/>
    </header>
    {commands.map((command) => <CommandRow key={command.id} resource={props} command={command}/>)}
    {!commands.length && <p className={styles.hint}>仅作为资源，不在输入框展示。</p>}
  </article>;
}

export function ResourceEditor({ draft, options, update, createMcp, preview }: EditorProps) {
  const resources = Object.entries(draft.resources);
  return <section className={styles.resourceSection} aria-label="资源与命令">
    {update && <AddResources draft={draft} update={update} options={options} createMcp={createMcp}/>}
    {!!resources.length && <h3>{update ? "已添加" : "资源与命令"} · {resources.length}</h3>}
    {resources.map(([id, source]) => (
      <ResourceRow key={id} id={id} draft={draft} source={source} update={update} preview={preview}
        {...resourceVersion(source, options)}/>
    ))}
  </section>;
}

function CommandRow({ resource, command }: { resource: ResourceProps; command: Command }) {
  const { draft, option, update } = resource;
  const summary = <span className={styles.overview}>
    <span>{command.name || "未命名命令"}</span>
    <small>{selection[command.select]}{command.select !== "action" && ` · ${submission[command.submit]}`}</small>
  </span>;
  if (!update || !option) { return <div>{summary}</div>; }
  return <details>
    <summary>{summary}</summary>
    <CommandEditor command={command} option={option}
      change={(next) => update({ ...draft, commands: draft.commands.map((c) => c.id === command.id ? next : c) })}
      remove={() => update({ ...draft, commands: draft.commands.filter((c) => c.id !== command.id) })}/>
  </details>;
}

interface CommandProps {
  command: Command;
  option: ResourceOption;
  change(item: Command): void;
  remove(): void;
}

function CommandFields({ command, change }: CommandProps) {
  const [aliases, setAliases] = useState(command.aliases?.join(", ") ?? "");
  return <>
    <div className={styles.row}>
      <label>命令名称<input value={command.name} maxLength={160} onChange={(e) => change({ ...command, name: e.target.value })}/></label>
      <label>搜索别名<input value={aliases} placeholder="用逗号分隔" onChange={(e) => {
        setAliases(e.target.value);
        change({ ...command, aliases: e.target.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean) });
      }}/></label>
    </div>
    <label>命令说明<input value={command.description ?? ""} maxLength={500} placeholder="在候选菜单中展示"
      onChange={(e) => change({ ...command, description: e.target.value })}/></label>
  </>;
}

function changeMode(command: Command, template: Command, value: string): Command {
  const common = {
    id: command.id, name: command.name, resource: command.resource!,
    aliases: command.aliases, description: command.description,
    ...(command.select !== "action" && command.instanceMode ? { instanceMode: command.instanceMode } : {}),
  };
  return value === "reference" ? { ...common, select: "reference", submit: "text" } : { ...template, ...common };
}

function CommandMode({ command, option, change }: CommandProps) {
  const template = commandFor(command.resource!, option, command.id);
  return <div className={styles.row}>
    <label>选中时
      <select value={command.select} onChange={(e) => change(changeMode(command, template, e.target.value))}>
        <option value={template.select}>{selection[template.select]}</option>
        {template.select !== "reference" && <option value="reference">插入名称引用</option>}
      </select>
    </label>
    <SubmitMode command={command} template={template} change={change}/>
  </div>;
}

function SubmitMode({ command, template, change }: Pick<CommandProps, "command" | "change"> & { template: Command }) {
  if (command.select === "action") { return null; }
  return <label>发送时
    <select value={command.submit} onChange={(e) => change({ ...command, submit: e.target.value } as Command)}>
      {template.select === command.select && template.submit !== "text" &&
        <option value={template.submit}>{submission[template.submit]}</option>}
      <option value="text">{submission.text}</option>
    </select>
  </label>;
}

function CommandEditor(props: CommandProps) {
  const { command, change, remove } = props;
  return <div className={styles.command}>
    <CommandFields {...props}/>
    <CommandMode {...props}/>
    <div className={styles.row}>
      {command.select === "picker" && <label className={styles.check}>
        <input type="checkbox" checked={command.editable ?? false}
          onChange={(e) => change({ ...command, editable: e.target.checked })}/>允许点击引用重新选择
      </label>}
      {command.select !== "action" && <label className={styles.check}>
        <input type="checkbox" checked={command.instanceMode === "single"}
          onChange={(e) => change({ ...command, instanceMode: e.target.checked ? "single" : "multiple" })}/>
        再次选择时复用已有引用
      </label>}
      <button type="button" onClick={remove}>移除命令</button>
    </div>
  </div>;
}
