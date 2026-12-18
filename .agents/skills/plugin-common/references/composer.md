# 直接接入输入框

## 检查目标项目

若已复制核心目录，确认其导入的主题变量文件（如 `src/theme/tokens.css`）可以解析。宿主需要 React、React DOM、`@tiptap/core`、`@tiptap/pm`、`@tiptap/react`、`@tiptap/starter-kit`、`zod` 和 CSS Modules。核对源项目与目标项目的依赖和锁文件，保持各 Tiptap 包版本一致。

当前实现使用 React 19 的 ref 属性和 `useEffectEvent`。迁到早期版本时核对这两处兼容性。浏览器端还依赖 `crypto.randomUUID`、`structuredClone`、AbortSignal 和原生 dialog。检查主题变量能否覆盖 Portal 所在的 DOM。

## 最小闭环

下例按 `src/CustomerChat.tsx` 放置。若目标模块叫 `plugin-common`，将 `./features/plugin-command` 换为实际导出路径。已有聊天页时只取需要的部分，把客户数据和组件换成实际业务实现。`accept` 由宿主提供，收到请求和 UI 快照后交给已有发送流程。

```tsx
import { useMemo, useState } from "react";
import {
  CommandCatalog, CommandComposer, toCommandRequest,
  type CommandComposerProps, type CommandDraft, type PickerProps,
  type PluginBindings, type PluginManifest, type SubmissionPart,
} from "./features/plugin-command";

const customers = [
  { label: "客户甲", value: "C01" },
  { label: "客户乙", value: "C02" },
];

function CustomerPicker({ initial, confirm, cancel }: PickerProps) {
  const [id, setId] = useState(typeof initial === "string" ? initial : "");
  const choice = customers.find((item) => item.value === id);
  return (
    <div>
      {customers.map((item) => (
        <button type="button" key={item.value} aria-pressed={id === item.value}
          onClick={() => setId(item.value)}>{item.label}</button>
      ))}
      <button type="button" onClick={cancel}>Cancel</button>
      <button type="button" disabled={!choice}
        onClick={() => { if (choice) { confirm(choice); } }}>Confirm</button>
    </div>
  );
}

const customerPlugin = {
  manifest: {
    id: "customers", revision: 1, name: "Customer tools",
    resources: { directory: { type: "local", target: "customers" } },
    commands: [{
      id: "pick", resource: "directory", name: "Customer list", aliases: ["客户"],
      select: "picker", editable: true, submit: "text",
    }],
  },
  bindings: {
    pick: {
      Picker: CustomerPicker,
      pickerPresentation: {
        mode: "popover",
        width: "min(90vw, 75rem)",
        placement: ({ above, below }) => above < 360 && below > above ? "below" : "above",
      },
      validate: (id, label) => customers.some((item) => item.value === id && item.label === label),
      referenceClassName: "customer-reference",
      ReferenceContent: ({ label }) => <strong>{label}</strong>,
      formatText: (id) => `[customer:${id}]`,
    },
  },
} satisfies { manifest: PluginManifest; bindings: PluginBindings };

type Request = { message: string; submissionId?: string; parts?: SubmissionPart[] };
type Accept = (request: Request, draft: CommandDraft) => Promise<void>;

export function CustomerChat({ sessionId, accept }: { sessionId: string; accept: Accept }) {
  const catalog = useMemo(() => new CommandCatalog({ internal: [customerPlugin] }), []);
  const onSend: CommandComposerProps["onSend"] = (submission, draft) =>
    accept({ message: submission.text, ...toCommandRequest(catalog, submission) }, draft);
  return <CommandComposer key={sessionId} catalog={catalog} onSend={onSend}/>;
}
```

验证时输入 `@Customer list`，选择客户甲并确认。点击引用后客户甲应保持选中。改选客户乙后只剩一条引用，原 `refId` 不变。单发时正文为 `[customer:C02]`，`toCommandRequest` 返回 `undefined`。请求不含 JSX、客户名称或整份草稿。

## 注册与输入框交互

