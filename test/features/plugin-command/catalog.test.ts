import { describe, expect, it, vi } from "vitest";
import { CommandCatalog } from "../../../src/features/plugin-command/catalog";
import type {
  CommandDraft, CommandReference, PluginManifest, Prepared, StatusPresentation,
} from "../../../src/features/plugin-command/contract";
import { prepareSubmission } from "../../../src/features/plugin-command/submission";
import { stockCommands } from "../../../src/features/stocks/commands";
import { groups, toggleCondition } from "../../../src/features/stocks/commands/conditions";
import { fundBinding, research } from "../../../src/chat/demo/extension-poc/plugins/research";

const compact: PluginManifest = {
  id: "host", revision: 1, name: "内部", resources: {},
  commands: [{ id: "compact", name: "紧凑模式", select: "action" }],
};
const signal = new AbortController().signal;
const risk = { kind: "ref" as const, refId: "r1", pluginId: "research", revision: 7, commandId: "check", label: "风险检查", value: null };
const funds = { kind: "ref" as const, refId: "r2", pluginId: "research", revision: 7, commandId: "screen",
  label: "基金 B、基金 C", value: { ids: ["F02", "F03"] } };
const text = { kind: "text" as const, text: " 比较 " };

describe("Plugin registration", () => {
  it("separates host-only commands and matches aliases, plugin names and duplicate command names", () => {
    const catalog = new CommandCatalog({ internal: [{ manifest: compact, bindings: { compact: { run() {} } } }] });
    catalog.register(research, { screen: fundBinding });
    catalog.register({ ...research, id: "other", name: "另一家", commands: [research.commands[0]!] });
    expect(catalog.search({ trigger: "/" }).map((x) => x.commandId)).toEqual(["compact"]);
    expect(catalog.search({ trigger: "@" }).map((x) => x.commandId)).toEqual(["check", "screen", "ask", "check", "compact"]);
    expect(catalog.search({ trigger: "@", query: "投研助手" })).toHaveLength(3);
    expect(catalog.search({ trigger: "@", query: "FUND" })[0]?.commandId).toBe("screen");
    expect(catalog.search({ trigger: "@", query: "风险检查" }).map((x) => x.pluginId)).toEqual(["research", "other"]);
    expect(() => catalog.register({ ...research, id: "host", revision: 99 }, { screen: fundBinding })).toThrow(/reserved/);
    expect(() => catalog.register({ ...research, id: "fake", internal: true } as PluginManifest, { screen: fundBinding })).toThrow();
  });

  it("keeps rendering and placement on supported bindings only", () => {
    const catalog = new CommandCatalog();
    expect(() => catalog.register(research, { screen: fundBinding, check: {
      pickerPresentation: { mode: "dialog" },
    } })).toThrow(/Only picker commands/);
    expect(() => catalog.register(research, { screen: {
      ...fundBinding, pickerPresentation: { mode: "popover", placement: "left" as "above" },
    } })).toThrow(/Invalid picker presentation/);
    expect(() => catalog.register(research, { screen: {
      ...fundBinding, pickerPresentation: { mode: "dialog", dismissMode: "never" as "manual" },
    } })).toThrow(/Invalid picker dismiss mode/);
    for (const flag of ["showHeader", "showCloseButton", "unstyled"]) {
      expect(() => catalog.register(research, { screen: {
        ...fundBinding, pickerPresentation: { mode: "dialog", [flag]: "false" },
      } })).toThrow(new RegExp(`Invalid picker ${flag}`));
    }
    for (const [field, value] of [["className", 42], ["style", "color:red"], ["style", []], ["style", null]] as const) {
      expect(() => catalog.register(research, { screen: {
        ...fundBinding, pickerPresentation: { mode: "dialog", [field]: value },
      } })).toThrow(new RegExp(`Invalid picker ${field}`));
    }
    for (const width of [-1, Infinity, "  "]) {
      expect(() => catalog.register(research, { screen: {
        ...fundBinding, pickerPresentation: { mode: "dialog", width },
      } })).toThrow(/Invalid picker width/);
    }
    expect(() => catalog.register(research, { screen: {
      ...fundBinding, pickerInteraction: "unknown" as "live",
    } })).toThrow(/Invalid picker interaction/);
    expect(() => catalog.register(research, { screen: fundBinding, check: {
      pickerInteraction: "confirm",
    } })).toThrow(/Only picker commands/);
    const liveText = { ...research, commands: [
      { id: "screen", name: "Select", resource: "funds", select: "picker", submit: "text" } as const,
    ] };
    expect(() => catalog.register(liveText, { screen: {
      pickerInteraction: "live", Picker: () => null, validate: undefined!,
    } })).toThrow(/validator is missing/);
    expect(() => catalog.register(compact, { compact: {
      run() {}, ReferenceContent: () => null,
    } })).toThrow(/Actions do not insert/);
    expect(catalog.search({ trigger: "@" })).toEqual([]);
  });

  it("validates status configuration before a command becomes available", () => {
    const catalog = new CommandCatalog();
    for (const status of [{ layout: "column" }, { width: 0 }, { width: " " }, { onDismiss: true }]) {
      expect(() => catalog.register(compact, { compact: { run() {}, status: status as StatusPresentation } })).toThrow(/Invalid status/);
    }
    expect(catalog.search({ trigger: "@" })).toEqual([]);
  });

  it("rejects invalid manifests and bindings atomically, keeping a newer registration after stale cleanup", () => {
    const catalog = new CommandCatalog();
    const original = structuredClone(research);
    const old = catalog.register(original, { screen: fundBinding });
    original.commands[0]!.name = "不能被改名";
    const next = { ...research, revision: 8 };
    expect(() => catalog.register({ ...next, resources: {} }, { screen: fundBinding })).toThrow(/does not exist/);
    expect(() => catalog.register({ ...next, commands: [...next.commands, next.commands[0]!] }, { screen: fundBinding })).toThrow(/Duplicate/);
    expect(() => catalog.register(next)).toThrow(/picker/);
    expect(() => catalog.register(next, { screen: { ...fundBinding, prepareSubmit: undefined } })).toThrow(/submission handler/);
    expect(() => catalog.register(compact)).toThrow(/action handler/);
    expect(() => catalog.register({ ...compact, commands: [
      { ...compact.commands[0], submit: "text" },
    ] } as PluginManifest, { compact: { run() {} } })).toThrow();
    expect(() => catalog.register({ ...next, commands: [
      { ...research.commands[1], submit: "reference" },
    ] } as PluginManifest, { screen: fundBinding })).toThrow();
    expect(catalog.require(risk).command.name).toBe("风险检查");
    const unregister = catalog.register(next, { screen: fundBinding });
    old();
    expect(catalog.find(risk)).toBeUndefined();
    expect(catalog.require({ ...risk, revision: 8 }).command.name).toBe("风险检查");
    unregister();
    expect(catalog.search({ trigger: "@" })).toEqual([]);
  });
});

