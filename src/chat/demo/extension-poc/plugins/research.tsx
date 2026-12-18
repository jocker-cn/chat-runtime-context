import { useState } from "react";
import type { CommandBinding, Json, LivePickerProps, PluginManifest } from "../../../../features/plugin-command";
import styles from "../../../../features/plugin-management/plugins/Pickers.module.css";

export const research: PluginManifest = {
  id: "research", name: "投研助手", revision: 7, icon: "研", description: "检查风险、对比示例基金或咨询投研分析师。",
  resources: {
    risk: { type: "skill", target: "risk-check", revision: 3 },
    funds: { type: "fund.directory", target: "fund-catalog" },
    quotes: { type: "mcp", target: "quote-service" },
    analyst: { type: "agent", target: "research-analyst", revision: 2 },
  },
  commands: [
    { id: "check", name: "风险检查", description: "按风险清单检查问题", aliases: ["risk"], icon: "✓",
      resource: "risk", select: "reference", submit: "reference" },
    { id: "screen", name: "基金筛选", description: "选择一只或多只示例基金", aliases: ["fund"], icon: "筛",
      resource: "funds", select: "picker", editable: true, submit: "prepare" },
    { id: "ask", name: "投研分析师", description: "使用投研分析视角回答", aliases: ["analyst"], icon: "研",
      resource: "analyst", select: "reference", submit: "reference", exclusiveGroup: "agent" },
  ],
};

const funds = [
  { id: "F01", name: "基金 A", category: "指数型" },
  { id: "F02", name: "基金 B", category: "债券型" },
  { id: "F03", name: "基金 C", category: "混合型" },
];

function isSelection(value: Readonly<Json> | undefined): value is { ids: string[] } {
  return !!value && typeof value === "object" && "ids" in value && Object.keys(value).length === 1
    && Array.isArray(value.ids) && value.ids.length > 0 && new Set(value.ids).size === value.ids.length
    && value.ids.every((id) => funds.some((fund) => fund.id === id));
}

function FundPicker({ choices, syncChoices, close }: LivePickerProps) {
  const [original] = useState(choices);
  const [filter, setFilter] = useState("");
  const value = choices[0]?.value;
  const ids = isSelection(value) ? value.ids : [];
  const visible = funds.filter(({ name, category, id }) =>
    `${name} ${category} ${id}`.toLowerCase().includes(filter.trim().toLowerCase()));

  function select(next: string[]) {
    const label = next.map((id) => funds.find((fund) => fund.id === id)!.name).join("、");
    syncChoices(next.length ? [{ key: original[0]?.key ?? "funds", label, value: { ids: next } }] : []);
  }

  function cancel() {
    syncChoices(original);
    close();
  }

  return (
    <div className={styles.picker}>
      <input type="search" aria-label="搜索基金" placeholder="搜索示例基金、类型或代码"
        value={filter} onChange={(e) => setFilter(e.target.value)}/>
      <div role="group" aria-label="示例基金">
        {visible.map(({ id, name, category }) => (
          <label key={id}>
            <input type="checkbox" checked={ids.includes(id)}
              onChange={(e) => select(e.target.checked ? [...ids, id] : ids.filter((item) => item !== id))}/>
            <span>{name}</span><small>{category} · {id}</small>
          </label>
        ))}
        {!visible.length && <p role="status">没有匹配的基金</p>}
      </div>
      <footer>
        <small>已选 {ids.length} 只</small>
        <button type="button" onClick={cancel}>取消</button>
        <button type="button" disabled={!ids.length && !original.length} onClick={close}>{original.length ? "更新选择" : "加入输入框"}</button>
      </footer>
    </div>
  );
}

export const fundBinding = {
  pickerInteraction: "live",
  Picker: FundPicker,
  pickerPresentation: { mode: "popover", placement: "auto", width: 440 },
  validate: isSelection,
  prepareSubmit({ value }) {
    if (!isSelection(value)) { return { kind: "error", message: "Some funds are unavailable. Select again." }; }
    return { kind: "intent", args: { fundIds: [...value.ids] } };
  },
} satisfies CommandBinding;
