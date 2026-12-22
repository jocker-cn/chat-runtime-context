# 直接接入输入框

## 检查目标项目

核心没有外部主题文件依赖。宿主需要 React、React DOM、`@tiptap/core`、`@tiptap/pm`、`@tiptap/react`、`@tiptap/starter-kit`、`zod` 和 CSS Modules。核对源项目与目标项目的依赖和锁文件，保持各 Tiptap 包版本一致。

当前实现使用 React 19 的 ref 属性和 `useEffectEvent`。迁到早期版本时核对这两处兼容性。浏览器端还依赖 `crypto.randomUUID`、`structuredClone`、AbortSignal 和原生 dialog。检查主题变量能否覆盖 Portal 所在的 DOM。

<a id="host-styles"></a>

## 首次迁移公司样式

已有定制项目请按[独立迁移清单](v1-migration.md)移植逻辑。保留原 CSS Modules、已有 Provider 和插件自身的 UI。无需新增样式参数。浮层尺寸和定位独立核对。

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

function CustomerIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="10" cy="6" r="3"/>
      <path d="M3 18a7 7 0 0 1 14 0"/>
    </svg>
  );
}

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
      MenuIcon: CustomerIcon,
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

<a id="menu-icon"></a>

## 菜单图标

- 在本地命令绑定中传入可无参渲染的 React 组件。可直接写 `MenuIcon: CustomerIcon`，也可以用 `MenuIcon: () => <MyIcon size={18}/>` 或 `MenuIcon: () => <img src={logo} alt=""/>` 包装已有资源。保持组件定义稳定。清单里的 `icon` 仍是字符串。
- `@`、`+`、`/` 的候选项共用图标。未提供组件、组件加载中或渲染抛错时，依次使用命令 `icon`、插件 `icon`、插件名首字符。图标仅用于装饰，点击和键盘操作由菜单项处理。输入框与历史消息中的引用样式由 `ReferenceContent` 单独控制。
- 图标外观通过宿主 `composer` 样式中的 `.icon[data-menu-icon]` 调整。验证搜索、键盘选择及图标回退。

## 注册与输入框交互