describe("prepareSubmission", () => {
  it("resolves references in order, once per instance, without exposing editable values to other plugins", async () => {
    const catalog = new CommandCatalog({ allowDraft: () => true });
    const prepare = vi.fn(fundBinding.prepareSubmit!);
    catalog.register(research, { screen: { ...fundBinding, prepareSubmit: prepare } });
    const draft: CommandDraft = [risk, text, funds, { kind: "text", text: "\n与" }, { ...funds, refId: "r3" }];
    const submission = await prepareSubmission(catalog, draft, signal, "s-42");
    expect(submission).toEqual({
      submissionId: "s-42", text: "[风险检查] 比较 [基金 B、基金 C]\n与[基金 B、基金 C]",
      parts: [
        { kind: "reference", refId: "r1", pluginId: "research", commandId: "check", revision: 7 }, text,
        { kind: "intent", refId: "r2", pluginId: "research", commandId: "screen", revision: 7, args: { fundIds: ["F02", "F03"] } },
        { kind: "text", text: "\n与" },
        { kind: "intent", refId: "r3", pluginId: "research", commandId: "screen", revision: 7, args: { fundIds: ["F02", "F03"] } },
      ],
    });
    expect(prepare.mock.calls.map(([input]) => input.refId)).toEqual(["r2", "r3"]);
    expect(prepare.mock.calls[0]![0].draft?.[2]).toEqual({ kind: "ref", refId: "r2", label: funds.label });
    expect(prepare.mock.calls[0]![0].value).not.toBe(funds.value);
    expect(prepare.mock.calls[0]![0].signal).toBe(signal);
  });

  it("does not parse labels and exports only visible text in text mode", async () => {
    const catalog = new CommandCatalog();
    catalog.register({ ...research, commands: [
      { id: "screen", name: "基金筛选", select: "picker", submit: "text", resource: "funds" },
    ] }, { screen: { ...fundBinding, prepareSubmit: undefined } });
    const result = await prepareSubmission(catalog, [funds, { kind: "text", text: " @风险检查" }], signal);
    expect(result.parts).toEqual([{ kind: "text", text: "基金 B、基金 C @风险检查" }]);
    expect(JSON.stringify(result)).not.toMatch(/research|F02|refId/);
    await expect(prepareSubmission(catalog, [funds], signal)).rejects.toThrow(/question/);
  });

  it("validates every reference before callbacks, and rejects duplicates, stale targets and mutually exclusive agents", async () => {
    const catalog = new CommandCatalog();
    const prepare = vi.fn(fundBinding.prepareSubmit!);
    catalog.register(research, { screen: { ...fundBinding, prepareSubmit: prepare } });
    const agent = { ...risk, commandId: "ask", label: "投研分析师" };
    for (const bad of [
      [funds, funds], [funds, { ...risk, revision: 6 }], [funds, { ...risk, label: "不同名称" }],
      [funds, { ...funds, refId: "r3", value: { ids: ["missing"] } }], [funds, agent, { ...agent, refId: "r4" }],
    ]) {
      await expect(prepareSubmission(catalog, [text, ...bad], signal)).rejects.toThrow();
    }
    expect(prepare).not.toHaveBeenCalled();
  });

  it("aborts on revocation during preparation and keeps other draft values private by default", async () => {
    let enabled = true;
    const catalog = new CommandCatalog({ available: () => enabled });
    catalog.register(research, { screen: { ...fundBinding, prepareSubmit: async ({ draft }) => {
      expect(draft).toBeUndefined();
      enabled = false;
      return { kind: "text", text: "prepared" };
    } } });
    await expect(prepareSubmission(catalog, [text, risk, funds], signal)).rejects.toMatchObject({ refId: risk.refId });
    expect(catalog.search({ trigger: "@" })).toEqual([]);
  });

  it("accepts new resource types and blocks invalid plugin output", async () => {
    const results: Prepared[] = [{ kind: "text", text: "2026" }, { kind: "error", message: "请重选" },
      { kind: "intent", args: { ids: [NaN] } }, { kind: "intent", args: { nested: undefined } } as unknown as Prepared];
    const catalog = new CommandCatalog();
    catalog.register({
      id: "custom", revision: 1, name: "日期", resources: { date: { type: "calendar.year", target: "year" } },
      commands: [{ id: "now", name: "本年", resource: "date", select: "reference", submit: "prepare" }],
    }, { now: { prepareSubmit({ value }) { expect(value).toBeNull(); return results.shift()!; } } });
    const ref: CommandReference = { ...risk, pluginId: "custom", revision: 1, commandId: "now", label: "本年" };
    const draft: CommandDraft = [text, { ...ref, kind: "ref" }];
    expect((await prepareSubmission(catalog, draft, signal)).parts).toEqual([{ kind: "text", text: " 比较 2026" }]);
    for (let i = 0; i < 3; i++) await expect(prepareSubmission(catalog, draft, signal)).rejects.toMatchObject({ refId: "r1" });
  });
});

