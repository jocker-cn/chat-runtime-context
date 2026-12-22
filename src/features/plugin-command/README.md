# 从资源注册到消息发送

这份指南以 `/extension-poc` 当前代码为准。**[plugin-command](index.ts) 负责命令注册、输入框和发送准备。[plugin-management](../plugin-management/index.ts) 负责资源管理、发布和目录同步。** 公司的业务资源、发送请求和消息历史由接入方提供。 只需要输入框时，可以沿用公司现有的聊天容器、消息队列和 API。

| 想做什么 | 直接看这里 |
| --- | --- |
| 找到输入框、改布局 | [聊天页的调用位置](../../chat/demo/extension-poc/ExtensionPocPage.tsx) → [CommandComposer](composer/CommandComposer.tsx) 的 `useEditor` 和 `return` |
| 在公司项目跑通第一条消息 | [复制范围](#copy) · [最小接入示例](#quickstart) |
| 组合输入框、插件状态和工具栏 | [四个插槽与状态栏](#slots) · [独立样式](composer/ComposerSlots.module.css) |
| 新增一个公司工具 | [资源与命令定义](#contract) · [注册路径](#register) · [选择器和发送方式](#dispatch) |
| 复用发布、启停、详情页 | [接入管理页](#settings) · [工作区接口](#api) |
| 查看输入框到后端的完整数据 | [风险检查与基金筛选实例](#example) · [发送和重试](#send) · [服务端解析](#backend) |
| 对接历史消息、侧栏回填 | [回显与外部调用](#history) · [联调清单](#verify) |

## 先看全貌

```text
注册到 CommandCatalog
  ├─ 公司内置功能 → internal
  ├─ 手动注册的外部插件 → register(manifest, bindings)
  └─ 管理页发布 → 工作区 API → PluginWorkspace.connect

CommandComposer → CommandMenu → catalog.search（/ 仅内部，@ 外部 + 内部）
  └─ ComposerSession.choose
       ├─ reference → 原位插入引用
       ├─ picker    → 打开选择器 → 确认后写入，或实时同步引用
       └─ action    → 立即 run，显示临时提示或更新此命令的状态

点击发送 → Tiptap 文本和行内引用 → readDraft → prepareSubmission
  └─ onSend(submission, draft)
       ├─ submission.text + 按需生成的命令请求 → 公司发送接口
       └─ draft 快照 → 消息回显和重新编辑
```

**分工决定改动位置。** 在 [contract.ts](contract.ts) 看数据类型，在 [catalog.ts](catalog.ts) 看命令能否被找到，在 [ComposerSession.ts](composer/ComposerSession.ts) 看选中和发送，在 [submission.ts](submission.ts) 看交给宿主的数据。添加一个选股器、客户选择器等业务组件时，通常不用改这四个文件。

<a id="copy"></a>

## 1. 复制范围

保留下面的相对目录，连同 CSS Modules 一起复制。独立输入框可离线使用，管理页的数据需要工作区 API。

| 场景 | 导入入口 | 需要保留的文件 |
| --- | --- | --- |
| 只接输入框，自己提供命令 | [`plugin-command`](index.ts) | 仅需整个 `src/features/plugin-command/`。原有 [`plugin-command/composer`](composer/index.ts) 入口仍可使用 |
| 还需要插件、Skill、MCP 管理和详情预览 | 增加 [`plugin-management`](../plugin-management/index.ts) | 在输入框基础上增加 `src/features/plugin-management/`、[`workbench/`](../workbench/index.ts)、[`workspaceApi.ts`](../workspaceApi.ts) 和下面列出的 Skill 文件 |
| 复用示例业务 | 按需选择 | [股票](../stocks/commands/index.ts)、[紧凑模式](../../chat/demo/extension-poc/plugins/compact.ts)、[投研](../../chat/demo/extension-poc/plugins/research.tsx)、[资源预设](../../chat/demo/extension-poc/plugins/resources.ts) 均属于宿主 |

管理页使用 [`ai-config/skill.ts`](../ai-config/skill.ts) 这个入口。只复制它依赖的文件即可，旧版 IndexedDB 仓库、整个聊天 Runtime、AG-UI 和 MCP 客户端 SDK 均可省略。

```text
src/features/ai-config/
  skill.ts
  domain/models.ts
  adapters/skillDocument.ts
  adapters/skillPackage.ts
  controllers/skillEditorModel.ts
  ui/SkillEditor.tsx
  ui/SkillEditor.module.css
  ui/SkillMarkdown.tsx
```

- **依赖版本**按[本仓库](../../../package.json)核对。轻量版使用 React / React DOM 19.2.7、`@tiptap/core`、`@tiptap/pm`、`@tiptap/react`、`@tiptap/starter-kit` 3.31.3 和 Zod 4.6.7。管理版另用 `fflate` 0.8.3、`yaml` 2.9.1、`react-markdown` 10.1.0、`remark-gfm` 4.0.1。
- **运行环境**使用客户端渲染和 CSS Modules。`ref` 直接作为 React 19 的 prop，若公司仍用 React 18，需适配组件的 ref 传递。检查 `crypto.randomUUID`、`structuredClone` 和 `AbortSignal` 相关 API，优先在 HTTPS 或 localhost 联调。主题变量定义在 `:root`，弹窗通过 Portal 挂在最近的已打开对话框或 `document.body`，只把变量放进聊天容器会导致弹窗取不到颜色。
- **迁移已有项目**。保留 `CommandComposer`、`CommandCatalog`、`toCommandRequest`、`CommandBinding` 等核心导入。把 `PluginSettings`、`PluginWorkspace`、`getPluginWorkspace`、`usePluginCatalog`、`ResourcePreset` 改从 `plugin-management` 导入。原先直接引用的 `settings/`、`plugins/` 子路径同样改到管理目录，例如 [Pickers.module.css](../plugin-management/plugins/Pickers.module.css)。发布数据、草稿和发送协议不变。两条导入语句见[管理版示例](#settings)。

<a id="quickstart"></a>

## 2. 先接一个纯前端的公司工具

把下面的示例放在 `src/CompanyComposer.tsx`。选择 `/客户` 后弹窗，确认后显示「示例客户」，发送时正文变为 `[customer:C01]`。示例仅用于说明文本协议，后端不需要识别插件。真实客户查询与授权由业务提供。

```tsx
import { useMemo } from "react";
import {
  CommandCatalog, CommandComposer, toCommandRequest,
  type CommandComposerProps, type CommandDraft, type PickerProps,
  type PluginBindings, type PluginManifest, type SubmissionPart,
} from "./features/plugin-command";

function CustomerPicker({ confirm, cancel }: PickerProps) {
  return (
    <div>
      <button type="button" onClick={() => confirm({ label: "示例客户", value: "C01" })}>
        示例客户
      </button>
      <button type="button" onClick={cancel}>取消</button>
    </div>
  );
}

export const customerPlugin = {
  manifest: {
    id: "company-customers", revision: 1, name: "客户服务",
    resources: { directory: { type: "customer", target: "company-directory" } },
    commands: [{
      id: "pick", name: "客户", aliases: ["customer"], resource: "directory",
      select: "picker", submit: "text", editable: true,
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
      referenceClassName: "customer-reference",
      ReferenceContent: ({ label }) => <strong>{label}</strong>,
      validate: (value, label) => value === "C01" && label === "示例客户",
      formatText: (value) => `[customer:${value}]`,
    },
  },
} satisfies { manifest: PluginManifest; bindings: PluginBindings };

type Request = { message: string; submissionId?: string; parts?: SubmissionPart[] };
export type Accept = (request: Request, draft: CommandDraft) => Promise<void>;

export function CompanyComposer({ accept }: { accept: Accept }) {
  const catalog = useMemo(() => new CommandCatalog({ internal: [customerPlugin] }), []);

  const onSend: CommandComposerProps["onSend"] = (submission, draft) => {
    const command = toCommandRequest(catalog, submission);
    return accept({ message: submission.text, ...command }, draft);
  };

  return <CommandComposer catalog={catalog} onSend={onSend}/>;
}
```

在宿主中传入 `<CompanyComposer key={sessionId} accept={accept}/>`。`accept` 是公司自己实现的交接函数。第一个参数交给聊天队列或 API，第二个参数按需留给 UI 历史。会话标识由宿主补齐。**异步交接时一定要返回代表交接结果的 Promise**，失败时抛错或拒绝。只想体验选择、不想发送，可以暂时省略 `CommandComposer` 的 `onSend`。

如果公司接口只接受字符串，先限定为本地 `action` 和最终变成文本的命令。出现结构化 `parts` 时应明确拒绝或完成协议适配。静默只发 `message` 会丢失 Skill 身份和工具参数。

### 输入框提供的接入点

| [CommandComposerProps](composer/CommandComposer.tsx) | 宿主怎么用 |
| --- | --- |
| `catalog` | 唯一必填项。传稳定的 `CommandCatalog`，业务命令通过它进入输入框 |
| `onSend` | 接收 `(submission, draft)`，可同步或异步。上例用异步函数明确表示交接完成 |
| `ref` | 获取 [ComposerApi](contract.ts)，供外部按钮触发命令、重选引用或回填结果 |
| `disabled` | 例如加载当前会话期间设为 `true`，同时关闭菜单、取消待处理的选择和准备任务 |
| `slots` | [自定义编辑区上下方和工具栏两端](#slots)，每个位置均接收 `ReactNode` |
| `children` | 放在 `editorTop` 之后、编辑区上方，适合渲染引用上一条消息的内容和取消按钮 |
| `toolbarExtra` | 兼容已有控件，位于 `toolbarEnd` 内容之前 |
| `showToolSearch` | 默认 `false`。使用 `+` 时保留输入框焦点，传 `true` 可恢复独立搜索框。键入 `@` 或 `/` 始终在正文中搜索 |
| `menuPlacement` | 默认 `above`，管理页试用可传 `below`。[布局样式](composer/Composer.module.css)使用容器查询，注意父容器的裁剪和可用高度 |

<a id="slots"></a>

### 插槽与插件状态栏

**V1 已冻结。** 全新接入可以复制整个核心。已定制项目请按[增量迁移清单](../../../.agents/skills/plugin-common/references/v1-migration.md)保留原有 UI，只合并逻辑。无需新增 Provider 或传样式对象。

仅加工具栏按钮时保留编辑器上方的默认状态栏。显式放置 `<PluginStatusBar/>` 可改变位置。自定义 `editorTop` 或 `editorBottom` 时自行放置，`editorTop: null` 可关闭默认位置。没有激活状态时不占空间。各插槽按下面的顺序渲染。

```text
editorTop
children · 临时提示 · 错误
Tiptap 编辑区
editorBottom
+  toolbarStart                   toolbarExtra  toolbarEnd  Send
```

```tsx
<CommandComposer ref={composer} catalog={catalog} onSend={onSend} slots={{
  editorTop: <PluginStatusBar/>,
  toolbarStart: <FilePreview/>,
  toolbarEnd: <><ModelSelector/><VoiceButton/></>,
}}/>
```

`FilePreview`、`ModelSelector` 和 `VoiceButton` 由接入方提供。预览放在 `+` 右侧时，可以给根元素设置 `display: flex; width: 240px; max-width: 100%; overflow-x: auto`，每张卡片设置 `flex: none`。要把图片放在状态上方，改成 `editorTop: <><FilePreview/><PluginStatusBar/></>` 并移除 `toolbarStart` 中的预览。文件处理和发送协议由业务决定。

#### 让插件声明状态

在本地 `bindings` 中声明 `status`。下面两个绑定分别对应清单中 `select: "action"` 的两条命令。

```tsx
const bindings = {
  search: {
    status: { layout: "inline", width: 140 },
    run: ({ status }) => status ? null : "Search on",
  },
  selection: {
    status: {
      layout: "row",
      Content: ({ label, value, dismiss }) => (
        <button type="button" onClick={dismiss}>{label} · {String(value)} ×</button>
      ),
    },
    run: () => ({ label: "Selected", value: 3 }),
  },
} satisfies PluginBindings;
```

- `layout` 默认 `inline`，多项并排，空间不足换行。`width` 可指定像素或 CSS 宽度。`row` 占满整行。默认显示标签和关闭按钮。自定义 `Content` 负责完整展示，可调用 `dismiss()`。点击关闭后通知 `status.onDismiss(data)`，程序清理不会触发该回调。
- 已配置状态的 `action` 可读取当前状态副本。返回字符串显示标签，返回 `{ label, value }` 可携带 JSON 数据，无返回值使用命令名，返回 `null` 移除。未配置 `status` 的动作仍使用临时提示。
- 声明 `status: {}` 后，普通和实时 Picker 均可读取 `status`，通过 `setStatus({ label, value })` 更新，调用 `clearStatus()` 清理。仅展示选择时可写 `if (setStatus(selected)) { close(); }`。旧弹窗回调将返回 `false`。见[完整示例](../../../.agents/skills/plugin-common/references/slots.md)。
- 宿主继续通过 `composer.current?.setStatus(key, data)` 控制已声明状态的命令，`key` 包含 `pluginId`、`revision` 和 `commandId`，`data` 传 `null` 清除。
- 状态按输入框隔离。同一命令原位更新，注销、权限撤销、版本替换、卸载时清理。输入和发送保留状态。状态不计入消息内容，不会写入草稿或请求。

<a id="contract"></a>

## 3. 一个插件由哪些数据组成

[contract.ts](contract.ts) 用 Zod 校验可发布数据。以下取自[投研助手](../../chat/demo/extension-poc/plugins/research.tsx)的基金命令。

| 对象 | 示例 | 作用 |
| --- | --- | --- |
| `PluginManifest` | `id: "research", revision: 7` | 一版插件，包含基本信息、`resources` 字典和 `commands` 数组 |
| `Resource` | `funds: { type: "fund.directory", target: "fund-catalog" }` | `funds` 是插件内部的资源键。`type` 决定资源类别，`target` 指向业务资源，`revision` 可选 |
| `Command` | `id: "screen", resource: "funds", select: "picker", submit: "prepare"` | 用户能搜索到的一项操作。`resource` 填资源键，`aliases` 用于搜索 |
| `PluginBindings` | `{ screen: fundBinding }` | 以 **命令 ID** 为键，保存宿主提供的 React 组件和函数。只留在前端内存 |
| `RegisteredCommand` | `catalog.find({ pluginId: "research", revision: 7, commandId: "screen" })` | 安装完成后，目录把命令、资源、绑定、来源放在同一条记录里 |
| `Choice` | `{ label: "基金 A、基金 B", value: { ids: ["F01","F02"] } }` | 选择器的返回值。`label` 用于显示，`value` 是之后校验、编辑和准备提交用的 JSON |
| `CommandReference` | `CommandKey + refId + label + value` | 草稿中一次具体插入。默认重复选择会产生独立 `refId`，单实例重选会复用 |

**三个经常混淆的标识。** `pluginId + revision + commandId` 找到某一版插件中的命令。`refId` 区分同一份草稿里的多次引用。`submissionId` 标识一次提交。例子中的 `research@7` 可以引用 `risk-check@3`，请求里的 `revision: 7` 取插件版本，后端再从清单解析资源版本。

注册前，[validatePlugin](catalog.ts) 会检查命令 ID、资源键与绑定是否匹配。插件和命令 ID 使用 1–160 位字母、数字、下划线、点、冒号或连字符，显示名可用中文。已注册版本为正整数。不要将 JSX、函数、URL 凭据或整个业务对象塞进 `value`。优先保存后端能重新校验的业务 ID。

<a id="register"></a>

## 4. 注册入口怎么选

| 需要的效果 | 入口 | 菜单可见性 |
| --- | --- | --- |
| 公司固定能力，如选股、切换紧凑模式 | `new CommandCatalog({ internal })` 或 `usePluginCatalog(workspace, internal)` | `/` 和 `@` |
| 宿主在运行中加载、移除一组外部命令 | `catalog.register(manifest, bindings)` | 仅 `@` |
| 用户从管理页新增、启停、发布 | `PluginWorkspace.connect(catalog)` 负责同步，`usePluginCatalog` 已自动调用 | 仅 `@` |
| 给「新建插件」增加一种可选资源 | 提供 `ResourcePreset` 和可信绑定，必要时扩展 BE 支持 | 预设本身没有命令入口，需被已发布插件引用 |

### 4.1 本地目录的生命周期

[CommandCatalog](catalog.ts) 在构造时安装内部命令，后续 `register` 始终注册外部命令。`/` 只查内部，`@` 先列外部再列内部。搜索字段包括命令名、插件名、命令描述、命令 ID 和别名。点击输入框左下角的 `+` 与键入 `@` 使用相同的检索范围。

- 按需注册时可写 `useEffect(() => catalog.register(manifest, bindings), [catalog, manifest, bindings])`。返回值就是注销函数。内部 ID 受保护。直接替换仍在目录中的外部插件要提高版本，旧注销函数不会误删新版本。
- `available(entry)` 同时影响搜索和精确查找。权限变化时调用 `catalog.refresh()` 通知订阅者。`allowDraft(entry)` 默认关闭，显式返回 `true` 后该命令的 `prepareSubmit` 才能看到文本与标签组成的只读草稿。需要这两个选项时自行构造 `CommandCatalog`，再用 `useEffect(() => workspace.connect(catalog), [workspace, catalog])` 同步工作区。
- 保持 `catalog`、`internal` 和预设数组的引用稳定。每次渲染重建 `internal` 会导致 `usePluginCatalog` 重建目录，随后重建会话和编辑器。配置变化通过目录同步。切换真实会话时由父组件通过稳定的会话 key 隔离草稿。若首发前只有临时会话，注意保留首条消息的交接逻辑。

<a id="settings"></a>

### 4.2 接入管理页和远程目录

下面的 `src/ManagedChat.tsx` 复用第 2 节的示例。聊天和管理页共享同一个工作区，聊天输入框有自己的目录。`presets` 由宿主在组件外定义，参考 [pocResources](../../chat/demo/extension-poc/plugins/resources.ts)。如果只用标准 Skill 和用户 MCP，可以传一个稳定的空数组。要直接跑本仓库的示例目录，请传 `pocResources`，否则投研助手等依赖业务绑定的插件会被标为不可用。

```tsx
import { useMemo } from "react";
import { CommandComposer, toCommandRequest, type CommandComposerProps } from "./features/plugin-command";
import { PluginSettings, PluginWorkspace, usePluginCatalog, type ResourcePreset } from "./features/plugin-management";
import { customerPlugin, type Accept } from "./CompanyComposer";

const internal = [customerPlugin];

interface Props {
  sessionId: string;
  presets: readonly ResourcePreset[];
  settingsOpen: boolean;
  accept: Accept;
}

export function ManagedChat({ sessionId, presets, settingsOpen, accept }: Props) {
  const workspace = useMemo(() => new PluginWorkspace(presets), [presets]);
  const catalog = usePluginCatalog(workspace, internal);
  const onSend: CommandComposerProps["onSend"] = (submission, draft) =>
    accept({ message: submission.text, ...toCommandRequest(catalog, submission) }, draft);

  return (
    <>
      <section hidden={!settingsOpen}>
        <PluginSettings workspace={workspace} active={settingsOpen}/>
      </section>
      <section hidden={settingsOpen}>
        <CommandComposer key={sessionId} catalog={catalog} onSend={onSend}/>
      </section>
    </>
  );
}
```

实际项目中管理页和聊天页常常分开。可以在共同父级创建 `PluginWorkspace`，也可以像 [ExtensionPocLayout](../../chat/demo/extension-poc/ExtensionPocLayout.tsx) 和 [ExtensionPocPage](../../chat/demo/extension-poc/ExtensionPocPage.tsx) 一样调用 `getPluginWorkspace(pocResources)`。该函数通过 WeakMap 按**数组对象身份**复用实例。两个内容相同的新数组也会产生两个工作区。切账号或租户时用独立工作区并重建对应组件，不要只切聊天 ID。管理页提供 `onDirtyChange` 让宿主处理离开确认，`systemIcons` 可覆盖系统图标。

### 4.3 发布后为什么能在输入框看到

1. [PluginSettings](../plugin-management/settings/PluginSettings.tsx) 展示 Plugin、Skill、MCP 三个库。选中已发布条目时通过 [ResourcePreview](../plugin-management/settings/ResourcePreview.tsx) 在独立 Workbench 打开详情。新增和编辑进入 [ResourceDialog](../plugin-management/settings/ResourceDialog.tsx)。资源分类中的 Agent 是业务预设，目前没有独立的 Agent 管理库。
2. [ResourceEditor.addResource](../plugin-management/settings/ResourceEditor.tsx) 创建资源键，[commandFor](../plugin-management/plugins/providers.ts) 根据模板生成默认命令。插件作者可以改名称、别名及允许的交互和发送方式。`bindingsFor` 通过 `type + target + revision` 匹配宿主绑定，也处理标准 Skill 和 MCP。
3. 保存草稿只更新管理页的 React 状态，刷新后消失。试用用 `workspace.trial` 创建独立目录，[Trial](../plugin-management/settings/ResourceActions.tsx) 展示 `CommandSubmission`，不会发起聊天请求。弹窗读取数据、本地 `run` 和 `prepareSubmit` 仍可能执行。
4. 发布时 [PluginWorkspace](../plugin-management/settings/pluginWorkspace.ts) 校验、请求后端，并根据返回的新版本替换快照。`connect` 订阅快照，`reconcile` 注销失效版本、注册新增或变化的清单，保留未变化的命令。挂载时 `start()` 复用首次加载，卸载连接会取消订阅并撤销该连接的注册。
5. 目录来源包括启用且可用的插件、启用的 Skill 自动生成的 `skill:<id> / use`、启用的非系统 MCP 自动生成的 `mcp:<id> / choose`。系统 MCP 通过 `services` 插件提供。后端标记的 `system` 控制管理权限，只有前端 `internal` 决定能否从 `/` 找到。

从菜单直接选择 Skill 时使用当前版本。组合插件可固定使用已有的旧版 Skill。MCP 升级后，依赖旧版本的插件需要重新选择资源并发布。已发送消息保留当时的标签。旧草稿在发送时必须通过当前版本检查。

### 4.4 新增公司资源时具体改哪里

- **只需要一个内部弹窗**。把业务组件和绑定放在公司的业务目录，参考 [Stock list](../stocks/commands/StockList.tsx)。向 `internal` 加入 `{ manifest, bindings }` 即可。
- **需要插件作者自由组合**。参考 [resources.ts](../../chat/demo/extension-poc/plugins/resources.ts) 添加 `{ name, resource, template, binding }`。`template` 决定添加资源时默认生成什么命令。新类型默认归入「其他」。需要单独分类时更新 [ResourceEditor](../plugin-management/settings/ResourceEditor.tsx)，若支持新的行为组合，同步 [providers.ts](../plugin-management/plugins/providers.ts) 和后端校验。
- **需要后端参与**。当前 Java `PluginManifest` 对可发布类型和目标有白名单，包含受限的 `skill`、`mcp`、`agent`、`fund.directory`、`clock`。第 2 节的 `customer` 示例可在内部使用，但直接拿去发布会失败。新增持久化类型要先扩展发布校验。发送 `reference` 或 `intent` 还要让后端能从可信清单解析命令，校验当前用户权限和参数。可以用现有[基金绑定](../../chat/demo/extension-poc/plugins/research.tsx)做对照。

<a id="dispatch"></a>

## 5. 输入框如何调度命令

[CommandComposer](composer/CommandComposer.tsx) 创建 Tiptap 和每个编辑器独有的 [ComposerSession](composer/ComposerSession.ts)。从键盘到提交可以按下表打断点。

| 操作 | 先看哪个函数 | 实际行为 |
| --- | --- | --- |
| 键入 `@` 或 `/` | `onTransaction → readQuery → matchTrigger` | 根据光标前的文本提取触发词和替换范围，避开选区、代码及常见路径。中文后可直接输入 `@`。输入法组词、粘贴和撤销时抑制自动打开 |
| 点工具栏 `+` | `toggle → CommandMenu` | 打开全部工具，默认隐藏独立搜索框。上下键移动，Enter 选中，Esc 关闭。菜单文字可拖选复制，无匹配时收起 |
| 选择命令 | `choose → select` | 重新核对注册项身份，按 `select` 分发。仅选择命令不会向聊天接口提交 |
| 确认选择 | `confirm → applyChoice` | 选择器可追加文本、插入一条或多条引用，编辑时替换原引用。取消时不写入新选择 |
| 实时选择 | `syncChoices → LiveSelection.sync` | 每次同步本组的勾选结果，保留弹窗和焦点。关闭时不重复写入 |
| 点击发送 | `send → submit → prepareSubmission` | 从当前文档读取快照，全部校验后再准备各段。最终只调用一次宿主 `onSend` |

### 自定义命令菜单图标

在对应命令的本地绑定中使用 `MenuIcon: MyIcon`。组件不接收参数，需要自定义尺寸或颜色时可写 `MenuIcon: () => <MyIcon size={18} color="#1677ff"/>`。所有命令类型都支持。组件仅显示在 `@`、`+` 和 `/` 的候选项左侧，行内引用仍由 `ReferenceContent` 控制。

[CommandMenu](composer/CommandMenu.tsx) 在组件缺省、加载中或渲染失败时，按命令 `icon`、插件 `icon`、插件名首字符依次回退。清单中的图标仍为字符串，组件不会进入草稿或请求。

<a id="presentation"></a>

### 控制选择器位置和行内引用

键入 `@Stock list` 或 `/Stock Screener` 时，单个空格可以连接多个词。匹配命令名、插件名、描述和别名，选中后只替换完整的触发串。连续两个空格、首字符为空格或短语不再匹配会结束搜索并保留原文。按 Esc 后继续补全同一短语不会再次弹出。

[PickerDialog](composer/PickerDialog.tsx) 优先挂在最近的原生或 ARIA 对话框中。点击标题、说明和空白区域属于内部交互。字段失焦后宿主立即将焦点还给输入框时，核心会保留浮层。宿主若设置了全局点击聚焦，避免在捕获阶段无条件调用输入框的 `focus()`。第三方组件优先使用下面的 `getPopupContainer`。

在每个命令的 `CommandBinding` 上选配。上面的客户示例可以直接改用以下位置，`menuPlacement` 仍只控制 `@` 和 `/` 候选菜单。

| `pickerPresentation` | 选中命令后的展示 |
| --- | --- |
| 省略或 `{ mode: "dialog" }` | 居中弹窗，参见 Stock Screener |
| `{ mode: "popover", placement: "above" }` | 优先在输入框上方 |
| `{ mode: "popover", placement: "below" }` | 优先在输入框下方 |
| `{ mode: "popover", placement: "auto" }` | 选空间更大的一侧，参见[基金筛选](../../chat/demo/extension-poc/plugins/research.tsx) |

**关闭策略**　省略 `pickerPresentation.dismissMode` 或设为 `"auto"` 时沿用旧行为。设置 `{ mode: "popover", placement: "above", dismissMode: "manual" }` 后，外部点击、失焦、Esc 和普通确认均保留主弹窗。`mode: "dialog"` 同样支持手动模式，遮罩点击不会关闭。插件需提供可操作的关闭按钮，确认模式和实时模式均可调用 `close()`，原有 `cancel()` 继续有效。`confirm(result, { close: true })` 只在成功写入后关闭，`{ close: false }` 则保持打开。关闭不会撤销已写入的内容，禁用、会话失效和卸载仍会清理。参见[关闭策略示例](../../../.agents/skills/plugin-common/references/composer.md#picker-dismissal)。

**写入和交互**　Picker 的 `insert`、`insertText`、`confirm` 和 `syncChoices` 都返回布尔结果，旧代码可以忽略。弹窗打开时仍可发送已写入的草稿。发送成功后统一清空正文，失败保留草稿。启动另一个命令和宿主插入仍受保护。宿主的单条和批量引用插入在编辑锁下均抛错，正常时仍返回 ID 或 ID 数组。异步 Action 完成时，焦点已移到其他控件就不会抢回。

**标题和关闭按钮**　默认显示标题，内置 × 在自动模式显示、手动模式隐藏。`showCloseButton` 可显式覆盖，`showHeader: false` 隐藏整行，保留命令名作为无障碍名称。仅隐藏 × 不改变关闭策略。

**外框和滚动**　省略外观选项会保留现有样式。`pickerPresentation.className` 和 `style` 作用于外层 `dialog`。例如 `{ mode: "dialog", style: { border: 0, overflow: "visible" } }` 可让短内容向外展开。`unstyled: true` 去掉默认边框、背景、阴影和内边距，保留定位及可滚动区域。搭配 `showHeader: false` 可自行绘制整张面板。新增样式在独立的 [Picker.module.css](composer/Picker.module.css) 中。

第三方下拉组件已有定位逻辑时沿用 `getPopupContainer={getPopupContainer}`。也可自行调用 `createPortal(menu, getPopupContainer())` 并处理定位。参考 [Stock Screener](../stocks/commands/StockScreener.tsx)。

**宽度**　两种模式都可设置 `width`，数字按像素计算，字符串使用 CSS 宽度。省略时由内容决定，可直接在 Picker 根元素写宽度和 `max-width: 100%`。要精确控制包含标题、边框、内边距的外框，用 `width: 1200`。浮层跟随输入框宽度可用 `width: "var(--picker-anchor-width)"`。旧的 `pickerSize: "wide"` 在浮层下跟随输入框，在居中弹窗下占满可用宽度，宽度按 `width`、`style.width`、`pickerSize` 依次取值。默认在视口两侧各留 12px。浮层将可用尺寸写入 `--picker-available-width` 和 `--picker-available-height`，默认样式使用这两个变量，宿主可直接在 CSS 中设置自己的 `max-width` 和 `max-height`。

**选边**　字符串 `"above"` 和 `"below"` 保持原有偏好，首选侧不足 180px 时使用空间更大的一侧。插件也可提供同步函数 `placement({ above, below })`，收到扣除视口边距和输入框间隙后的可用高度（px）。返回 `"above"` 或 `"below"` 即可决定位置，核心不会再次翻转。固定上方可写 `placement: () => "above"`。[Stock list](../stocks/commands/StockList.tsx) 在上方不足 360px 且下方更宽裕时才向下展开。回调应保持纯函数，抛错或返回无效值时按 `"auto"` 处理。

浮层在小屏上仍保持非模态，插件负责内部响应式布局。滚动和尺寸变化会重新定位，保留已有选择。自动模式下，未被插件处理的 Esc 会关闭浮层并回到输入框，点击外部也会关闭。关闭时保留已同步的引用和已直接插入的文字，丢弃尚未确认的选择。

固定引用和 `Choice` 都支持 `referenceClassName` 外框类名及 `ReferenceContent` 行内组件。组件接收 `label`、已校验的 `value`、`surface`（`editor` 或 `message`）、`selected` 和 `invalid`。只渲染行内图标和文本，避免嵌套按钮。核心负责点击重选、整块选中、Backspace 和 Delete 删除以及撤销。普通文本可以逐字改，`ReferenceContent` 不作用于纯文本。

消息回显使用 `<CommandMessageContent catalog={catalog} draft={draft} text={text}/>`，传入注册时的目录和发送时的完整草稿。插件已失效、缺少命令身份或渲染异常会退回标签。样式与 JSX 不会发送给后端。

### 选中处理和发送处理是两个决定

| `select` | `submit` | 必需实现与实际结果 | 对照示例 |
| --- | --- | --- | --- |
| `action` | 无 | `run` 立即执行，默认返回临时提示。配置 `status` 可[展示持续状态](#slots)，不留引用 | [紧凑模式](../../chat/demo/extension-poc/plugins/compact.ts) |
| `reference` | `reference` | 直接创建 `label = 命令名, value = null` 的引用。提交命令身份 | 风险检查、投研分析师 |
| `reference` | `text` | 插入固定引用，发送时只保留名称 | 管理页的仅发送文字 |
| `reference` | `prepare` | `prepareSubmit` 收到 `value: null`，可按授权读取草稿 | 前端契约支持，当前 Java 发布规则未开放 |
| `picker` | `text` | `Picker` 返回纯文本，或返回经 `validate` 校验的引用。引用发送时取 `formatText(value)` 或标签 | [Stock Screener](../stocks/commands/StockScreener.tsx)、[Stock list](../stocks/commands/StockList.tsx) |
| `picker` | `prepare` | `Picker + validate + prepareSubmit`，发送时生成参数或文本 | [基金](../../chat/demo/extension-poc/plugins/research.tsx)、[MCP](../plugin-management/plugins/mcp.tsx) |

### 统一插入

Picker、Action 的 `run` 和宿主 `ComposerApi` 均提供 `insert({ format, value, at })`，返回是否写入。默认在最新光标处插入。`at` 可选 `cursor`、`selection`（替换选区）、`trigger`、`start`、`end`。例如 `insert({ format: "codeBlock", value: { language: "ts", code: "let x = 1" } })`。代码块内 Enter 换行，编辑后按最新内容发送 Markdown。

- 在 `pickerPresentation` 上设置 `{ mode: "popover", placement: "above", allowEditorInteraction: true }` 可点回编辑区移动光标。`syncChoices(next, { at: "cursor", suffix: " " })` 让新增项跟随光标。省略 `at` 仍接在同组末尾。
- 内置 `text`、`reference`、`inlineCode`、`codeBlock`。用 `defineFormat` 组合现有文本标记或代码块，传给 `catalog.register(manifest, bindings, [format])` 或内置插件的 `formats`。新增草稿类型 `formatted`，宿主保存完整草稿用于恢复和回显。发送仍是文本或原有引用参数。
- 位置和格式转换在 [insertion](insertion/insert.ts)。插入内容的外观由宿主样式表控制。输入框和消息共用 `[data-command-format="inlineCode"]`、`[data-command-format="codeBlock"]` 和自定义格式 ID。需要区分场景时，在选择器前加 `[data-command-surface="editor"]` 或 `[data-command-surface="message"]`。参见[完整接入示例](../../../.agents/skills/plugin-common/references/insertion.md)。

### 保持弹窗打开并写入正文

对于 `select: "picker", submit: "text"`，确认模式和实时模式都可调用 Picker 参数中的 `insertText("Compare ")`。它从触发位置连续插入，保留空格与换行，焦点留在弹窗。正文逐字可编辑，点击不会重开。只写正文的插件用默认确认模式即可，无需 `editable`、`validate` 和 `formatText`。

- 写入成功返回 `true`，关闭弹窗或取消勾选不回滚。弹窗已失效、`submit: "prepare"` 或确认模式正重选旧引用时返回 `false`。弹窗开启时宿主 `ComposerApi.insertText` 仍受编辑锁保护。
- 想让取消勾选移除对应内容，使用 `syncChoices` 生成整体引用。`submit: "text"` 只决定发送格式。清单里省略 `editable` 或指定 `editable: false` 即可关闭点击重开。

### 确认后写入

默认 `pickerInteraction: "confirm"`。[PickerDialog](composer/PickerDialog.tsx) 把 `initial`、`signal`、`confirm`、`close`、`cancel` 传给业务选择器。插件不需要持有 Tiptap 实例。

- `confirm({ kind: "text", text })` 只适用于新增的 `picker + text`。去掉首尾空白后追加到**文末**，不创建引用，适合生成选股问句。
- `confirm({ label, value })` 在原触发位置插入一个引用。`confirm(choices)` 会先验证全部选项，再一次性写入，撤销时整批撤销。要保留一个组合选择就把多个 ID 放进一个 `value`，想逐项删除就返回 `Choice[]`。
- 凡是返回引用的 Picker 都要提供 `validate(value, label)`。`select: "picker"` 配合 `editable: true` 时，核心给整个引用绑定点击重选，`initial` 为旧的 `value`。确认后原位替换，取消保留原引用。`ReferenceContent` 无需写点击事件。`select: "reference"` 直接插入的固定引用没有重选弹窗。关闭、禁用或卸载时要响应 `signal`，避免异步结果误写。
- `exclusiveGroup` 跨命令限制同组只能留一个引用，例如 `agent`。插入时提示替换，发送时再次检查。插入位置由 [document.ts](composer/document.ts) 的 `mapAnchor` 跟随事务变化。重选的引用被删除时会取消选择。新增时若原位置被删除，自动模式取消选择，手动模式改用当前光标。
- [行内节点](composer/document.ts) 使用 `commandReference` 原子节点，值留在属性中。复制时[剪贴板](composer/clipboard.ts)写入普通文本和随机标记。同一存活编辑器匹配最近一次复制时可恢复带新 `refId` 的引用，跨输入框或外部粘贴按纯文本处理。

### 重复选择

在清单的 `commands[]` 上声明 `instanceMode: "single"`，省略或设为 `"multiple"` 时保留原行为。作用域限于同一草稿内的同一个 `CommandKey`。`@`、`/`、`+` 和 `invokeCommand` 都会复用已有实例。

- 固定引用保留原标签。普通选择器从 `initial` 恢复条件，确认一个 `Choice` 后原位更新，保留 `refId`。多个条件可合进一个 `value`。点标签重开仍由 `editable` 控制。
- Live 选择器恢复同一组 `choices`，组内可多选。普通文本没有引用身份。不同命令需要互斥时继续用 `exclusiveGroup`。
- 删除引用或发送成功后可新建。恢复草稿后按当前内容查找。完整示例见 [plugin-common](../../../.agents/skills/plugin-common/references/composer.md#instance-mode)。

### 实时同步引用

清单设置 `select: "picker"`，需要点击重开时加 `editable: true`。在本地绑定设置 `pickerInteraction: "live"`、`Picker` 和 `validate`。组件接收 `LivePickerProps`。`submit` 仍可选 `"text"` 或 `"prepare"`。

- 用 `choices` 渲染选中状态。每次勾选、取消勾选或清空时，把当前完整选择传给 `syncChoices`。跨页和搜索时也保留暂不可见的选项。每项提供 `{ key, label, value }`，`key` 必须非空、唯一且稳定。
- 需要在每个新标签后插入普通空格时调用 `syncChoices(next, { suffix: " " })`。也可以传 `", "` 或 `"\n"`。省略 `suffix` 沿用原行为。后缀在标签样式之外，光标落在后缀之后。重复同步同一个键不会补写后缀。
- 引用和后缀可以一起撤销。取消勾选时同时移除该项自动添加且仍未修改的后缀。已有空格可以直接复用，用户自己输入的文字和空格会保留。草稿中的 `suffixOf` 用于记录归属，不会传给 `prepareSubmit` 或模型。
- [LiveSelection](composer/livePicker.ts) 在一次事务内处理本次变更，保留已有引用的位置和身份，新选项追加在本组末尾。`syncChoices([])` 仅清空本组。校验失败保留原选择，弹窗内显示错误。每次变更都能独立撤销。
- 默认从菜单新开一组。点击已插入的标签恢复同一组仍存在的引用，早期没有分组信息的草稿只恢复点击的那一项。多实例模式粘贴后副本独立成组。保留 `getDraft()` 的完整快照才能在恢复草稿后继续按组编辑。
- `close()` 关闭后保留已同步内容，自动模式按 Esc 和点击浮层外部关闭时也一样。保存按钮直接调用 `close()`，避免重复写入。显式取消需要回退时，可像基金选择器一样缓存打开时的选择并同步回去。插件关闭后 `signal` 终止，过期回调不再写入。
- [Stock list](../stocks/commands/StockList.tsx) 每只股票一个键、一个标签，标签后追加一个空格。连选两只后发送的正文如 `[stock:000001] [stock:600519]`。[基金筛选](../../chat/demo/extension-poc/plugins/research.tsx) 使用一个固定键，`value.ids` 存放所有勾选项，发送时只生成一份 `fundIds`。两者都不需要直接操作 `ComposerApi`。

<a id="example"></a>

## 6. 跟一条真实消息走完全部阶段

在 `/extension-poc` 连上示例目录后依次选择「风险检查」、输入带前后空格的「 对比 」、选择「基金筛选」并勾选基金 A 和 B。以下数据与[队列和回显集成测试](../../../test/chat/demo/ExtensionPocPage.test.tsx)一致，随机 ID 已缩短。

**第一步，勾选时更新草稿。** 两只基金合为一个可编辑引用。此时还没有调用聊天接口。

```json
[
  { "kind": "ref", "pluginId": "research", "revision": 7, "commandId": "check",
    "refId": "r1", "label": "风险检查", "value": null },
  { "kind": "text", "text": " 对比 " },
  { "kind": "ref", "pluginId": "research", "revision": 7, "commandId": "screen",
    "refId": "r2", "label": "基金 A、基金 B", "value": { "ids": ["F01", "F02"] },
    "live": { "groupId": "g1", "key": "funds" } }
]
```

**第二步，点击发送。** `readDraft` 从 Tiptap 取出上面的 `CommandDraft`。`check` 保留命令身份，`screen` 调用 `fundBinding.prepareSubmit`，把 `value.ids` 转成 `args.fundIds`。宿主的 `onSend(submission, draft)` 同时拿到两份数据。第一份 `CommandSubmission` 如下。

```json
{
  "submissionId": "s1",
  "text": "[风险检查] 对比 [基金 A、基金 B]",
  "parts": [
    { "kind": "reference", "pluginId": "research", "revision": 7, "commandId": "check", "refId": "r1" },
    { "kind": "text", "text": " 对比 " },
    { "kind": "intent", "pluginId": "research", "revision": 7, "commandId": "screen",
      "refId": "r2", "args": { "fundIds": ["F01", "F02"] } }
  ]
}
```

**第三步，宿主转换请求。** `toCommandRequest(catalog, submission)` 取 `submissionId` 和 `parts`。示例 SSE 适配器把 `submission.text` 放入顶层 `message`，再把这两个字段平铺到同一层，另带 `threadId`、`runId`、`turnId`、`context`、`tools`。`commandDraft`、`value`、资源真实地址及执行函数不进入这个模型请求。

**第四步，服务端解释。** 解析 `research@7/check` 得到版本 3 的风险检查指令。解析 `research@7/screen` 后校验 `fundIds`，插入基金信息。模型得到按原顺序展开的内容。用户直接敲入 `[风险检查]` 只会生成文字段。

对照股票场景。`[平安银行....000001]` 是界面标签，`value` 为字符串 `"000001"`。复制和发送使用 `[stock:000001]`。单发股票时 `toCommandRequest` 返回 `undefined`。和 Skill 混发时，股票标记位于有序 `parts` 的文本段。若用户手打相同标记，输入框也不会凭它恢复一个真实引用。

<a id="send"></a>

## 7. 发送、清稿与失败边界

### 7.1 组件负责准备，宿主决定何时接收

1. [prepareSubmission](submission.ts) 克隆快照，先遍历所有引用，检查身份、版本、是否启用、`refId` 唯一性、业务值和互斥组。任一不合法都不会调用后续准备逻辑。
2. 当前必须有非空正文，或者至少一个绑定了 `formatText` 的引用。因此纯 Skill、仅 MCP 或仅基金引用需要补问题，股票可单发。发送资格与格式化目前存在耦合。
3. 按文档顺序串行处理仍在草稿中的引用。`prepareSubmit({ refId, value, signal, draft? })` 可返回 `{ kind: "intent", args }`、`{ kind: "text", text }` 或 `{ kind: "error", message }`。准备阶段适合做参数转换和只读查询。提交失败后可能再次准备，应把有副作用的操作留给最终执行方。
4. 相邻文本合并，`submission.text` 整体去掉首尾空白，`parts` 保留段内空格。准备完成后再检查绑定是否变化。`toCommandRequest` 只在存在 `reference` 或 `intent` 时返回结构化请求。
5. [ComposerSession.submit](composer/ComposerSession.ts) 等待宿主 `onSend`。宿主成功且草稿未变化时才清空。`onSend` 缺省时仍可编辑和选工具，发送不可用。

| 失败点 | 当前处理 | 宿主需要做什么 |
| --- | --- | --- |
| 校验或准备失败 | 保留草稿，关联到引用的错误会标记对应项 | 显示具体错误，允许修改、移除或重选 |
| 准备期间继续输入 | 旧准备任务被取消，不提交旧结果 | 异步绑定把 `signal` 传给请求 |
| `onSend` 拒绝，草稿未变化 | 重新校验后复用已准备结果与原 `submissionId` | 区分明确失败和已接收但响应丢失，避免生成新的业务操作 |
| 宿主已接收后继续输入 | 后续回调不会清除用户的新内容。已交给宿主的发送仍可能完成 | 在队列或消息层跟踪请求，不依赖输入框取消网络请求 |
| 已入队后 SSE 失败 | 消息层处理失败，输入框不会自动恢复旧草稿 | 提供消息重试或重新编辑入口 |

### 7.2 本仓库的发送适配器

| 位置 | 责任 |
| --- | --- |
| [ExtensionPocPage.onSend](../../chat/demo/extension-poc/ExtensionPocPage.tsx) | 生成 `{ text, command, commandDraft, referencedMessageId }`。有引用才保存 `commandDraft`。`referencedMessageId` 是对话消息定位信息 |
| [useChatSession](../../chat/demo/extension-poc/useChatSession.ts) | 已有会话直接入队。首条消息先创建会话、读取历史版本，再交给新会话队列。示例会话只读 |
| [extensionPocRuntime](../../chat/demo/extension-poc/extensionPocRuntime.ts) | `submissionInput` 通过 `parameters.forwardedProps` 携带命令。`runOptions` 为 UI 消息保留引用快照。`serializeChatStreamRun` 组装实际 HTTP 请求 |
| [chatHistory](../../chat/demo/extension-poc/chatHistory.ts) | 按会话串行保存可见历史和写入版本。聊天历史与模型请求走不同接口 |

本项目 `onSend` 成功代表宿主已接手，不保证流式回复完成。公司已有自己的队列时，只要能实现上面的交接语义即可，无需复制这套 Runtime。模型控件 [ModelControls](../../chat/demo/extension-poc/ModelControls.tsx) 是 `slots.toolbarEnd` 的 UI 示例，其中工具开关不会改变注册表、MCP 授权或发送参数。

<a id="api"></a>

## 8. 公司后端需要对接哪些接口

**只做本地命令时，工作区接口可以省略。** 管理版在 [workspaceApi.ts](../workspaceApi.ts) 使用 `VITE_APP_BASE_API`，默认 `/api`，再拼接 `/workspace`。聊天流使用独立的 `VITE_COPILOT_SSE_URL`，默认 `/api/deepseek/chat/stream`。换网关时两个地址都要核对。

下表路径相对于 `/api/workspace`。返回数据直接供 [PluginWorkspace](../plugin-management/settings/pluginWorkspace.ts) 解析。公司使用 `{ code, data }` 等信封时，在请求适配层解包并接公司鉴权、错误处理与取消逻辑。

| 请求 | 用途与关键数据 |
| --- | --- |
| `GET /catalog` | 返回 `{ plugins, skills, mcp }` 三个数组。插件每项为 `{ manifest, enabled, system }`。Skill 返回摘要，MCP 返回服务及工具元数据。可参考[测试目录](../../../test/features/plugin-management/workspaceFixture.ts) |
| `POST /plugins` | 发送插件清单，返回 `{ manifest, enabled, system }`。新建用户插件 ID 形如 `plugin:<uuid>` |
| `POST /skills` · `GET /skills/{id}/versions/{revision}` | 发布完整包并返回摘要，按版本读取详情。`files[]` 每项包含相对路径 `path` 和 Base64 编码的 `data` |
| `POST /mcp/test` · `POST /mcp` | 测试传 `{ url }` 发现工具。发布服务时传已选的工具名称列表，服务端复核 |
| `GET /mcp/{id}/tools?revision=...` | 打开工具选择器时读取该服务版本下可选的工具 |
| `PUT /{kind}/{id}` · `DELETE /{kind}/{id}?revision=...` | `kind` 为 `plugins`、`skills` 或 `mcp`。启停传 `{ revision, enabled }`，删除带版本 |
| `GET/POST /sessions` · `GET/PUT /sessions/{id}/messages` | 示例聊天自己的会话和 UI 历史接口。使用公司的会话系统时可替换 |

新增提交 `revision: 0`，编辑提交上一次读到的版本。发布成功以服务端返回的新版本为准。409 时刷新并核对冲突。首次目录请求失败时内部命令仍可用。后续刷新失败会保留上次成功的快照。管理页可手动重试，其他客户端的变更没有实时推送。

<a id="backend"></a>

### 服务端解析和部署边界

后端在同一工作区的独立仓库 `be`。以下文件名相对 `be/src/main/java/com/copilotkit/be/`，方便在 IDE 中检索。

| 源码 | 当前实现 |
| --- | --- |
| `workspace/WorkspaceController.java`、`workspace/WorkspaceCatalog.java`、`workspace/PluginManifest.java` | 发布、版本与启停校验，按插件 ID、版本、命令 ID 与提交类型解析资源。系统插件清单在 `be/src/main/resources/workspace-plugins.json` |
| `command/ChatCommandResolver.java` | 未带结构化字段时使用 `message`。有结构化字段时从 `parts` 按顺序重建输入，要求非空文本、1–256 段、引用 ID 唯一，最多一个分析师和 8 个不重复的 MCP 工具 |
| `workspace/SkillPackage.java` | 用户 Skill 使用 `SKILL.md` 正文及其中直接链接的 `references/` 文本文件，附件 `assets/` 不会自动进入模型上下文。示例风险检查与分析师使用服务端预设指令 |
| `workspace/McpRegistry.java`、`service/DeepSeekStreamingChatService.java` | [前端 MCP 选择器](../plugin-management/plugins/mcp.tsx)提交 `intent.args.toolName`。后端复核工具、获取 schema，模型决定是否调用、传哪些参数。A/B 对比仅 A 可调用显式选择的工具。未显式选择时仍可能启用默认工作区 MCP |
| `workspace/WorkspaceStore.java` | Spring Data Redis `StringRedisTemplate` 存工作区数据和提交去重键。结构化请求按 `threadId + submissionId` 去重 24 小时，重复请求会被拒绝，没有结果查询或重放接口 |

接入公司业务前，优先确认以下三点。

1. **身份与权限**。示例工作区使用统一 Redis 前缀，未提供公司级用户或租户隔离。按登录身份隔离工作区、历史、资源权限和去重键。服务端重新校验资源、参数和授权，前端 `available` 只用于当前目录的交互。
2. **工具执行**。当前 MCP 服务库支持免认证 Streamable HTTP，受信内网端点需要后端显式配置。OAuth、密钥托管和有副作用操作的审批需由公司系统提供。选择 MCP 工具只为本轮提供调用能力，是否实际调用要看模型工具事件。
3. **接收与重试**。当前去重发生在模型执行前。超时重发可能收到「已接收」。若业务需要可靠恢复，应由公司的消息系统提供提交状态查询或幂等结果返回。设计文档第 23.3 节中的完整恢复流程仍是目标。

<a id="history"></a>

## 9. 消息回显、重新编辑和 Workbench 回填

| 用途 | 应该保留或传递什么 |
| --- | --- |
| 请求模型 | `message` 和必要的 `submissionId + parts`。仅传正文会丢掉结构化能力 |
| 历史只读展示 | [CommandMessageContent](CommandMessageContent.tsx) 接收 `draft` 和 `text`，可传 `catalog` 复用引用样式。缺少快照时显示原文。仅展示可保存脱敏的 `DraftView` |
| 重新编辑 | 保留可恢复的 `CommandDraft`，包含原版本、`refId`、`label`、`value`。用户确认覆盖后调用 `composer.current?.restoreDraft(message.commandDraft)`。发送时重新校验，失效项要求重选 |
| 引用上一条消息 | 由宿主管理 `referencedMessageId`，通过 `children` 展示、定位、移除。当前示例的引用关系不会自动将原消息全文加入本轮模型请求 |

[ComposerApi](contract.ts) 通过 `const composer = useRef<ComposerApi>(null)` 和 `<CommandComposer ref={composer} .../>` 提供给宿主。外部页面只拿所需的操作，不直接改 Tiptap DOM。

- `focus()`、`getDraft()`、`restoreDraft(draft)` 管理焦点和草稿。`insertText(text)` 在当前选区末尾插入文本。
- `insertReference(key, choice?)` 按当前选区插入或替换，返回一个引用 ID。固定引用可省略 `choice`。`updateReference(refId, choice)` 适用于可编辑选择器，`removeReference(refId)` 删除对应实例。
- `insertReferences(key, choices)` 保留选中文字，在选区末尾批量写入。任一项校验失败就不写入，成功后可一次撤销。参见[工作台回填](../../chat/demo/extension-poc/workbench/chatWorkbench.tsx)中股票选择与图表点位的处理。宿主要处理命令已撤销、弹窗未结束或编辑器未就绪等错误。

### 从外部按钮打开插件

在第 2 节的 `CompanyComposer` 中从 React 导入 `useRef`，从命令核心导入 `type ComposerApi`。保留原有的 `catalog` 和 `onSend`，把下面的按钮放在输入框外。按钮也可以放在其他组件中，由宿主把回调传过去。

```tsx
const composer = useRef<ComposerApi>(null);
const { id: pluginId, revision } = customerPlugin.manifest;
const key = { pluginId, revision, commandId: "pick" };

return <>
  <button type="button" onClick={() => composer.current?.invokeCommand(key)}>选择客户</button>
  <CommandComposer ref={composer} catalog={catalog} onSend={onSend}/>
</>;
```

- `invokeCommand(key)` 新触发一次已注册的命令。`reference` 插入固定引用，`picker` 按插件配置打开弹窗，`action` 立即执行。无需模拟键入 `@` 或先聚焦。保留原文和选中文字，引用落在当前选区末尾。返回纯文本的选择器仍按原规则追加到文末。调用不会发送消息。
- `composer.current?.editReference(refId)` 重开当前草稿中 `editable: true` 的选择器。`refId` 来自 `getDraft()` 中目标 `kind: "ref"` 的那一项，或插入引用时返回的 ID。普通选择器用 `initial` 读取原值，确认后原位替换。实时选择器用 `choices` 恢复同组勾选。重复调用 `invokeCommand` 会新建一组。
- 两个方法同步返回 `boolean`。`true` 表示已插入引用、打开选择器或启动动作，异步动作结果由输入框展示。命令不可用或版本不符、目标引用不可编辑、输入框未就绪或禁用、正在组词或发送、已有弹窗或动作运行中时返回 `false`。取消互斥引用替换也返回 `false`。接入方只传当前输入框的回调，切换会话后不要复用旧实例。

历史里可能保存业务值。只需显示时尽量少存。需要恢复敏感数据时可改用受权限保护的业务 ID。资源停用后历史仍能显示原标签，回放不会自动执行旧命令。

<a id="verify"></a>

## 10. 接入时的验收顺序

| 顺序 | 操作 | 预期与排查位置 |
| --- | --- | --- |
| 1 | 不接工作区，发送普通文字和第 2 节的客户引用 | `accept` 各收到一次，客户正文为 `[customer:C01]`，没有结构化命令字段 |
| 2 | 在输入框中文组词、上下键选择、Esc 取消、Shift+Enter 换行 | 组词和选中命令不触发误发。检查 [CommandComposer](composer/CommandComposer.tsx) 和 [CommandMenu](composer/CommandMenu.tsx) |
| 3 | 接目录，发布 Skill，停用再启用 | `@` 随目录变化，`/` 保持内部命令。找不到时查 `workspace.getSnapshot()` 的 `error / unavailable`，再查 `catalog.search({ trigger: "@" })` |
| 4 | 混合发送 Skill、基金和文本 | 对照第 6 节，网络请求含有序 `parts`，没有 `commandDraft`。如果只收到方括号文字，检查 `toCommandRequest` 和序列化层 |
| 5 | 模拟准备失败、交接失败、准备中修改输入、切换会话 | 草稿不丢，旧结果不覆盖新输入，不重复执行业务。确认 `accept` 返回了真实 Promise |
| 6 | 刷新历史，重新编辑，批量回填后撤销 | 引用标签与发送时一致，旧版不能静默变成新版。工作台批量回填一次撤销，实时选择按每次变更撤销 |
| 7 | 连接 MCP，指定一个非默认工具 | 检查 `args.toolName`、服务端实际提供的工具和模型工具调用事件。分别核对 A/B 分支 |

在本仓库根目录运行下面的检查。测试使用模拟接口，不代表公司环境已经联通。

```sh
pnpm check:extensions
pnpm exec vitest run test/features/plugin-command test/features/plugin-management test/features/ai-config/SkillLibrary.test.tsx test/chat/demo/ExtensionPocPage.test.tsx
```

继续阅读可从[统一 Plugin 设计第 23 节](../../../CHAT_TURN_NAVIGATION_DESIGN.md#23-统一-plugin-与输入框-command-设计)进入。第 23.6 节记录当前落地范围，第 23.7 节列出资源行为声明和单独发送资格的后续工作。
