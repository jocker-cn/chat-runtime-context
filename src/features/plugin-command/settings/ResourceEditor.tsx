import { useState } from "react";
import base from "../../ai-config/ui/DefinitionManager.module.css";
import { createId, type Command, type PluginManifest } from "../contract";
import { commandFor, type ResourceOption } from "../plugins/providers";
import styles from "./PluginSettings.module.css";

const selection = { reference: "插入引用", picker: "打开选择器", action: "立即执行" };
const submission = { text: "仅发送可见文字", reference: "发送版本化引用", prepare: "发送前生成参数" };

export function ResourceEditor({ draft, options, editable, update }: {
  draft: PluginManifest;
  options: ResourceOption[];
  editable: boolean;
  update(value: PluginManifest): void;
}) {
  const [resource, setResource] = useState(0);
  const { resources, commands } = draft;
  function add(option: ResourceOption) {
    const id = createId();
    update({ ...draft, resources: { ...resources, [id]: option.resource }, commands: [...commands, commandFor(id, option)] });
  }
  function remove(id: string) {
    const next = { ...resources };
    delete next[id];
    update({ ...draft, resources: next, commands: commands.filter((item) => item.resource !== id) });
  }
  return (
    <section className={base.section} aria-label="资源与命令">
      <h3>资源与命令</h3>
      {editable && <>
        <p className={base.hint}>添加资源时会生成一个命令。可以为同一资源添加多个命令，也可以仅保留资源。</p>
        <div className={styles.row}>
          <select aria-label="选择资源" value={resource} onChange={(e) => setResource(Number(e.target.value))}>
            {options.map((item, index) => <option key={index} value={index}>{item.name}</option>)}
          </select>
          <button type="button" disabled={!options[resource]} onClick={() => add(options[resource]!)}>添加资源</button>
        </div>
      </>}
      {Object.entries(resources).map(([id, source]) => {
        const option = options.find(({ resource: item }) =>
          item.type === source.type && item.target === source.target && item.revision === source.revision);
        return (
          <article className={styles.resource} key={id}>
            <header>
              <strong>{option?.name ?? `${source.target} · ${source.type}`}</strong>
              {editable && <>
                <button type="button" disabled={!option} onClick={() =>
                  update({ ...draft, commands: [...commands, commandFor(id, option!)] })}>＋ 命令</button>
                <button type="button" aria-label={`移除资源 ${option?.name ?? source.target}`} onClick={() => remove(id)}>移除</button>
              </>}
            </header>
            {commands.filter((command) => command.resource === id).map((command) =>
              editable && option ? (
                <CommandEditor key={command.id} command={command} option={option}
                  change={(next) => update({ ...draft, commands: commands.map((c) => c.id === command.id ? next : c) })}
                  remove={() => update({ ...draft, commands: commands.filter((c) => c.id !== command.id) })}/>
              ) : (
                <div className={styles.overview} key={command.id}>
                  <span>{command.name}</span>
                  <small>{selection[command.select]}{command.select !== "action" && ` · ${submission[command.submit]}`}</small>
                </div>
              ))}
            {!commands.some((item) => item.resource === id) && <p className={base.hint}>仅作为资源，不在输入框展示。</p>}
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