- 宿主内置命令放进 `new CommandCatalog({ internal: [...] })`，可从 `/` 和 `@` 找到。只在 `@` 和 `+` 下出现的外部插件可在 React effect 中 `return catalog.register(manifest, bindings)`，让卸载函数执行注销。两种入口不要用同一 ID 重复注册。替换外部版本时递增 `revision`，已装入的内置 ID 受保护。
- 保持目录、清单和绑定身份稳定。聊天页每次渲染都新建目录会重置编辑会话。用 `key={sessionId}` 隔离草稿，切换权限范围时重新创建对应目录。
- `+` 默认展开全部工具，`showToolSearch` 可恢复独立搜索框。输入 `@` 直接搜索，`/` 限定内部命令。单空格可继续匹配多词名称，无结果隐藏菜单。`menuPlacement` 只管命令菜单。
- 每条选择器命令独立配置 `pickerPresentation`。省略或 `{ mode: "dialog" }` 为居中弹窗。浮层使用 `mode: "popover"`，窄屏仍是浮层。
- 插件自带关闭按钮时，在 `pickerPresentation` 里加 `showCloseButton: false`。自带整行标题与操作区时用 `showHeader: false`，同时隐藏内置 ×。省略两项时默认显示。确认模式调用 `cancel()` 或 `confirm(result)`，实时模式调用 `close()`。内部控件可用 `event.preventDefault()` 优先处理 Esc。
- 两种模式都可省略 `width`，由内容撑开。指定外框宽度可传数字（px）或 CSS 字符串。浮层跟随输入框可传 `width: "var(--picker-anchor-width)"`。核心只保留视口边距，旧版 `pickerSize: "wide"` 的优先级低于显式宽度。
- 浮层 `placement` 可传 `"above"`、`"below"`（首选侧不足 180px 时选空间更大的一侧）或 `"auto"`（始终选更大的一侧）。要自己决定时，传同步纯函数，参数 `above`、`below` 为扣除边距和间隙后的可用高度（px）。返回的方向不会再自动翻转。固定上方可写 `placement: () => "above"`。滚动和尺寸变化时会再次计算。
- 业务负责内部布局、可滚动区域和 `signal` 取消。嵌套下拉优先放在选择器内或使用同一 React 树下的 Portal，避免宿主捕获阶段强制聚焦编辑器。
- `ReferenceContent` 可读取 `label`、`value`、`surface`、`selected`、`invalid`。只渲染行内内容。点击重选、退格整块删除和撤销由核心管理。实际复制和发送文本由 `formatText` 决定。希望逐字编辑时用普通正文。

## 勾选时实时同步

需要立即增删引用并保持弹窗打开时，先核对已复制的核心是否导出 `LivePickerProps`。沿用上例的清单、`editable: true`、`validate` 和发送配置。在绑定中加入 `pickerInteraction: "live"`，将 `Picker` 换成下方组件。`pickerPresentation` 仍可独立配置。

```tsx
import type { LivePickerProps } from "./features/plugin-command";

function LiveCustomerPicker({ choices, syncChoices, close }: LivePickerProps) {
  function toggle(item: typeof customers[number]) {
    const rest = choices.filter(({ key }) => key !== item.value);
    const next = rest.length < choices.length ? rest : [...choices, { ...item, key: item.value }];
    syncChoices(next, { suffix: " " });
  }

  return <div>
    {customers.map((item) => <label key={item.value}>
      <input type="checkbox" checked={choices.some(({ key }) => key === item.value)}
        onChange={() => toggle(item)}/>{item.label}
    </label>)}
    <button type="button" onClick={() => syncChoices([])}>Clear</button>
    <button type="button" onClick={close}>Save</button>
  </div>;
}
```