- 宿主内置命令放进 `new CommandCatalog({ internal: [...] })`，可从 `/` 和 `@` 找到。只在 `@` 和 `+` 下出现的外部插件可在 React effect 中 `return catalog.register(manifest, bindings)`，让卸载函数执行注销。两种入口不要用同一 ID 重复注册。替换外部版本时递增 `revision`，已装入的内置 ID 受保护。
- 保持目录、清单和绑定身份稳定。聊天页每次渲染都新建目录会重置编辑会话。用 `key={sessionId}` 隔离草稿，切换权限范围时重新创建对应目录。
- `+` 默认展开全部工具，`showToolSearch` 可恢复独立搜索框。输入 `@` 直接搜索，`/` 限定内部命令。单空格可继续匹配多词名称，无结果隐藏菜单。`menuPlacement` 只管命令菜单。
- 每条选择器命令独立配置 `pickerPresentation`。省略或 `{ mode: "dialog" }` 为居中弹窗。浮层使用 `mode: "popover"`，窄屏仍是浮层。
- `showCloseButton: false` 单独隐藏 ×，`showHeader: false` 隐藏整行。隐藏按钮本身不会禁用外部点击或 Esc。只允许插件按钮关闭时配置 [dismissMode](#picker-dismissal)。
- 两种模式都可省略 `width`，由内容撑开。指定外框宽度可传数字（px）或 CSS 字符串。浮层跟随输入框可传 `width: "var(--picker-anchor-width)"`。核心只保留视口边距，旧版 `pickerSize: "wide"` 的优先级低于显式宽度。
- 浮层 `placement` 可传 `"above"`、`"below"`（首选侧不足 180px 时选空间更大的一侧）或 `"auto"`（始终选更大的一侧）。要自己决定时，传同步纯函数，参数 `above`、`below` 为扣除边距和间隙后的可用高度（px）。返回的方向不会再自动翻转。固定上方可写 `placement: () => "above"`。滚动和尺寸变化时会再次计算。
- 业务负责内部布局、可滚动区域和 `signal` 取消。避免宿主在捕获阶段强制聚焦编辑器。

<a id="instance-mode"></a>

## 重复选择同一命令

在 `manifest.commands[]` 上配置 `instanceMode`。省略或 `"multiple"` 保留原来的独立插入。`"single"` 只复用当前编辑器草稿、当前有效版本中同插件同命令的引用。无需额外存储、订阅或传入整个 `ComposerApi`。

```tsx
// 放进 manifest.commands，screen 是清单中的资源键
const command = {
  id: "screen", name: "Stock Screener", resource: "screen",
  select: "picker", submit: "text", editable: true, instanceMode: "single",
} as const;

// 放进 bindings.screen。筛选条件保存在 value 中，图标与名称由插件渲染。
const binding: CommandBinding = {
  Picker: ScreenerPicker,
  validate: value => typeof value === "string" && value.trim().length > 0,
  ReferenceContent: ({ label }) => <><FilterIcon />{label}</>,
  formatText: value => `Screener with ${value}`,
};
```

- 在 `ScreenerPicker` 中用 `initial` 初始化表单，例如 `useState(typeof initial === "string" ? initial : "")`。保存时调用 `confirm({ label: "Stock Screener", value: conditions })`。再次用 `@`、`/`、`+` 或 `invokeCommand` 触发时，已有值回填，确认原位更新并保留 `refId`。取消不会提交未确认的修改。`editable` 负责标签是否可点击，`instanceMode` 负责重复选择。
- 确认模式单实例只提交一个 `Choice`。多个筛选条件可存为一个对象并调整 `validate` 和 `formatText`。实时模式仍用 `syncChoices`，单实例限制的是组数，组内可以多选。再次选择固定 `reference` 会保留原标签。`action` 没有引用实例。
- 删除标签、清空整组、成功发送后即可重新创建。发送失败、撤销或恢复草稿后以实际草稿为准。粘贴时同一草稿中已存在的单实例不会被重复插入。
- `formatText` 决定文本引用复制与发送的内容。前缀由引用产生时只保存条件，无需在弹窗维护“是否已插入”。`confirm({ kind: "text", text })` 和普通 `insertText` 不产生引用，无法用 `instanceMode` 追踪。需要检查可编辑正文时让宿主提供只读回调，在插入时读取 `ref.current?.getDraft()`。只在发送时需要草稿可使用 `prepareSubmit` 和目录的 `allowDraft` 授权。
- 迁移单实例逻辑时同步 `contract.ts`、`submission.ts`、`composer/ComposerSession.ts`、`composer/document.ts` 和 `composer/clipboard.ts`。无需修改宿主样式。若由后端保存清单，确保它能保留可选的 `instanceMode` 字段。

<a id="picker-dismissal"></a>

## 控制主弹窗的关闭方式

在命令的本地绑定 `pickerPresentation` 上选择策略。居中弹窗和浮层均支持，原有插件无需修改。

| 操作 | `auto`（默认） | `manual` |
| --- | --- | --- |
| 点击浮层外部或移出焦点 | 关闭，已允许交互的编辑区除外 | 保持打开 |
| 点击模态遮罩、按 Esc | 关闭 | 保持打开 |
| 默认标题栏的 × | 显示 | 隐藏，可用 `showCloseButton: true` 开启 |
| `confirm(result)` 成功 | 关闭 | 保持打开 |
| `insert`、`insertText`、`syncChoices` | 保持打开 | 保持打开 |
| `close()` 或确认模式的 `cancel()` | 关闭 | 关闭 |

```tsx
import { useState } from "react";
import type { CommandBinding, PickerProps } from "./features/plugin-command";

function PromptPicker({ confirm, close }: PickerProps) {
  const [text, setText] = useState("");
  return <div>
    <textarea aria-label="Prompt" value={text} onChange={event => setText(event.target.value)}/>
    <button type="button" onClick={close}>Cancel</button>
    <button type="button" disabled={!text.trim()}
      onClick={() => confirm({ kind: "text", text }, { close: true })}>Apply</button>
  </div>;
}

export const promptBinding = {
  Picker: PromptPicker,
  pickerPresentation: { mode: "popover", placement: "above", dismissMode: "manual" },
} satisfies CommandBinding;
```

- 上例用于 `select: "picker", submit: "text"`。只允许一个指定按钮关闭时，仅在该按钮中调用 `close()` 或 `confirm(result, { close: true })`，去掉其他关闭入口。请始终提供键盘可达的退出方式。
- 确认模式的 `confirm(result, { close: true })` 仅在写入成功后关闭，校验失败可以继续修正。`{ close: false }` 在自动模式下也能保留弹窗。每次成功确认都会写入。仅预览时把选择留在本地，最后再确认一次。
- `live` 模式先用 `syncChoices` 更新，完成按钮只需 `onClick={close}`。关闭不回滚已经写入的内容。手动模式不会让原生模态弹窗外的编辑器变得可点击，需要同时编辑正文时用 `mode: "popover"`。
- 同一输入框一次只处理一个 Picker。弹窗打开时可通过发送按钮或编辑区 Enter 发送已写入的内容，成功后统一清空，失败保留。弹窗内未确认的选择不会发送。启动其他命令及宿主直接插入仍受保护。使用 Picker 自带的写入方法，结束后调用 `close()` 再启动其他命令。异步 Action 完成时会保留已移到其他控件的焦点。
- 两种模式下，点击弹窗内的标题、说明和空白区域均保持打开。移除仅用于防误关的 `onBlur`、强制回焦或 `preventDefault()` 补丁。保留表单校验、键盘导航、第三方下拉定位和下拉自身的关闭逻辑。
- 替换草稿、移除正在重选的引用、禁用输入框、插件失效和卸载仍会结束对应会话。异步操作响应 `signal`，过期回调不会影响新弹窗。

<a id="picker-surface"></a>

## 弹窗外观与下拉

- 在本地绑定的 `pickerPresentation` 中配置。省略时保留原外框。`className` 和 `style` 作用于外层 `dialog`。例如 `{ mode: "dialog", style: { border: 0, overflow: "visible" } }` 适合内容短、内部自己处理滚动的弹窗。需要完全自绘时用 `{ mode: "dialog", unstyled: true, showHeader: false, className: styles.panel }`，自行提供背景、内边距和关闭操作。定位由核心管理，Esc 按关闭策略处理。宽度优先级为 `width`、`style.width`、旧版 `pickerSize`。
- 第三方下拉组件需要 Portal 时传 `getPopupContainer={getPopupContainer}`。原生模态下直接挂 `document.body` 可能无法点击。
- 统一升级方式见[宿主样式](#host-styles)。不需要针对弹窗逐个挑选核心文件。

<a id="picker-text"></a>

## 保持弹窗打开并插入普通文本

需要跟随光标、替换选区或插入可编辑代码时，使用[统一插入](insertion.md)的 `insert`。下面的 `insertText` 保留原书签行为。

纯文本命令用 `select: "picker", submit: "text"`，省略 `editable` 和 `pickerInteraction`，绑定只需提供 `Picker`。下面的按钮可以连续点击。

```tsx
import type { PickerProps } from "./features/plugin-command";

export function PhrasePicker({ insertText, cancel }: PickerProps) {
  return <div>
    <button type="button" onClick={() => insertText("Compare ")}>Insert</button>
    <button type="button" onClick={cancel}>Done</button>
  </div>;
}
```

- `PickerProps` 和 `LivePickerProps` 的 `insertText(text)` 从触发位置连续写入，保留空格与换行，焦点留在弹窗。成功返回 `true`。弹窗已失效、`submit: "prepare"` 或确认模式正重选已有引用时返回 `false`。弹窗打开期间请使用这个回调，宿主 `ref.current.insertText` 受编辑锁保护。
- 写入立即生效。`cancel()`、`close()`、Esc 和取消勾选都不会回收普通文字。需要先预览再一次提交时，用确认模式的 `confirm({ kind: "text", text }, { close: true })` 去掉首尾空白，追加到文末并关闭。
- `confirm({ label, value })` 和 `syncChoices(next)` 写入整体引用。`submit: "text"` 控制发送格式，引用仍整块删除。只有 `manifest.commands[].editable: true` 的选择器引用才由核心绑定点击重开，省略或设为 `false` 即关闭。普通文字不会重开。
- `ReferenceContent` 只负责行内展示，接收 `label`、`value`、`surface`、`selected`、`invalid`。核心管理退格删除和撤销。复制与纯文本发送可通过 `formatText` 定制。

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
- 省略 `at` 时新增项接在同组最后一项后。浮层设置 `allowEditorInteraction: true` 后可点回正文，配合 `syncChoices(next, { at: "cursor", suffix: " " })` 在最新光标处添加，已选项保持原位。
- `syncChoices(next, { suffix: " " })` 在每个新增标签后插入一个可单独删除的普通空格，空格在标签的自定义样式外。也可以传 `", "` 或 `"\n"`。省略第二个参数时不追加内容，已有标签不会重复追加。取消勾选会清理该项自动追加且未修改的后缀，保留用户输入。保存完整草稿时保留 `suffixOf`，恢复后仍能按项清理。
- 默认从菜单打开建立独立分组，`single` 会恢复已有分组，清空只影响本组。若多个选项应合并为一个标签，把所有 ID 放进同一项的 `value`，保留固定 `key`，同时调整 `validate` 和提交处理器。
- 保存按钮调用 `close()` 即可，自动模式因 Esc 或外部点击关闭也会保留修改。需要显式取消时可在打开时记录 `const [original] = useState(choices)`，取消时先 `syncChoices(original)` 再关闭。要让取消勾选自动删除对应内容，用 `syncChoices` 管理引用。保留草稿快照里的 `live` 信息，用于恢复分组。

## 发送与草稿

- `onSend` 收到的 `submission.text` 是正文。纯文本命令的 `toCommandRequest` 结果为 `undefined`。包含 `reference` 或 `intent` 时结果带 `submissionId` 和有序 `parts`，不要只取正文。可编辑代码和自定义格式通过 `toText` 转成正文。仅有引用时，有 `formatText` 的引用可以单发。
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
| 插入和更新 | `const ref = useRef<ComposerApi>(null)`，将 `ref` 传给 `CommandComposer`。`insertText(text)` 在选择器关闭时从选区末尾插入。`insertReference(key, choice)` 可替换选区 |
| 外部按钮触发 | `<button type="button" onClick={() => ref.current?.invokeCommand({ pluginId: "customers", commandId: "pick", revision: 1 })}>选择客户</button>`。按 `select` 打开选择器、插入引用或直接执行动作。引用在选区末尾插入，原文保留 |
| 重开已有选择 | `ref.current?.editReference(refId)`。用当前草稿中目标引用的 `refId`。需要 `editable: true`。确认模式回传 `initial`，实时模式恢复同组 `choices`。再次 `invokeCommand` 会开启一组新选择 |
| 一次插入多项 | `ref.current?.insertReferences({ pluginId: "customers", commandId: "pick", revision: 1 }, choices)`，整批校验后写入选区末尾，保留原选中文字 |
| 精确修改或删除 | `updateReference(refId, choice)` 用于可重选项，`removeReference(refId)` 删除对应实例。默认每项有独立的 `refId`，单实例原位更新保留 `refId` |
| 获取和恢复 | `getDraft()` 读取完整快照，`restoreDraft(draft)` 覆盖当前草稿。仅有标签或纯文本无法还原引用身份 |
| 只读展示 | `<CommandMessageContent catalog={catalog} draft={draft} text={text}/>`。同版本绑定可复用样式，缺少绑定时显示原标签 |

`invokeCommand` 和 `editReference` 同步返回是否受理。`true` 代表动作已启动、弹窗已打开或引用已插入。命令失效、引用不可编辑、输入框未就绪、禁用或正忙时会返回 `false`。两者都不会发送消息。