describe("built-in stocks", () => {
  it("keeps symbol identifiers as text, including in mixed submissions, and rejects mismatched labels", async () => {
    const catalog = new CommandCatalog({ internal: [stockCommands] });
    catalog.register(research, { screen: fundBinding });
    expect(catalog.search({ trigger: "/", query: "选股" }).map((entry) => entry.command.name)).toEqual(["Stock Screener"]);
    expect(catalog.search({ trigger: "@", query: "股票列表" }).map((entry) => entry.command.name)).toEqual(["Stock list"]);
    const stock = { kind: "ref" as const, pluginId: "stocks", commandId: "list", revision: 1, refId: "s1",
      value: "000001", label: "[平安银行....000001]" };
    const marker = "[stock:000001]";
    expect((await prepareSubmission(catalog, [stock], signal)).text).toBe(marker);
    const mixed = await prepareSubmission(catalog, [risk, text, stock], signal);
    expect(mixed.parts).toEqual([
      { kind: "reference", pluginId: "research", commandId: "check", revision: 7, refId: "r1" },
      { kind: "text", text: text.text + marker },
    ]);
    for (const value of ["600519", "123456", "1", "000001]extra", 1]) {
      await expect(prepareSubmission(catalog, [{ ...stock, value }], signal)).rejects.toMatchObject({ refId: "s1" });
    }
  });

  it("makes every indicator reversible and preserves handwritten clauses while changing ranges", () => {
    const manual = "沪深A股；非ST";
    for (const group of groups) {
      for (const item of group.indicators) {
        for (const { text } of item.options) {
          const query = toggleCondition(manual, item, text);
          expect(query).toBe(`${manual}，${text}`);
          expect(toggleCondition(query, item, text)).toBe(manual);
          if (item.exclusive) expect(toggleCondition(query, item, item.options[0]!.text)).toBe(
            text === item.options[0]!.text ? manual : `${manual}，${item.options[0]!.text}`);
        }
      }
    }
  });
});