- `choices` 是同组当前选择。点击标签重开时用它回显，避免每次挂载都把选中列表初始化为空。`syncChoices` 接收完整列表，`key` 在组内唯一且稳定，筛选时保留其他页的已选项。
- `syncChoices(next, { suffix: " " })` 在每个新增标签后插入一个可单独删除的普通空格，空格在标签的自定义样式外。也可以传 `", "` 或 `"\n"`。省略第二个参数时不追加内容，已有标签不会重复追加。取消勾选会清理该项自动追加且未修改的后缀，保留用户输入。保存完整草稿时保留 `suffixOf`，恢复后仍能按项清理。
- 每次从菜单打开建立独立分组，清空只影响本组。若多个选项应合并为一个标签，把所有 ID 放进同一项的 `value`，保留固定 `key`，同时调整 `validate` 和提交处理器。
- 保存按钮调用 `close()` 即可，Esc 和点击外部也会保留修改。需要显式取消时可在打开时记录 `const [original] = useState(choices)`，取消时先 `syncChoices(original)` 再关闭。不要在选择器中调用编辑器插入方法。保留草稿快照里的 `live` 信息，用于恢复分组。

## 发送与草稿

- `onSend` 收到的 `submission.text` 是正文。纯文本命令的 `toCommandRequest` 结果为 `undefined`。包含 `reference` 或 `intent` 时结果带 `submissionId` 和有序 `parts`，不要只取正文。只有 `formatText` 引用可以在没有非空正文时单发。
- `submit: "prepare"` 时去掉 `formatText`，保留选择器和校验。例如把上例 `pick` 的提交方式改为 `"prepare"`，在同一个绑定里使用下面的处理器。此时需同时输入问题。

```ts
import type { CommandBinding } from "./features/plugin-command";

export const prepareSubmit: NonNullable<CommandBinding["prepareSubmit"]> = ({ value, signal }) => {
  signal.throwIfAborted();
  if (typeof value !== "string") { return { kind: "error", message: "Select a customer." }; }
  return { kind: "intent", args: { customerId: value } };
};
```

准备函数还可返回 `{ kind: "text", text }`。只在准备阶段做参数转换或可取消的查询，异步请求传入 `signal`。默认只读当前引用值，宿主通过 `allowDraft` 授权后才有其他段落的脱敏视图。

## 核心组件的其他入口

自定义输入框的上下区域、工具栏两端或多插件状态时，参见[插槽与状态栏](slots.md)。

| 目的 | 用法 |
| --- | --- |
| 更新插件状态 | `ref.current?.setStatus(key, { label: "Reading", value: 2 })`。绑定需要声明 `status`。传 `null` 仅清理展示 |
| 插入和更新 | `const ref = useRef<ComposerApi>(null)`，将 `ref` 传给 `CommandComposer`。`insertText(text)` 在选区末尾插入。`insertReference(key, choice)` 可替换选区 |
| 外部按钮触发 | `<button type="button" onClick={() => ref.current?.invokeCommand({ pluginId: "customers", commandId: "pick", revision: 1 })}>选择客户</button>`。按 `select` 打开选择器、插入引用或直接执行动作。引用在选区末尾插入，原文保留 |
| 重开已有选择 | `ref.current?.editReference(refId)`。用当前草稿中目标引用的 `refId`。需要 `editable: true`。确认模式回传 `initial`，实时模式恢复同组 `choices`。再次 `invokeCommand` 会开启一组新选择 |
| 一次插入多项 | `ref.current?.insertReferences({ pluginId: "customers", commandId: "pick", revision: 1 }, choices)`，整批校验后写入选区末尾，保留原选中文字 |
| 精确修改或删除 | `updateReference(refId, choice)` 用于可重选项，`removeReference(refId)` 删除对应实例。同一命令重复插入时每项有独立的 `refId` |
| 获取和恢复 | `getDraft()` 读取完整快照，`restoreDraft(draft)` 覆盖当前草稿。仅有标签或纯文本无法还原引用身份 |
| 只读展示 | `<CommandMessageContent catalog={catalog} draft={draft} text={text}/>`。同版本绑定可复用样式，缺少绑定时显示原标签 |

`invokeCommand` 和 `editReference` 同步返回是否受理。`true` 代表动作已启动、弹窗已打开或引用已插入。命令失效、引用不可编辑、输入框未就绪、禁用或正忙时会返回 `false`。两者都不会发送消息。
