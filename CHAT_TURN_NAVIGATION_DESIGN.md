# Chat Turn Navigation 插件设计记录

> 状态：导航基础能力已实现；本文同时保留历史设计与后续扩展提案。
>
> 初始记录：2026-07-18；进度核对：2026-12-14。
>
> 当前业务入口：`/extension-poc`。实际公共 API 以代码为准，不把历史示例或后续提案视为已实现功能。

## 0. 当前进度与阅读入口

| 内容 | 当前状态 | 详细记录 |
| --- | --- | --- |
| 对话导航轨 | 已实现 Turn 刻度、点击定位、悬浮/键盘焦点预览、可见 Turn 高亮与刻度区滚动；拖动浏览、具体虚拟列表及历史分页接入仍是后续能力 | 第 6、8、10、11 节；`src/core/chat/plugins/chat-turn-navigation/` |
| 聊天工作台 | 已实现左栏折叠、单 Session 生命周期、A/B 后续发送开关、引用和原消息定位 | 第 20.8、21.4 节 |
| 统一 Plugin 与输入框 Command | 已实现统一注册、引用、选择器、即时操作与发送前处理。`/` 查内部功能，`@` 查全部可用命令。内置选股问句和股票列表已接入 | [第 23 节](#23-统一-plugin-与输入框-command-设计) |
| 独立工具机制 | `core/tools` 提供 Registry、React 接入、列表、两级菜单和可选 Dialog。当前输入框使用第 23 节的 `CommandCatalog`，旧迁移顺序仅供回顾 | 第 20.5～20.9、23 节 |
| 正式配置与 Skill 包 | 插件、Skill 和 MCP 服务的详情在工作台展示，新增与编辑使用弹窗。后端通过 Redis 保存发布版本和会话消息。Agent 使用内置投研角色 | 第 23.6、24.10 节 |
| 消息临时编辑 | 已实现当前消息内源码编辑/预览/保存/取消，刷新或卸载恢复原文；引用与 LLM 上下文继续使用原文 | 第 21.5 节 |
| 可选 Pendo 接入 | 已实现通用 Provider、缓冲/清理、业务统计与主动对话事件接口；当前 demo 不自动上传正文 | 第 21.6 节 |
| 单次 AI 响应过程查看 | 已实现独立录制、结束后弹窗、阶段/完整字段详情及 Card 可选入口；DeepSeek 最小工具闭环已通过真实联调。不做搜索和会话级轨迹平台 | 第 22 节 |
| 右侧 Workbench | 已接入 `/extension-poc`。资源注册时指定运行方式，消息图表与工作台共用后台调度器 | [第 24 节](#24-右侧-workbench-首版设计)、第 19 节 |

第 2～5、15～18 节中的产品观察、接口草案及阶段划分保留其原始设计背景；不要据此判断全部能力仍未实现。已落地行为与待办以本节、各节实施记录和当前代码共同核对。

### 0.1 输入框 Command 与右侧 Workbench 进度对照

> 2026-12-13 核对 `/extension-poc`。**输入框 Command 已接通配置、发布、发送和后端解析。右侧 Workbench 已独立实现，资源执行环境与调度见[第 24.9 节](#249-资源执行环境与调度)。** 输入框见[第 23 节](#23-统一-plugin-与输入框-command-设计)，工作台见[第 24 节](#24-右侧-workbench-首版设计)。

| 操作 | 已实现 | 范围 |
| --- | --- | --- |
| 打开菜单 | `/` 仅内部功能，`@` 搜索已启用的内部与外部命令。可用键盘确认或取消 | 选择器支持确认后写入和实时同步，均不会自动发送 |
| 内置股票工具 | Stock Screener 按条件生成可编辑的问句。Stock list 支持搜索、实时勾选和按组重选 A 股 | 股票名单使用 60 只样本。问句和股票代码以正文发送，无实时行情请求 |
| 插件管理 | 已发布的插件、Skill 和 MCP 服务在[管理工作台](#2410-插件管理与聊天示例)中打开详情。新增、编辑和临时草稿使用弹窗 | 后端保存发布版本。插件按 Skill、MCP、Agent、其他分组添加资源 |
| 模型与工具 | 输入框右下角显示 DeepSeek，可用滑条切换 Fast 和 DeepThink，上方是联网搜索、数据分析和文件检索开关 | 仅在当前输入框预览，不影响模型请求、命令目录和 MCP 权限 |
| 发送 | 带版本的插件和命令 ID 随结构化消息提交。后端处理 Skill、基金、内置投研角色和显式 MCP 工具 | 基金目录使用示例数据。用户自定义 Agent 编排仍待实现 |
| 历史 | Redis 保存会话、主分支可见消息及 A/B 独立的模型历史。已发用户消息按快照显示只读标签，重新编辑恢复可操作引用 | 当前工作区为单用户 POC，历史分页和跨设备实时同步待实现 |

#### 独立 Workbench 与聊天接入（第 24 节）

点击左侧「图表示例」可在没有后端时体验消息和工作台的联动。聊天页右上角的分栏按钮也能打开工作台，新标签页保留「季度订单量（示例）」入口。

| 环节 | 已实现 | 边界 |
| --- | --- | --- |
| 工作台 | [独立模块](src/features/workbench/index.ts)管理资源、视图、操作、标签、加载、历史和清理。支持并排、拖动调宽、展开、窄屏覆盖 | 每个实例独立，未接入 Chat 时也能运行。刷新不恢复标签 |
| 运行方式 | 按资源声明 `native`、`worker`、`worker-canvas` 或 `sandbox`。当前可见的标签优先，聊天中的图表预览排在其后 | 每个工作台至多同时计算一个任务。图表最多 10 万行、6 个系列，预览最多 120 行。React 布局和交互仍在页面主线程 |
| 内容 | 聊天区支持消息阅读、图表、经营看板、股票、运行日志、本地文本和网址。插件管理区支持插件、Skill 和 MCP 服务预览 | 网页默认外开，已配置来源可尝试只读预览。远程 UI 模块发布仍按第 19 节规划 |
| 聊天联动 | [会话接入](src/chat/demo/extension-poc/workbench/chatWorkbench.tsx)按来源打开内容，定位原消息，确认后写入选中的股票或数据点 | 打开、切换和重试都不执行模型或重新调用原工具。是否发送仍由用户决定 |

### 0.2 资源、输入框与 Workbench 待办核对

2026-12-13 核对 `/extension-poc`。现有路径已能从已发布资源生成命令，经输入框选择、发送和后端解析进入聊天。回复中的图表与指定 MCP 看板可以在工作台打开，图表选点和股票选择可以写回草稿。下面按实际接入环节归纳待办，优先顺序属于建议。

| 环节 | 已有能力 | 下一步与验收 |
| --- | --- | --- |
| 资源注册（第 23.7 节） | 统一命令注册已可用。[配置表单](src/features/plugin-management/settings/ResourceEditor.tsx)与[提供方](src/features/plugin-management/plugins/providers.ts)分别维护分类、默认命令和行为组合 | 让同一种资源的表单、安装校验与绑定读取同一份声明。新增类型时无需改 Tiptap，服务端仍单独鉴权和校验 |
| Agent（第 21、23.6 节） | 可选择内置投研角色 | 支持用户创建、发布和调用自定义 Agent，固定其 Skill、MCP 版本并校验依赖和执行策略 |
| MCP 与访问权限（第 21、23.6 节） | 已有免认证的 Streamable HTTP、连接测试、工具勾选与模型调用，当前工作区按单用户使用 | 多用户接入前隔离用户与工作区，补授权、凭据托管、撤权及有副作用操作的审批。新发现工具不自动获得调用权限 |
| 输入框目录（第 23.2 节） | `/` 和 `@` 按可用命令检索。[菜单](src/features/plugin-command/composer/CommandMenu.tsx)有无匹配提示，管理页可重试加载 | 在命令菜单内区分无匹配、目录加载失败和待连接。连接或重试完成后重新校验，保留原草稿 |
| 发送与恢复（第 23.3、23.7 节） | [发送准备](src/features/plugin-command/submission.ts)顺序校验引用。结构化请求有 `submissionId` 和服务端去重 | 单独声明引用能否独立发送，解除与 `formatText` 的绑定。补齐网络结果未知时的状态查询与原请求恢复，避免重复触发工具 |
| 工具结果与工作台（第 24.3、24.7 节） | 有通用资源与动作注册。[会话接入](src/chat/demo/extension-poc/workbench/chatWorkbench.tsx)按已知类型打开资源，MCP 仅接入经营看板。当前「加入输入框」支持图表和股票 | 建议先用第二个业务结果验证通用接入。由宿主按结果类型匹配已登记的视图、校验和可选回填动作，保留来源。未匹配的结果留在消息里，重开已有结果不重跑工具 |

**建议优先验证最后一项。** 例如选股工具返回一组股票，消息中提供「在工作台打开」。用户查看结果、勾选部分股票并确认，输入框按选择顺序插入股票引用。现有股票列表支持手动选股与回填，这个例子还需要接入工具实际返回的结果集。完成这一步无需先建远程插件平台。

**按需扩展。** 第 19.14 节的远程插件清单、隔离加载、升级回滚，以及第 24.8 节的跨刷新恢复标签、协作文档和真实终端仍未实施。侧聊已在离线演示入口接入。Skill 版本差异与依赖影响分析、正式行情和基金数据源也可按业务需要安排。当前模型滑条和工具开关按要求仅作 UI 预览。Worker 池和跨标签计算缓存不属于本轮必做项。

## 1. 结论

这个能力应该实现为独立的 View 插件，而不是 Chat Runtime 的组成部分。

推荐的边界如下：

- Runtime 继续只负责 `Turn / Branch / Message / lifecycle`。
- 插件从 Runtime 投影出稳定的用户 Turn 导航项。
- 普通 DOM 列表直接复用 `TurnView` 已有的 `data-turn-id` 定位目标。
- `ChatTurnNavigationRail` 负责导航轨、悬浮预览、点击跳转和拖动浏览。
- 滚动容器和虚拟列表通过 `ChatViewportAdapter` 接入。
- 不修改 `BranchMessageHub`、`FrameSlot`、AG-UI 生命周期或现有 accessibility 状态机。

第一版可以做到 Core Runtime 零改动，直接利用当前已有的：

- `ChatRuntimeSnapshot.turnIds`
- `ChatRuntimeSnapshot.turnsById`
- `ChatTurn.inputMessage`
- `ChatTurn.selectedBranchId`
- `TurnView` 的稳定 `turnId`
- `renderInput` 中的 `context.turnId`

```mermaid
flowchart LR
  Runtime["Chat Runtime<br/>Turn / Branch / Message"] --> Projection["Navigation Projection<br/>稳定 NavigationItem"]
  Projection --> Store["Navigation Store"]
  Viewport["业务滚动容器"] --> Observer["Visibility Tracker<br/>IntersectionObserver"]
  Observer --> Store
  Store --> Rail["ChatTurnNavigationRail"]
  Rail --> Adapter["ChatViewportAdapter"]
  Adapter --> DOM["已挂载 DOM"]
  Adapter --> Virtualizer["业务虚拟列表"]
  Rail --> Preview["Lazy Preview Projection"]
```

## 2. Codex 功能的实际形态

截图左侧的内容并不是按照整篇聊天高度缩放的传统 minimap，而是一个 User Message Navigation Rail：

- 每个标记对应一条用户消息。
- 标记按照导航顺序排列，不要求与正文高度保持严格比例。
- Hover 或键盘 Focus 时显示轻量预览。
- 点击标记跳转到对应的用户消息。
- 按住并拖过多个标记时，可以快速浏览历史位置。
- 当前视口中可见的用户消息标记会进入 active 状态。

### 2.1 证据边界

OpenAI/Codex 公开仓库当前主要包含 CLI、Rust TUI、app-server、协议和 SDK，没有公开 Codex Desktop 的 React UI 源码。因此：

- 公开仓库可以验证稳定的 Thread、Turn、Item ID 和 Item 生命周期。
- 公开仓库不能直接证明 Desktop 导航轨的 React 组件实现。
- 下文涉及导航轨的具体交互，来自对本机 Codex Desktop 生产产物的只读观察。
- 这些观察用于参考设计，不应被当作 OpenAI 对外承诺的稳定 API。

本次只读观察基于 Codex Desktop `26.715.2305.0` 的以下产物：

- `thread-user-message-navigation-rail-CV98s9Os.js`
- `thread-user-message-navigation-rail-CZzXjFhl.css`
- `local-conversation-thread-DW_tok9_.js`
- `thread-scroll-layout-B6SRazaH.js`
- `thread-virtualizer-43g3Bw27.js`

公开仓库参考：

- [ThreadItem 与 UserMessage](https://github.com/openai/codex/blob/56395bddaf26eb2829387ca6a417bf9128e5b239/codex-rs/app-server-protocol/src/protocol/v2/item.rs#L223-L250)
- [Thread、Turn、状态和时间数据](https://github.com/openai/codex/blob/56395bddaf26eb2829387ca6a417bf9128e5b239/codex-rs/app-server-protocol/src/protocol/v2/thread_data.rs#L167-L267)
- [Item started/delta/completed 生命周期](https://github.com/openai/codex/blob/56395bddaf26eb2829387ca6a417bf9128e5b239/codex-rs/app-server/README.md#L1406-L1455)
- [Thread 历史加载](https://github.com/openai/codex/blob/56395bddaf26eb2829387ca6a417bf9128e5b239/codex-rs/app-server/README.md#L493-L510)

### 2.2 观察到的导航项模型

生产产物中的数据结构可以概括为：

```ts
interface NavigationItem {
  id: string;
  turnKey: string;
  isHeartbeat: boolean;
  getLabel(): string;
  getPreview(): {
    response: string;
    outputs: Array<{
      type:
        | "app"
        | "commit"
        | "file"
        | "google-drive"
        | "image"
        | "pull-request"
        | "review"
        | "website";
      label?: string;
    }>;
  };
}
```

需要关注的设计点：

- `id` 和 `turnKey` 稳定，不使用数组 offset 作为身份。
- `getLabel()`、`getPreview()` 是惰性读取，不在所有历史项创建时完成复杂投影。
- Tooltip 最多显示三行回答和少量 output badge。
- Tooltip 不会重新挂载正文中的真实 Card。

### 2.3 Mount 与显示策略

观察到的策略包括：

- 导航轨使用动态 import。
- 等待历史数据完整后再启用。
- 优先通过 `requestIdleCallback({ timeout: 2000 })` 延迟加载。
- 不支持 `requestIdleCallback` 时回退到 `setTimeout(0)`。
- 用户消息少于约四项时不显示。
- 左侧可用空间不足约 `48px` 时不显示。
- 通过 Portal 放到滚动容器的相邻 overlay 层。
- 导航轨最大高度受 viewport 限制，项目过多时导航轨自身滚动。

这些行为说明它是可选的 View Enhancement，而不是 Runtime 必需能力。

### 2.4 当前可见项检测

Codex 使用 `IntersectionObserver`，而不是每次 scroll 都读取全部节点的位置：

- observer 的 root 是聊天滚动容器。
- 通过稳定的数据属性找到 Turn/User Message 对应节点。
- 同时可见多个用户消息时，可以形成一段连续的 active marker。
- DOM 结构变化时才重新登记 observer target。
- 不监听 streaming token 引起的 `characterData` 变化。

当前普通 DOM 跳转直接使用 `TurnView` 的 `data-turn-id`；只有 active marker 观察功能需要维护 observer target。

### 2.5 Click、Hover 与 Scrub

观察到的交互：

- 点击已挂载目标时，平滑滚动到目标顶部。
- 跳转结束后，对用户消息做短暂背景 highlight。
- `prefers-reduced-motion` 开启时取消或缩短动画。
- Hover/Focus 时只显示一个共享 Tooltip。
- pointer down 后使用 `setPointerCapture`。
- pointer move 时通过 `elementFromPoint()` 找到经过的 marker。
- Scrub 跨过新 marker 时采用即时跳转，不重复启动平滑动画。
- pointer up、cancel、lost capture 使用同一条 cleanup 路径。
- Scrub 完成后抑制紧随其后的 click，避免重复滚动。

### 2.6 虚拟列表兼容

Rail 本身不负责虚拟化。

目标已经挂载时，直接定位 DOM；目标未挂载时，调用宿主提供的 reveal 方法：

1. 根据 `turnId/turnKey` 请求虚拟列表滚动到目标。
2. 等待目标 Turn 挂载。
3. 获取具体用户消息 Anchor。
4. 完成最终位置修正和 highlight。

这个边界很重要：插件提供导航协议，业务自己的虚拟列表决定如何 reveal item。

## 3. 与当前 Chat Core 的对应关系

### 3.1 当前已经具备的能力

当前 `ChatRuntimeView` 按稳定 `turnId` 渲染 `TurnView`：

```tsx
turnIds.map((turnId) => (
  <TurnView key={turnId} turnId={turnId} />
))
```

当前 `TurnView` 已经提供：

```tsx
<article data-turn-id={turn.id}>
  {turn.inputMessage && renderInput && (...)}
</article>
```

并且 `renderInput` 能拿到：

```ts
props.context.turnId
props.message.id
```

因此导航插件可以按 Turn 建立索引，不需要改动 Runtime 状态机。

### 3.2 不应该使用的边界

`FrameSlot` 不适合作为这个功能的 Anchor：

- `FrameSlot` 是 Core 与 AI Card 之间的边界。
- 用户导航轨索引的是 Turn 的用户输入。
- AI streaming 会持续更新 Frame，而历史导航项不应该跟随更新。

`RuntimeFocusController` 也不应该管理 Rail：

- 它负责 transcript 内消息组的上下键导航。
- Rail 是独立的 `<nav>`。
- Rail 应放在 transcript focus root 外，避免两套 ArrowUp/ArrowDown 语义冲突。

`ChatExtensionStore` 不适合作为插件主 Store：

- 不应在其中保存 `HTMLElement`、Observer 或滚动状态。
- 外部 Rail 未必能取得 `ChatRuntimeView` 内部自动创建的 ExtensionStore。
- 它可以作为可选 metadata bridge，但不是插件生命周期基础。

## 4. 推荐目录结构

建议先作为独立可选模块开发，成熟后可以发布成单独包：

```text
src/plugins/chat-turn-navigation/
  contracts.ts
  NavigationStore.ts
  createRuntimeNavigationSource.ts
  createDomViewportAdapter.ts
  useChatTurnNavigation.ts
  ChatTurnNavigationRail.tsx
  ChatTurnNavigationTooltip.tsx
  styles.css
  index.ts
```

后续如果发布成包，可以使用类似：

```text
@chat-runtime/chat-turn-navigation
```

插件代码不应放在 `src/core/chat/runtime` 下。

## 5. 建议的公共契约

以下保留初版契约草案；当前已经导出导航 API，实际类型与签名见 `src/core/chat/plugins/chat-turn-navigation/contracts.ts` 和 `index.ts`，不要直接将历史示例当作接入代码。

```ts
import type { Message } from "@ag-ui/client";
import type { ReactNode } from "react";
import type {
  ChatBranch,
  ChatRuntime,
  ChatTurn,
} from "../../core/chat";

export interface ChatTurnNavigationPreview {
  title: ReactNode;
  body?: ReactNode;
  outputs?: readonly ChatTurnNavigationOutput[];
  ariaLabel: string;
}

export interface ChatTurnNavigationOutput {
  type: string;
  label?: string;
}

export interface ChatTurnNavigationItem {
  id: string;
  turnId: string;
  messageId: string;
}

export interface ChatViewportAdapter {
  getScrollElement(): HTMLElement | null;

  revealItem(
    item: ChatTurnNavigationItem,
    options: {
      behavior: ScrollBehavior | "instant";
      align: "start" | "center";
    },
  ): void | Promise<void>;
}

export interface ChatTurnNavigationController {
  readonly store: ChatTurnNavigationStore;
  readonly viewportAdapter: ChatViewportAdapter;
  getPreview(item: ChatTurnNavigationItem): ChatTurnNavigationPreview | undefined;
  subscribePreview(item: ChatTurnNavigationItem, listener: () => void): () => void;
  navigate(item: ChatTurnNavigationItem): void;
}

export interface UseChatTurnNavigationOptions<
  TInput,
  TMessage extends Message,
> {
  runtime: ChatRuntime<TInput, TMessage>;
  viewportAdapter?: ChatViewportAdapter;
  includeTurn?: (turn: ChatTurn<TMessage>) => boolean;
  getPreview?: (context: {
    turn: ChatTurn<TMessage>;
    inputMessage: TMessage;
    selectedBranch?: ChatBranch<TMessage>;
    selectedMessages?: readonly TMessage[];
  }) => ChatTurnNavigationPreview;
  onUserNavigate?: (item: ChatTurnNavigationItem) => void;
}
```

### 5.1 为什么 Preview 使用回调

Core 不理解业务消息内容，Preview 的文案、图标和 output 类型应该由用户投影：

- 插件负责何时读取和显示。
- 用户负责把 Message 转换为轻量 PreviewModel。
- 不允许直接把真实 User Card 或 AI Card 作为默认 Preview。

## 6. DOM 定位与接入

普通消息列表直接复用 `ChatRuntimeView` 已有的 `article[data-turn-id]`，不再增加 Anchor、Provider 或 Input Renderer Helper。

默认 Adapter 只在用户点击 marker 时执行一次 DOM 查询并调用 `scrollIntoView()`。虚拟列表、固定头部偏移和严格滚动隔离由业务传入自定义 `viewportAdapter`。

```tsx
const navigation = useChatTurnNavigation({
  runtime,
  getPreview: createBusinessPreview,
});

<div className="chat-shell">
  <div className="chat-viewport">
    <ChatRuntimeView
      runtime={runtime}
      renderer={renderer}
      renderInput={renderUserCard}
    />
  </div>

  <ChatTurnNavigationRail navigation={navigation} />
</div>
```

## 7. Navigation Projection

### 7.1 订阅范围

Projection 只应该订阅导航拓扑：

```ts
interface NavigationTopology {
  turnIds: readonly string[];
  turnsById: ChatRuntimeSnapshot["turnsById"];
}
```

更精确的实现可以只保留：

- `turnIds`
- 每个 Turn 的对象引用
- `inputMessage` 或 `inputMessage.id`
- `selectedBranchId`，仅当 Preview 策略需要时

不要让导航列表常驻订阅所有历史 Branch `messageReader`。最新 AI 消息 streaming 时，历史 marker 不应该重新渲染。

### 7.2 Item 创建规则

当前 Runtime 是一轮一个可选 `inputMessage`，因此默认规则是：

- 有 `inputMessage`：创建一个导航项。
- AI-only Turn：不创建用户消息导航项。
- User Error Turn：默认创建，可以通过 `includeTurn` 过滤。
- 删除 Error Turn：移除对应 marker，不影响其他 marker 身份。
- AB Turn：仍然只有一个用户 marker，不按 Branch 创建两个 marker。

稳定 ID 建议：

```ts
const itemId = `${turn.id}:${turn.inputMessage.id}`;
```

不要使用：

```ts
const itemId = String(turnIndex);
```

### 7.3 Item 缓存

可使用 `Map<turnId, CacheEntry>` 或 `WeakMap<ChatTurn, NavigationItem>`：

```ts
interface CachedNavigationItem {
  turn: ChatTurn;
  inputMessage: Message;
  item: ChatTurnNavigationItem;
}
```

当 `turn` 和 `inputMessage` 引用未变化时复用 Item，避免 Runtime snapshot 更新造成所有 marker 换引用。

## 8. Preview 读取策略

### 8.1 默认策略

Preview 应该在 Hover/Focus 时惰性读取：

1. 从当前 Runtime snapshot 读取目标 Turn。
2. 读取 `turn.inputMessage` 作为标题。
3. 找到 `selectedBranchId`。
4. 只读取该 Branch 的 `messageReader`。
5. 由用户 `getPreview()` 转换为轻量模型。

### 8.2 Streaming 中的 Preview

默认可以在 Tooltip 打开时读取一次，不要求跟随每个 token 更新。

如果产品要求 Tooltip 展示正在 streaming 的内容：

- 只订阅当前 hovered item 对应的一个 Branch reader。
- Tooltip 关闭后立即退订。
- 高频通知按 animation frame 合并。
- 不允许因此订阅整个历史列表。

### 8.3 AB 模式

AB 模式下一个 Turn 仍然只有一个用户 marker。

Preview 默认展示当前 `selectedBranchId` 的回答。如果尚未选择，推荐二选一：

- 展示“有 N 个回答可供比较”的轻量摘要。
- 由业务 `getPreview` 明确决定展示方式。

不要静默选择第一个 Branch，否则 Preview 与页面的选择状态可能不一致。

## 9. `ChatTurnNavigationRail` 设计

### 9.1 基础结构

```tsx
<nav aria-label="User messages">
  {items.map((item, index) => (
    <button
      key={item.id}
      type="button"
      aria-label={`Jump to user message ${index + 1}`}
      aria-current={activeIds.has(item.id) ? "true" : undefined}
    />
  ))}
</nav>
```

建议：

- 使用原生 button。
- Rail 只创建一个 Tooltip Portal。
- 当前 hovered/focused marker 通过 `aria-describedby` 关联 Tooltip。
- 支持 `focus-visible`。
- 支持 `prefers-reduced-motion`。
- Rail 放在 `RuntimeFocusController` 管理范围之外。

### 9.2 Marker 排列

第一版使用等距 marker，不要按照全文高度比例实时计算位置。

原因：

- streaming 会持续改变正文高度。
- 高度比例 minimap 会导致所有 marker 持续移动。
- 等距用户消息索引更稳定，也更适合快速 scrub。

Marker 较多时：

- Rail 设置最大高度。
- Rail 自身可滚动。
- Active marker 进入视野时仅滚动 Rail，不影响聊天正文。

### 9.3 邻近 Marker 动画

可以使用 CSS `:has()` 完成 hover 邻近放大，避免 JS 在 pointermove 中重算所有邻居：

```css
.marker:has(+ .marker:hover),
.marker:hover + .marker {
  transform: scaleX(1.7);
}
```

实际实现可以扩展到相邻两到三项，但应提供不支持 `:has()` 时的普通样式。

## 10. Visibility Tracker

`ChatTurnNavigationRail` 内部使用一个共享 `IntersectionObserver`，以 `viewportAdapter.getScrollElement()` 返回的聊天滚动容器为 root，观察现有 `TurnView` 的整个 `[data-turn-id]` 区域（用户输入和 A/B 回复），而不是只观察用户气泡。Turn 与视口有实际面积交集时，其刻度进入可见态；超长回复滚动到中间时仍保持对应刻度高亮。

```ts
const observer = new IntersectionObserver(handleEntries, {
  root: viewportAdapter.getScrollElement(),
  threshold: [0, 0.000001],
});
```

可见 `turnId` 集合只保存在 Rail 内部，不写入 Runtime 或导航 items。多个 Turn 同时可见时，对应多个刻度同时设置 `data-visible="true"` 和 `aria-current="true"`；页面通过 `data-visible` 加深刻度颜色，悬浮放大与预览仍独立工作。集合未变化时不更新状态。

Rail 挂载、导航 items 或 adapter 变化时同步观察目标；一个 `MutationObserver` 仅在增删 Turn 容器时重新同步，避免正文流式更新触发全量 DOM 查询：

- 新增：`observer.observe(element)`。
- 删除：`observer.unobserve(element)`。
- adapter 或 items 改变：重建 observer；DOM 容器被替换时，宿主应同步更新 adapter。
- dispose：`observer.disconnect()`。

未提供滚动容器（默认 DOM adapter 返回 `null`）时不启用可见态检测，点击跳转、悬浮预览仍可使用。`/extension-poc` 已提供自定义 adapter，因此直接获得滚动高亮，无需新增页面包装或修改 Runtime。

不应：

- 每个 marker 创建一个 observer。
- 每次 scroll 遍历所有 Turn 并调用 `getBoundingClientRect()`。
- 监听 streaming 内容的 `characterData` mutation。

## 11. 滚动适配器

### 11.1 普通 DOM 列表

默认 adapter 可以限定在指定 scroll container 内计算位置：

```ts
element.scrollIntoView({
  behavior: "smooth",
  block: "start",
  inline: "nearest",
});
```

这比无条件调用全局 `element.scrollIntoView()` 更可控，不会意外滚动页面外层容器。

### 11.2 虚拟列表

业务虚拟列表通过自定义 adapter 处理：

```ts
const virtualizedAdapter: ChatViewportAdapter = {
  getScrollElement: () => virtualList.getScrollElement(),
  revealItem: async ({ item, element }, options) => {
    if (element) {
      scrollMountedElement(element, options);
      return;
    }

    await virtualList.scrollToKey(item.turnId, {
      align: options.align,
    });
    await waitForAnchor(item.turnId);
  },
};
```

插件不负责：

- 估算 Turn 高度。
- overscan。
- 历史分页。
- 虚拟列表的 anchor compensation。

### 11.3 与自动跟随最新消息的关系

用户通过 Rail 跳转历史位置时，宿主的“自动跟随最新消息”必须暂停，否则新的 streaming token 会立即把视口重新拉到底部。

这个策略仍由宿主 Scroll Controller 管理。插件可以提供通知：

```ts
onUserNavigate?: (item: ChatTurnNavigationItem) => void;
```

但不应把 follow-latest 状态放进 Chat Runtime。

## 12. 调度与清理

不要使用依赖闭包布尔值的：

```ts
let active = true;
```

优先保存可取消的真实调度句柄：

```ts
function scheduleFrame(callback: FrameRequestCallback) {
  const frameId = requestAnimationFrame(callback);
  return () => cancelAnimationFrame(frameId);
}
```

如果存在 fallback，统一返回 cancel：

```ts
function scheduleVisualUpdate(callback: () => void) {
  if (typeof requestAnimationFrame === "function") {
    const frameId = requestAnimationFrame(() => callback());
    return () => cancelAnimationFrame(frameId);
  }

  const timeoutId = setTimeout(callback, 16);
  return () => clearTimeout(timeoutId);
}
```

事件监听可以使用单个 `AbortController` 集中清理：

```ts
const controller = new AbortController();
element.addEventListener("pointermove", onPointerMove, {
  signal: controller.signal,
});

return () => controller.abort();
```

需要统一清理：

- animation frame / timeout。
- IntersectionObserver。
- ResizeObserver。
- pointer capture。
- Tooltip portal 状态。
- Runtime topology subscription。
- hovered Branch reader subscription。

## 13. 性能约束

必须满足：

1. 所有 marker 共享一次 Runtime topology 订阅。
2. 最新 AI streaming 不重建历史 NavigationItem。
3. 默认 DOM 跳转只在用户点击时查询目标 Turn。
4. Tooltip 不挂载真实业务 Card。
5. 只有 hovered/focused Preview 可以临时读取 Branch messages。
6. 不对整个消息历史做深拷贝。
7. 不在每个 token 后重新测量所有 Turn。
8. 不维护额外的 DOM element registry。
9. 几何测量和 Tooltip 跟随位置按 frame 合并。
10. stable key 使用 `turnId/messageId`，不使用 offset。

预期的数据更新范围：

| 事件 | Navigation list | Marker | Tooltip |
| --- | --- | --- | --- |
| 最新 AI token | 不更新 | 不更新 | 仅 hovered live preview 可选更新 |
| 新增 Turn | 追加一个 item | 新增一个 marker | 不更新 |
| 删除 Error Turn | 删除对应 item | 删除对应 marker | 目标被删时关闭 |
| 切换 AB branch | item 身份不变 | 不更新 | 打开时更新 preview |
| 历史 Card 内部 state | 不更新 | 不更新 | 不更新 |
| 用户滚动 | 不更新 items | 更新 active 状态 | 必要时重新定位 |

## 14. Accessibility 约束

- Rail 使用 `<nav aria-label="User messages">`。
- Marker 使用 `<button type="button">`。
- 当前可见 marker 使用 `aria-current="true"`。
- Tooltip 同时支持 hover 和 focus。
- Tooltip 通过 `aria-describedby` 与当前 marker 关联。
- 支持 `prefers-reduced-motion`。
- 不修改 transcript 内现有 roving tab index。
- 不把 marker 注册为 `RuntimeFocusGroup`。
- 如果增加快捷键，应该限定在 Rail 获得焦点时，避免抢占消息列表的上下键。

### 14.1 Transcript focus lifecycle

`RuntimeFocusGroup` enters inner interaction mode only when Enter targets the group container itself; Enter bubbling from a business control retains that control's native behavior. Moving focus within the group preserves inner mode; moving outside resets it without pulling focus back. Escape exits inner mode and focuses the group container. Existing inner-mode Tab suppression and arrow-key navigation remain unchanged.

`InnerFocusManager` reconciles controls on its own renders and observes child-only DOM updates with a scoped `MutationObserver`. Added and replaced controls receive the current mode's tabindex; removed controls release their saved attributes and references. Relevant attribute changes (`tabindex`, `href`, `disabled`, `hidden`, `aria-hidden`, `inert`, `contenteditable`, `role`) are reconciled as well. Text-only streaming and the manager's own tabindex writes do not trigger another scan.

When the focused control disappears, navigation recovers to a remaining control or the group container only if focus has not moved to another UI. Business actions that open a dialog or focus an input must not be followed by forced refocusing. Disabling or unmounting the manager disconnects its observer and restores saved tabindex values. These responsibilities stay in the existing accessibility components, not the chat Runtime or navigation Rail.

## 15. 分阶段实施建议

以下保留初版阶段拆分。Phase 1 基础导航以及 Phase 2 的可见态、Hover/Focus Preview 已落地；已选分支优先的 A/B 预览也已接入。其余条目仍需按实际代码核对，不表示整个 Phase 2/3 已完成。

### Phase 1：基础导航

- Navigation contracts。
- `useChatTurnNavigation` Controller 和独立 Store。
- Runtime topology projection。
- 普通 DOM viewport adapter。
- Rail marker 和点击跳转。

### Phase 2：完整交互

- IntersectionObserver active range。
- Hover/Focus Preview。
- Pointer scrub。
- 跳转 highlight。
- reduced motion。
- idle/dynamic mount。
- 窄 gutter 和最少 item 数量判断。

### Phase 3：扩展能力

- 虚拟列表 adapter。
- 历史分页联动。
- AB Preview 策略。
- output badges。
- 可选快捷键。
- 超长导航轨的 marker windowing。

## 16. 回归测试清单

### Projection

- 一个有 User Input 的 Turn 只生成一个 item。
- AB Turn 不按 Branch 重复生成 item。
- AI-only Turn 默认不生成 item。
- User Error Turn 可生成并可通过 filter 排除。
- Error Turn 删除后历史 item identity 保持稳定。

### Streaming 性能

- 最新消息 streaming 时，历史 marker render count 不增加。
- 最新消息 streaming 时，历史 Preview 不被重新计算。
- Tooltip 不会 mount 真实 Card，也不会执行 Card 的 Effect/API。
- 仅 live hovered preview 可以按帧更新。

### Scroll

- 已挂载目标直接跳转。
- 未挂载目标调用 virtualizer adapter。
- 点击导航后通知宿主暂停 follow-latest。
- Scrub 不会在 pointerup 后重复触发 smooth click。
- pointercancel/lostpointercapture 能完整清理。

### Observer 与生命周期

- Turn DOM 新增后开始 observe。
- Turn DOM 删除后 unobserve。
- Controller 卸载后 disconnect observer 并取消所有 frame。
- dispose 后不会继续更新 Store。

### Accessibility

- Rail 和 marker 具有正确 role/name。
- active marker 具有 `aria-current`。
- focus marker 时可以读取 Preview。
- reduced motion 下不执行平滑滚动和 highlight 动画。

## 17. 当前不做的内容

本设计不包含：

- 修改 Runtime 状态机。
- 修改 AG-UI 生命周期。
- 修改 `BranchMessageHub`。
- 修改 `FrameSlot`。
- 修改现有 accessibility/InnerFocusManager。
- 内置消息列表虚拟化。
- 管理用户设置的聊天窗口高度。
- 将 Preview、activeTurnId 或 scrollTop 写入 Runtime snapshot。
- 把 DOM element 存进 `ChatExtensionStore`。

## 18. 最终建议

初版建议的最小闭环已经落地：

```text
useChatTurnNavigation Controller
  + Runtime Topology Projection
  + DOM Viewport Adapter
  + Rail Click Navigation
```

该闭环利用现有 Runtime 数据和 DOM 定位能力，保持导航与 Runtime 生命周期分离。

Preview 和 IntersectionObserver 可见态已经补齐；Scrub、具体虚拟列表及历史分页适配继续作为独立后续能力，不将滚动、观察器、Tooltip、虚拟化和 accessibility 耦合为同一套状态。

## 19. 远程 Workbench UI 插件扩展方案

> 2026-09-01 初稿，2026-12-13 修订。原计划保留的多框架 UI、文件、浏览器、终端和远程部署能力仍然适用。工作台本体及首版范围见[第 24 节](#24-右侧-workbench-首版设计)。本节只讨论需要独立交付 UI 的扩展，尚未实现远程插件加载。

### 19.1 核心结论

**工作台先定义资源协议，远程 UI 作为一种可选的展示方式接入。** 插件独立构建和发布，宿主只登记经过审核的版本、来源、资源类型及允许的交互。普通文件、网页、内置视图、工具结果都能在没有远程 SDK 的情况下打开。

业务方可以使用 React、Vue、Svelte 或原生 DOM。需要动态加载的业务代码统一在隔离页面内运行，包含入口模块、依赖、样式、`activate` 和 `mount`。工作台所在页面只运行随宿主发布的受信代码。这样即使某个远程版本发生错误，也能由宿主销毁该页面、停用版本或回滚。

```mermaid
flowchart LR
  Manifest["校验发布清单"] --> Registry["登记允许的视图"]
  Registry -->|"首次打开"| Host["宿主创建隔离页面"]
  Host -->|"授予必要能力"| Bridge["页面内 SDK"]
  Bridge -->|"报告状态与选区"| Host
  Bridge --> Module["隔离页内加载并挂载"]
  Host -->|"关闭"| Revoke["撤销通道并销毁页面"]
```

### 19.2 展示方式和运行位置

本节保留远程 UI 方案的选型边界。[第 24.9 节](#249-资源执行环境与调度)给出了已实现的本地注册协议。**运行位置由宿主选择。** 只有随宿主发布的资源提供方可指定执行方式。插件清单、模型输出、工具结果与 URL 均不能自行指定组件或脚本入口。

| 技术 | 适用场景 | 边界 |
| --- | --- | --- |
| 宿主声明式渲染 | 图表、表格、表单、Markdown、只读结果 | 优先。按白名单校验数据、大小和动作，宿主创建 UI，禁止 HTML、脚本和任意组件名直接执行 |
| 独立框架与远程 ESM | 单独发布的复杂业务 UI | 在隔离页面内按版本加载入口。仅本地随宿主发布的组件可在宿主直接渲染 |
| Web Component 与 Shadow DOM | 多技术栈、样式和结构封装 | 仍与所在页面共享 JavaScript 权限。远程组件在隔离页面注册，Shadow DOM 只用于样式封装 |
| Worker 与宿主渲染 | 大数据计算、转换、检索 | 受控计算可取消、限量、超时终止。Worker 不直接操作 DOM，仍有网络等能力，不能承担任意第三方代码的完整隔离 |

声明式视图只描述允许的数据和动作。例如一份表格可声明列、行和「打开详情」，业务方无需把 React 组件交给宿主。

```ts
interface PluginView {
  type: "chart" | "table" | "form" | "markdown" | "layout"
  title: string
  content: readonly ViewNode[]
  actions?: readonly ViewAction[]
}
```

**已有网站和 MCP App 是两类接入。** 网站只提供 URL 时，按第 24.6 节决定预览或外开。MCP App 的 UI 资源、工具结果与选区使用 [MCP Apps 的消息协议](https://modelcontextprotocol.io/extensions/apps/overview)。两者均无需打包成远程 ESM。业务视图根据需要上报选区，宿主按能力展示操作。只有接入聊天的宿主才需要「加入输入框」。

### 19.3 标准边界

以下部分使用 Web 平台标准：

- ESM `import` / `export`。
- 在独立隔离页面内动态 `import(url)`。
- HTTPS、CORS 和浏览器缓存。
- 可选的 Import Maps、Shadow DOM 和 Web Components。

以下部分是本项目需要定义和维护的插件协议，不存在可以直接复用的统一行业标准：

- `plugin.json` Manifest 格式。
- `activate()` / `dispose()` 生命周期。
- Renderer 注册与 `mount()` / `unmount()` 契约。
- Plugin API、权限和事件协议。
- 选区、来源、打开请求和消息格式。
- `apiVersion` 兼容、禁用、升级与回滚规则。

实现可以借鉴 single-spa Parcel 的生命周期和 Module Federation 的远程加载设计，但第一版不需要引入完整微前端框架。

### 19.4 SDK 分层

建议把业务开发能力拆成独立包：

```text
@chat-runtime/plugin-types   纯类型和协议
@chat-runtime/plugin-sdk     definePlugin、注册、事件和宿主能力封装
@chat-runtime/plugin-react   可选 React hooks/Provider
@chat-runtime/plugin-ui      可选统一主题和基础 UI 组件
@chat-runtime/plugin-cli     可选开发、构建、Manifest 校验工具
```

业务方安装这些包只影响自己的构建。宿主不安装业务插件，业务插件也不进入宿主首屏 bundle。

Plugin SDK 应保持轻量，并以 `apiVersion` 而不是具体 Runtime 类型作为兼容边界。插件不能直接取得：

- `ChatRuntime` 实例。
- 宿主 Zustand Store。
- Message Queue 内部结构。
- Workbench 内部 Controller。
- 其他插件的状态或 DOM。

### 19.5 插件入口与生命周期

插件入口建议导出标准模块，而不是只导出一个 React Component：

```ts
export interface RemotePluginModule {
  readonly id: string;
  readonly apiVersion: string;

  activate(
    api: PluginAPI,
  ):
    | void
    | (() => void)
    | Promise<void | (() => void)>;
}
```

业务插件示例：

```ts
import { definePlugin } from "@chat-runtime/plugin-sdk";
import { mountOrderPanel } from "./OrderPanel";

export default definePlugin({
  id: "order-plugin",
  apiVersion: "1",

  activate(api) {
    const unregister = api.ui.registerRenderer({
      type: "order-detail",
      mount: mountOrderPanel,
    });

    return () => unregister();
  },
});
```

隔离页面的加载器显式调用 `activate()`，管理注册、错误和卸载。主页面只接收校验后的状态事件。

### 19.6 Framework-neutral Renderer

Renderer 不直接要求 React Component，而是使用与框架无关的 mount 协议：

```ts
export interface RemoteRenderer<TTarget = WorkbenchTarget> {
  readonly type: string;

  mount(options: {
    container: HTMLElement;
    target: TTarget;
    api: RendererPluginAPI;
  }): void | (() => void) | Promise<void | (() => void)>;
}
```

这里的 `container` 属于隔离页面。业务方可以在 `mount()` 内自行创建 React root、Vue app 或其他 UI 实例。关闭 Card/Tab、切换版本或销毁 Workbench 时，隔离页调用返回的清理函数，外层独立回收容器。

React 插件示例：

```tsx
import { createRoot } from "react-dom/client";

export function mountOrderPanel({ container, target, api }) {
  const root = createRoot(container);

  root.render(
    <OrderPanel
      orderId={target.id}
      onSelectionChange={(ids) => api.ui.setSelection({ kind: "order", ids })}
    />,
  );

  return () => root.unmount();
}
```

这个边界避免宿主依赖业务方的 React 版本，也允许非 React 团队接入。

### 19.7 Plugin API

`activate` 和 `mount` 获得的对象只在当前隔离页面内有效。下例省略主题和语言等展示能力。类型定义见第 24.3 节。

```ts
interface PluginAPI {
  readonly ui: {
    registerRenderer(renderer: RemoteRenderer): () => void
  }
}

interface RendererPluginAPI {
  readonly ui: {
    setSelection(selection: WorkbenchSelection | null): void
    requestOpen(target: WorkbenchTarget): void
  }
}
```

- `registerRenderer` 在隔离页内关联视图名与挂载函数。宿主只接收声明及就绪状态，函数、DOM 和框架实例都留在页内。
- 每次挂载由宿主绑定实例、来源、版本和权限。上报选区不会触发写入，打开请求也必须经过宿主检查。子页不能指定自己的权限、当前会话、目标标签或执行脚本。
- 移除原草案中默认提供的直接发消息、订阅聊天和修改草稿能力。应用需要联动时由外部适配器提供受控动作。关闭后即使插件的清理函数失败，宿主仍会从外部撤销连接。

### 19.8 Manifest 与运行时配置

Manifest 建议使用版本化、可缓存的静态 JSON：

```json
{
  "id": "order-plugin",
  "name": "Order Plugin",
  "version": "1.3.2",
  "apiVersion": "1",
  "entry": "./entry-a8d721.js",
  "renderers": ["order-detail"],
  "permissions": [
    "ui.registerRenderer",
    "ui.requestOpen",
    "ui.setSelection"
  ]
}
```

宿主侧运行时配置只需要保存 Manifest 地址以及启用状态：

```ts
interface RemotePluginConfig {
  readonly manifestUrl: string;
  readonly enabled: boolean;
  readonly config?: Readonly<Record<string, unknown>>;
}
```

加载顺序：

1. 获取并校验 Manifest。
2. 检查 plugin id、`apiVersion`、来源和权限。
3. 将 Manifest 中的 Renderer type 登记为 lazy placeholder。
4. 用户首次打开对应 Renderer 时，宿主创建隔离页面。页面内的加载器在握手通过后执行 `import(entryUrl)`。
5. 创建 scoped Plugin API 并调用 `activate()`。
6. 确认插件实际注册了声明的 Renderer。
7. 仅在同一隔离实例中按版本缓存加载 Promise，避免并发重复加载。
8. 禁用、升级或销毁时执行 Renderer cleanup 和 plugin dispose。

### 19.9 构建与部署

业务方可以使用 Vite、Rollup、Webpack、Rspack 或其他支持 ESM 的构建工具。这里使用 Vite 的 library/build 配置只是为了生成 ESM 入口，并不表示插件需要发布成 npm library。

典型产物：

```text
dist/
  plugin.json
  entry-a8d721.js
  chunks/
    order-panel-831ca2.js
  assets/
    style-d82691.css
```

必须完整部署整个 `dist`，保留相对路径，因为 entry 可能继续加载 chunk 和 assets。

推荐部署结构：

```text
https://plugins.example.com/order-plugin/
  latest.json
  versions/
    1.3.2/
      plugin.json
      entry-a8d721.js
      chunks/
      assets/
```

部署目标可以是 Nginx、S3/CloudFront、Azure Blob/CDN、Cloudflare R2/Pages 或其他静态资源服务。需要满足：

- 全站 HTTPS。
- JavaScript 返回正确的 `Content-Type`。
- CORS 只允许需要加载插件的宿主 Origin。
- hash/version 资源使用长期 immutable cache。
- `latest.json` 使用短缓存或显式重新验证。
- 已发布版本不可覆盖，保证可回滚和会话可复现。
- Manifest 的相对 `entry` 必须以 Manifest URL 为基准解析，不能以宿主页面 URL 为基准。

### 19.10 依赖与体积策略

引入隔离加载器后，插件可以把 React 和依赖打进远程产物。

- 不增加宿主首屏 bundle。
- 只有实际打开插件时才产生下载和内存成本。
- 不会因为共享 React 产生早期的宿主/插件版本耦合。

配套策略：

- 按需加载并缓存同一版本的 import Promise。
- 预加载仅用于已通过授权的静态资源，悬浮和搜索不会启动远程页面或插件。
- 插件关闭时必须 unmount，但已下载模块通常保留浏览器缓存。
- 大型编辑器、图表和数据资源由插件内部继续 lazy load。

只有在插件数量足够多、重复框架体积已经成为明确问题后，再评估 Module Federation 或 Import Maps 共享 React。不要在第一版提前引入共享依赖协商。

### 19.11 样式、Portal 与宿主联动

隔离页面内的宿主节点可以创建 Shadow Root 来减少 CSS 冲突。

```ts
const shadowRoot = host.attachShadow({ mode: "open" });
const mountPoint = document.createElement("div");
shadowRoot.appendChild(mountPoint);
```

需要注意：

- Shadow DOM 只是样式和 DOM 封装，不是安全边界。
- 插件需要从 SDK 获取 theme tokens，不能假设宿主 CSS 可以穿透 Shadow Root。
- 插件的弹窗、提示和菜单挂载在隔离页内。工作台的关闭、重试和授权操作由外部宿主渲染。
- 插件主动报告 `WorkbenchSelection`。Workbench 不读取插件内部 DOM。外部宿主按需注册选区操作。

### 19.12 安全边界

远程模块与加载它的页面共享 JavaScript 权限。把 `import(entryUrl)` 放在 Chat 页会让远程模块能够访问页面对象。只给它一个小 API 或改用 Shadow DOM 都无法消除这种权限。首版使用[第 24 节](#24-右侧-workbench-首版设计)的隔离与故障恢复约束。

- 发布时校验 HTTPS 来源、固定版本、完整性、依赖来源、`apiVersion` 和权限。启用、停用和回滚由宿主控制。运行时按当前用户授权再收窄权限。
- 只在隔离环境启动插件加载器。注册、就绪和选区事件均受来源与实例校验，能力按标签授予。业务视图不能直接访问 Chat 的 DOM、凭据、Store、Runtime 或发送队列。
- 监听初始化超时、脚本失败、断连和资源占用。销毁不依赖远端回复。无法满足隔离等级时退回只读数据、外部打开或拒绝加载。

### 19.13 与 Runtime Core 的边界

`ChatRuntimeSnapshot`、`BranchMessageHub`、`FrameSlot`、Agent Adapter 协议和 Message Queue 保持原样。独立 Workbench 不订阅它们。需要的消息定位和引用写入由聊天接入层提供。远程加载能力将来作为工作台的资源提供方接入，不单独维护一套标签、焦点或历史。

### 19.14 分阶段实施建议

1. 第 24 节的独立工作台和按资源分配的计算任务已接入。独立挂载、任务抢占、重试、视图失败与聊天侧故障恢复均有测试。
2. 首版已接入有限的网页预览和 MCP 经营看板。扩大可用范围前逐个核对来源、权限、生命周期和降级路径。端点注册不授予 UI 执行权限。
3. 有独立部署需要时，再按本节引入版本化清单、隔离页内的 SDK、加载器、注册和卸载。用一个独立发布的示例验证禁用、更新和回滚。
4. 按真实数据决定是否需要 SDK CLI、联调工具、性能监控、预加载和共享依赖。业务命令与 UI 可来自同一插件，但注册、权限和生命周期分别管理。

### 19.15 最终建议

统一资源定位、交互与关联。每种内容按实际风险选择运行环境。工作台向宿主暴露稳定的小接口，后续替换远程模块构建或加载方式时，不改变宿主打开资源和处理选区的方式。

## 20. 统一扩展目录、可配置 Agent 与 Composer 调用

> 旧版方案与实施记录。本节的四类入口、单选覆盖、默认预览和迁移顺序仅用于回顾旧版。新的输入框交互以[统一 Plugin 设计](#23-统一-plugin-与输入框-command-设计)为准。

> 设计补充：2026-09-26。承接第 19 节的 Workbench Plugin Host，不替代 Chat Runtime，也不把 Agent、Skill、MCP 和 UI Plugin 合并成同一种执行对象。

### 20.1 层级与职责

```text
应用 / 用户配置
  └─ Extension Catalog（安装、启停、权限、版本、可见性）
       ├─ Agent Definition（Prompt + Skill/MCP/Plugin 引用）
       ├─ Skill Definition（工作流说明）
       ├─ MCP Connection（服务端点与工具目录的配置）
       └─ Plugin Manifest（第 19 节的 Workbench/UI 扩展包）
              └─ Renderer / Workbench Tab / scoped Plugin API

Composer `/` → Command Projection → Invocation Controller
                                  ├─ 选择 Agent 配置
                                  ├─ 选择 Skill 工作流
                                  ├─ 选择 MCP 能力
                                  └─ 打开 / 调用 Plugin 能力

Invocation Controller → 既有 CompareChatRuntime / Queue
                      → 未来的 BE Agent Orchestrator、MCP Gateway、Plugin Host
```

Plugin 是安装与生命周期单位，Skill 是可复用工作流，Agent 是执行配置，MCP 是外部工具连接，`/` 是入口和选择器。同一个 Plugin 将来可以贡献多个 Skill、MCP 工具、Renderer 或 Command，但这些能力在目录中仍保留独立类型。宿主命令也可参与 `/` 列表，不能假定每个命令都是一条普通聊天消息。

第 19 节的远程 Plugin Manifest 与 Renderer 协议保持不变；本节只在其上方增加目录、用户配置和调用投影。远程 ESM 的加载仍受第 19.12 节的信任与来源约束；用户输入一个 Manifest URL 并不等于自动执行远程代码。

### 20.2 三层实现边界

```text
UI：目录列表 / 类型表单 / Agent 引用选择 / Tiptap Composer / Slash Menu
  ↓ 仅使用 POJO 与 Controller 方法
交互层：ExtensionWorkspace / Command Projection / Invocation Builder
  ↓ 仅使用 Repository 接口
数据层：Agent / MCP / Plugin 沿用 ExtensionRepository（localStorage），Skill 使用 IndexedDB（第 21.1 节），后续可替换为 HTTP/DB Adapter
```

交互层不直接读取 DOM、Tiptap Document、`localStorage`、MCP 响应或 Plugin Manifest 的原始形状。数据层把来源数据映射成稳定的 POJO。后续 Skill 或 MCP 数据结构变更时，优先调整数据 Adapter 与对应表单，不必改 Slash 路由与 Invocation Controller。所有引用使用稳定 ID，不复制整份 Skill/MCP 对象到 Agent 配置里；删除时清理本地引用，停用的能力不参与 `/` 搜索和调用。

核心 POJO 关系：

```ts
type ExtensionKind = "agent" | "skill" | "mcp" | "plugin";
type AgentDefinition = {
  id: string;
  kind: "agent";
  name: string;
  prompt: string;
  skillIds: string[];
  mcpIds: string[];
  pluginIds: string[];
};
type Invocation = {
  target: { kind: ExtensionKind; id: string };
  message: string;
};
```

正式协议还需增加 `apiVersion`、发布者、权限与认证引用、来源/适用范围、启停状态、命令别名和能力版本。敏感认证信息只保存引用，不放入浏览器 POJO 或聊天消息。当前 POC 不实现认证与网络调用，因此不在示例字段中伪造它们。

### 20.3 Composer 与调用语义

本段描述现有 POC 行为；2026-10-02 新增的独立工具机制见第 20.5 节。输入框已接入第 20.9 节的两级菜单展示，既有引用/预览/提交行为暂不迁移；完整迁移后选择行为由工具决定，不再默认插入引用或展开预览。

输入 `/` 时，先展示分类名称和描述；进入分类后只列出启用的具体能力。选择具体条目后，Composer 在 Tiptap 文档内插入可点击的类型化引用节点，而不是在输入框外单独显示 Chip。引用节点保留完整 `kind/id/name`，可见文本如 `skills:发布风险检…`：名称最多展示 5 个字符，超出用省略号表示。节点不是普通消息文本，发送时由节点 ID 组装 `Invocation` POJO，用户输入的正文仍由现有 Queue 发送到 Compare Runtime。选择节点后仅在该能力有可预览内容时，在输入框上方展示内容；关闭预览后可点击节点重新打开。未来节点点击可以路由到 Workbench 右侧内容、专用面板或其他宿主动作，当前 POC 不预先固定这些交互。

未来的执行 Adapter 再根据 `target.kind` 分流：Skill 可附加工作流指令，Agent 可选专用会话或配置，MCP 需服务端工具执行，Plugin 可以打开 Workbench 或提供上下文。当前 POC 不把这些配置注入 BE，也不宣称 MCP/Skill 已执行。

Agent 的 Prompt 与所选 Skill/MCP/Plugin 是配置关系，不改变 Runtime 的 Turn/Branch 结构。一个 Turn 的目标 Source 可以是一个或两个 Agent；不应通过重建 Runtime 来切换 Compare Agent 的第二个 Source，否则会丢失现有会话视图。

### 20.4 本轮 UI POC 与后续计划

本轮新增独立 `/extension-poc` 页面：

- 固定左侧导航：上方是自定义 Agent、Skill、MCP、Plugin 功能入口，下方是独立滚动的聊天历史；点击后切换右侧内容区，不把配置面板固定在聊天旁边。
- 右侧功能页面：按类型展示目录与新建/编辑/启停/删除表单，使用浏览器本地存储。Agent 可写 Prompt 并按 ID 关联已定义的 Skill、MCP 与 Plugin；其他类型分别编辑工作流或连接/Manifest 配置。
- 右侧聊天页面：复用现有 `CompareChatRuntime` 和 `demoRenderer`，Tiptap 输入框固定在底部；`/` 使用公共两级菜单展示分类和已启用条目，选择具体条目后保留高亮引用与有内容时展开预览的行为。独立 `core/tools` 的完整业务注册/调用迁移仍在后续阶段。
- Agent B 开关：只影响**后续**发送 Turn 的 `branchIds`；关闭时只请求 Agent A，重新开启时恢复 A/B 并行。历史 Turn 的 Branch 不回写、不隐藏。
- 当前 `/extension-poc` 通过 SSE 发送聊天正文，默认地址为 `/api/deepseek/chat/stream`。`/` 所选的自定义 Agent、Skill、MCP 和 Plugin 仍只生成 UI 调用意图，不发送给 BE 执行。

后续阶段按依赖顺序推进：

1. **已落地：独立工具基础机制。** `src/core/tools/` 已实现 Registry、React 接入、独立列表展示与可选公共 Dialog；输入框也已接入两级菜单展示。完整业务注册/执行迁移不等于菜单展示接入。
2. **部分落地：正式领域模型与业务迁移。** 第 21 节的基础领域/异步 Repository 与 Skill 文件包已经实现；Agent/MCP 正式页面与完整业务注册迁移仍待推进，详细边界见 `AGENT_SKILL_MCP_DESIGN.md` 第 14 节。`/` 只负责入口交互；功能模块自己拥有业务行为，Tiptap 不成为 Registry 的依赖。
3. 将第 19 节 Plugin Manifest/Renderer 注册映射到 Extension Catalog；实现可信 Plugin Host 的生命周期和 Workbench Tab。Workbench 是可选宿主能力，不是工具调用的前置依赖。
4. 增加 BE Invocation Adapter、Agent 编排与 MCP 工具网关，再接入权限审批、凭据管理和执行结果回传。
5. 增加版本迁移、跨设备同步、插件来源校验和端到端测试。

此 POC 是 UI 层验证，不是第 19 节远程 Plugin Host 的完整实现。特别是「配置一个 MCP 地址」与「模型真的拥有这个工具」是两件不同的事。

### 20.5 独立工具注册与调用机制

> 设计更新：2026-10-02。本阶段只实现公共机制；现有输入框保持原有交互，后续单独迁移。

工具入口不是 Composer 的子功能，Registry 不依赖输入框、ChatRuntime 或弹窗。工具由功能模块、组件或未来的插件独立注册。`/`、固定列表、搜索面板和快捷键都可以成为调用入口。

```text
Repository / Adapter → 工具描述 POJO
功能模块 / 插件      → ToolRegistry（描述 + 运行时行为）
                          ↑
入口：/、列表、快捷键 → 查询 / 调用
                          ↓
                      工具自己的业务逻辑
                          ├─ 可选输入框 Adapter
                          ├─ 可选 ToolPresentation Dialog
                          ├─ 自己已有的业务界面
                          └─ 未来可选 Workbench API
```

`ToolDefinition` 只包含 `id/name/description/group/keywords` 等可序列化元数据。`ToolRegistration` 绑定 `onSelect` 和可选 `onReferenceClick`，不写入 Repository。注册 ID 唯一，冲突立即报错，建议使用 `module.action`；一个 Plugin/Agent 可以贡献多个入口，不要求目录记录与工具一一对应。

调用上下文使用应用定义的 TypeScript 能力接口，入口按场景提供能力。没有输入框的入口不必提供 Composer；工具检查自己的可选能力并决定行为。Registry 不引入固定的 Agent/Skill/MCP 类型分支，也不强制工具执行后插入文本、创建引用或打开面板。

现有 `core/capability` 负责 market/version 下的实现解析，独立工具机制负责用户可发现和可调用的入口；两者职责不同，不复制其版本解析逻辑。

### 20.6 列表展示和公共 Dialog 边界

`ToolList` 是纯展示组件，只消费工具描述和选择回调。它可以出现在弹窗中，也可以直接放在页面中；调用者也可以使用自定义列表，复用同一 Registry 和调用 Hook。

工具选择菜单与选择后的业务界面是两个过程：入口先关闭选择菜单（未来 `/` 入口同时清理 `/查询词`），然后调用工具。工具可以直接执行、插入引用、打开配置弹窗，或使用自己的业务 UI。

公共 `ToolPresentationProvider` 提供可选 Dialog 容器：负责遮罩、Esc、焦点和滚动恢复。工具通过 `openDialog({ title, render: ({ close }) => <FeaturePanel /> })` 提供自己的内容组件。业务组件负责表单、确认按钮、校验和后续动作；公共层不假设所有工具都是确认/取消表单。

React 第一版直接使用组件组合，不增加 rendererId/组件注册表。`render`、JSX 和弹窗句柄都属于运行时 UI 对象，不属于描述 POJO。将来的远程 Plugin Host 可以通过自己的 Adapter 接入，不把远程模块协议提前塞进本地 Dialog。

第一版仅有一个活动 Dialog，新请求替换并重置旧内容；旧句柄不会关闭新 Dialog。不实现堆叠弹窗，也不代替工具处理业务请求取消。其他展示形式以后通过独立 Host/宿主能力扩展。

### 20.7 React 接入与维护方式

公共实现使用函数式 TypeScript 注册表与 React Hook，不要求类继承、装饰器、依赖注入容器或全局单例：

- 应用在模块顶层调用 `createToolReactBindings<AppCapabilities>()`，得到类型化 Provider 与 Hooks；每个工作区创建独立 Registry。
- 功能组件调用 `useRegisterTool({ definition, onSelect, onReferenceClick })`。支持内联对象/回调，使用最新提交的组件状态，只有描述变更才重新注册；卸载自动清理。
- 列表通过 `useTools(query)` 订阅缓存的描述快照，通过 `useToolLauncher(context)` 调用工具。调用错误由入口或业务界面处理。
- 非 React 模块直接调用 `registry.register()`，在模块卸载时调用返回的注销函数。
- 引用点击与首次选择是独立行为。展示引用与提交数据也独立，后续输入框 Adapter 负责结构化提交，不以高亮显示文本充当执行协议。

代码和接入示例位于 `src/core/tools/README.md`。独立回归覆盖注册冲突、快照稳定性、重复清理、React StrictMode、最新回调、固定列表/弹窗共用工具以及 Dialog 关闭和焦点行为。本阶段不修改现有 `/extension-poc` 输入框，也不增加 BE 或 Workbench 实现。

### 20.8 POC 固定导航与聊天历史布局

2026-12-13 更新。[左侧导航](src/chat/demo/extension-poc/ExtensionPocSidebar.tsx)管理展开状态和会话目录。桌面首次进入默认展开，视口宽度不超过 700px 时默认收起。点击顶部按钮或在聚焦按钮时按 Enter、空格切换，当前页面内切换功能和会话保留这一选择。

- 展开时显示工作台标题、工具名称和独立滚动的聊天历史。标题单行省略。
- 收起时宽度为 60px，保留展开按钮及新建对话、插件管理、图表示例三个图标。图标有悬停提示与无障碍名称，当前功能保持高亮。历史区域隐藏并退出键盘导航，展开后回到原滚动位置。
- [页面布局](src/chat/demo/extension-poc/ExtensionPocLayout.tsx)将空出的宽度交给右侧内容。折叠不会重查目录、重建聊天或清空输入草稿。右侧工作台根据可用宽度调整并排或覆盖方式，保留标签和选区。

会话目录与消息历史分开维护。聊天页按 `sessionId` 查询历史，新建会话使用独立 `threadId`，首条消息生成标题。只挂载当前会话的聊天页与 Compare Runtime，切换会话时保存消息数据并释放旧 Runtime。切换到插件管理时暂时隐藏聊天页，保留草稿、引用和 Agent B 设置。会话存储见第 23.6 节，空列表和本地图表示例见第 24.10 节。

### 20.9 两级工具菜单与业务详情贡献

> 菜单更新：2026-10-02。接入独立展示部分，不同时迁移输入框的执行协议。

一级入口按分类展示名称、描述和可用条目数量，例如 Agent、Skill、MCP、Plugin；不会将多个 MCP 配置平铺到根列表。进入分类后展示具体条目，提供独立搜索、返回和空状态。只有选择具体条目才关闭菜单并调用业务行为；打开分类不插入输入框引用。

公共实现位于 `src/core/tools/`：

- `ToolMenuEntry` 区分 `action`（直接执行）与 `group`（进入二级），允许两种入口混用，不强制每个工具都有子项。
- `group.definition/items` 是描述 POJO；`renderItem/onSelect/empty` 是业务提供的运行时展示与行为，不持久化。
- `useToolMenu` 管理当前分类 ID、根搜索和二级搜索、活动条目及导航；分类变更后读取最新条目/回调，分类消失时返回根列表。
- `ToolMenu` 只负责菜单展示；外部入口决定弹窗位置，也可使用自己的列表/弹窗复用 Controller。公共层不识别 Agent、Skill 或 MCP 字段。
- `renderItem(item)` 自定义可选行内部内容；未提供时使用名称/描述默认展示。业务数据结构变动只调整投影和详情组件，不修改导航逻辑。

根查询可以命中分类或子项信息，但仍展示分类入口。进入分类时，命中分类名称的查询不继续过滤其子项；命中子项的查询保留为二级过滤条件。上下键和 Enter 支持选择，左右键进入/返回，Esc 在二级返回、在一级关闭。菜单搜索输入保留左键移动光标；条目过多时在菜单内部滚动，宽度仍与输入框一致。

`extensionToolMenu.tsx` 负责展示各类条目的详情。MCP 展示服务名称、描述和 Endpoint，已发布 Skill 展示版本并在选中后按需加载正文，Agent 展示 Prompt 和关联数量，Plugin 展示 Manifest 地址。该菜单只展示本地配置记录，未接入 MCP 工具发现、三级菜单、远程加载或 BE 执行。

分类不必是 Registry 中可执行的工具。后续业务迁移可从 `useTools()` 投影子项，在选择回调中调用 `useToolLauncher()`；分类导航层无需修改。当前页面选择具体条目后仍沿用原有引用、预览和发送处理，完整注册行为与 Composer 能力 Adapter 接入继续按第 20.4 节推进。

## 21. Agent / Skill / MCP 正式领域设计

> 本节保留各类资源的历史内容模型和本机存储记录。工作台的持久化现已迁至后端，见第 23.6 节。新版创建、管理和调用入口统一为 Plugin，见[第 23 节](#23-统一-plugin-与输入框-command-设计)。

> 设计更新：2026-10-02。详细方案见 [AGENT_SKILL_MCP_DESIGN.md](./AGENT_SKILL_MCP_DESIGN.md)。本节为正式设计提案，不表示现有 POC 已完成迁移或 BE 已支持执行。

三者保留不同内容模型：Agent 是模型/指令/能力/策略组合配置；Skill 以标准 `SKILL.md` 文件包为内容真源，解析索引可重建；MCP 拆为连接定义、当前主体的授权绑定和发现结果缓存。不存在一份将所有产品 Agent、Skill 和 MCP 保存结构合并起来的通用 AI JSON 标准。

统一管理层引入稳定 ID、展示名与机器名分离、scope/owner、草稿、不可变发布 revision、启用绑定和并发 ETag。Agent 发布引用固定 Skill/MCP 的 ID + revision；发布新版不自动改变历史与已发布 Agent。凭据只在后续 BE 私密存储中维护，UI 配置不保存或回传秘密。

前端正式存储建议异步 Repository + IndexedDB；未来 BE 使用授权后的目录/版本数据与私有文件存储。Controller 保留稳定订阅快照，数据加载与保存异步化；菜单使用轻量摘要、详情按需读取。业务领域位于独立 `src/features/ai-config/`，不把标准字段、文件包或 MCP Client 塞进 `core/tools`、ChatRuntimeSnapshot 或 Workbench Renderer。

实施顺序调整为：领域 schema/校验/Repository → 完整 Skill 主文件及包 → MCP 配置/授权/能力状态 → Agent 组合与业务注册迁移 → BE Resolver/真实运行。Workbench Plugin Host 仍按第 19 节独立推进，工具选择不要求接入 Workbench。

旧 POC 配置只做一次性显式迁移成草稿并给出报告，不长期维持两套同步对象；当前页面与 BE 逻辑本轮保持不变。详细文件包含各模型、标准示例、存储布局、接口建议、Compare A/B 计划、权限与安全、迁移和验收清单。

### 21.1 领域结构与 Skill 文件包实施

> 实施更新：2026-10-02。以上“页面保持不变”指设计提案时的状态；本阶段已更新新工作台的 Skill 页，BE 未改。

`src/features/ai-config/` 按 domain / adapters / data / controllers / ui 分层。领域定义版本化 POJO 与运行时校验；异步 Repository 支持 IndexedDB 和测试内存实现。Skill 配置只存文件清单及 SHA-256 Blob 引用，草稿与不可变发布版本独立，ETag 防止覆盖。

Skill 页支持 SKILL.md 表单/源码、配套文件和附件、Markdown/单根 ZIP 导入、完整包导出、诊断、保存草稿、校验发布、历史版本只读查看、停用及归档。脚本不执行；旧 POC 自定义 Skill 只能显式导入为新草稿，完整迁移报告/版本 diff 尚未完成。

菜单只读已发布可用 Skill 的轻量投影；引用节点与 UI invocation 带固定 revision，选择后才读取主文件预览。Compare 多 Agent、现有引用和会话切换保持；Skill 编辑器在功能切换时保持挂载，保留未保存内容。Agent/MCP 当前仍是旧 POC 页面，正式 UI/执行按后续阶段推进。

### 21.2 中性主题与集中 Tokens

`src/theme/tokens.css` 集中维护调色板、语义颜色、字体/字号、间距、圆角、阴影、焦点和禁用状态。页面、Skill 编辑器、输入框、两级工具菜单和工具弹窗只引用语义 tokens，业务 CSS 保留布局与尺寸限制。独立 `features/workbench` 使用带本地默认值的 `--workbench-*`，不加载宿主主题。

新工作台采用 Codex 风格的灰白表面、灰色选中态、深色主按钮与蓝色引用高亮。复用的原 demo 消息卡片仅在新页面根节点范围内覆写，不改变原 demo 配色。后续主题调整集中修改 tokens；新增功能复用这一入口。

### 21.3 管理页面布局收敛

> UI 更新：2026-10-03。只重做页面布局与编辑交互，不改变领域结构、存储协议或 BE 行为；Agent/MCP/Plugin 仍使用原 POC 配置字段，正式领域编辑器按后续阶段推进。

四类页面移除右侧重复的 EXTENSION SETTINGS、大标题、技术说明横幅和返回聊天按钮，统一为“可搜索目录 + 编辑区”。由纯展示组件 `src/features/ai-config/ui/DefinitionManager.tsx` 负责目录、独立滚动区和固定操作栏，具体数据、校验与操作仍由各业务组件提供。

Skill 的“内容编辑”聚焦基本信息、文件包、主文件表单/源码和诊断；可选元数据折叠。“版本与设置”集中管理包根目录、历史只读版本、启用状态和归档。区域切换保留未保存编辑，保存/发布按钮始终可见。

Agent 分为基本信息、行为指令和关联能力；MCP 与 Plugin 分别展示连接声明与清单地址。目录搜索不替换当前编辑对象，切换 POC 配置前确认未保存修改，保存成功提供反馈。通过左侧历史切回聊天，已有 Compare Runtime 和输入草稿继续保留。

窄屏下目录移到编辑区上方并限制列表高度；长目录和正文分别滚动。共享管理样式与业务内部样式继续引用统一 tokens，不增加各页面独立配色。

### 21.4 按功能封装模块，收敛页面接入边界

> 结构更新：2026-10-10。采用按功能组织（feature-based modular architecture），模块内部高内聚、模块之间最小必要接口；不引入微前端、DI 容器或新的插件框架。

- `ExtensionPocLayout` 只维护当前 sessionId、功能页切换，以及离开未保存配置时的确认。不初始化 Runtime、加载历史或组装菜单目录。
- `ExtensionPocSidebar` 提供固定功能导航；内部独立的 Session 列表维护目录加载、新建、标题更新订阅与列表错误，只对外提供会话选择。
- `AgentSettings`、`McpSettings`、`PluginSettings`、`SkillSettings` 各自维护对应页面内容和状态。共用目录/表单与 CRUD 机制保持为配置模块内部实现，不由布局传入草稿或控制器。
- `ExtensionPocPage` 只接收 `sessionId`，内部加载历史并维护 controller、A/B 开关、引用、导航和生命周期；直接使用 core 的 `ChatRuntimeView` 与 `ChatTurnNavigationRail`。
- Message Card 仍接收消息和既有渲染上下文；业务交互通过 RuntimeView 的 extensions/store 提供，不把 controller 或页面配置对象传给 Card。
- 工作流展示模式通过聊天页的 `sessionExtensions` store 共享。设置面板和消息 Card 订阅同一个 `workflowMode` 值，`getWorkflowMode` 回调提供默认模式。经营分析看板的弹窗由 `McpAppCard` 内部管理，跟随所属消息的生命周期。
- `ExtensionComposer` 自己维护 Tiptap、菜单、选中能力、内容预览和 invocation。只接收发送回调，以及聊天引用的展示/清除/定位等确有跨模块需要的能力。
- `chatHistory.ts` 保留数据访问与 mock 数据，不缓存 React 组件或 Runtime；接 BE 时替换数据操作。配置页与输入框通过既有 workspace 模块共享配置数据，不经布局层层透传。

删除仅起转交作用的 `ChatConversation`、`useChatConversation`、`useChatSessions` 和额外历史 DTO/Repository 文件；聊天私有 DOM 定位回到聊天页内部。组件、类型与小工具不因行数或猜测复用而单独建层。

参考边界：[VS Code Workbench contributions](https://github.com/microsoft/vscode/wiki/Source-Code-Organization) 强调功能内部实现不被其他模块穿透；[Bulletproof React 项目结构](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md) 按功能集中代码；[Theia Widgets](https://theia-ide.org/docs/widgets/) 将布局宿主与功能视图分离。这里借鉴模块职责与入口约束，不照搬其完整框架。

### 21.5 消息正文临时编辑

> 实施更新：2026-10-18。仅在 `/extension-poc` 开启，能力位于消息展示层，core 与 Runtime 协议保持不变。

已结束生成的 Assistant 文本消息提供“编辑”入口，在当前 Card 正文位置展开 Tiptap 源码编辑器。“编辑源码 / 预览”切换保留草稿与编辑器实例，预览复用 `MarkdownMessage`；长内容在编辑区内部滚动。完整 Markdown 通过文本节点载入，不做 HTML 或富文本往返转换。编辑期间收起原有消息操作，保存或取消后恢复，并将焦点返回编辑按钮。

草稿由 `MessageContentEditor` 内部维护；保存后的正文仅保存在 Assistant Card 的 React 本地状态中。保存更新显示，取消丢弃当前草稿，再次编辑载入最近保存的正文。刷新页面或消息组件卸载后清除临时修改。原始 `message`、历史存储、后续 LLM 上下文、`Chat from here`、已有引用及导航预览均继续使用原始内容。

### 21.6 可选 Pendo 接入边界

> 结构更新：2026-10-26。使用官方脚本和 window.pendo，移除 PendoProvider/Context 以及私有连接、事件缓冲和销毁机制。

`src/features/pendo/script.ts` 通过 `createPendoScript(config)` 生成官方内联安装脚本，由 App 根节点 script / next/script 执行一次。关闭时返回空字符串，不渲染脚本。固定使用 cdn.pendo.io，无 region 参数。配置来自宿主；官方 bootstrap 保持原写法，填入 App ID、身份和 environment。官方 `_q` 处理就绪前调用，不增加私有队列、引用计数或生命周期。App/身份/环境为启动配置，变更后刷新页面。SDK 保留到页面离开。

`client.ts` 提供普通函数 track、trackAgent、flushNow，直接调用当前 window.pendo；关闭、SSR、SDK 缺失和异常安全忽略。保留未拼环境的用户 ID，environment 写入 visitor 及主动事件。跨环境分析事件时由 Pendo 后台开启 environment 的 Historical metadata，不能把最新 Visitor 元数据当作历史事件环境。

`src/chat/demo/extension-poc/analytics/` 仅拥有 demo 的 Vite/本地路由配置与 chatData、Runtime、queue 只读观察；启动组件在应用布局加载脚本，观察器导入普通 track 函数。通用接入不依赖 queue，实际业务不需要迁移这些 Sidecar。

AI 对话通过 trackAgent(prompt / agent_response / user_reaction) 在业务明确节点主动提交，保留消息属性类型与数组快照。模块不接管 SSE、不自动上传历史、不去重、不重试。页面隐藏/pagehide 时尽力 flush；SDK 错误不影响原有业务。接入参数、Next.js 示例及采集限制见 [Pendo 模块说明](src/features/pendo/README.md)。

## 22. AI 消息节点内展示完整响应过程

> 更新：2026-10-24。按最新确认，记录器只保存与展示接入方上报的事件，不依赖 AG-UI，不管理响应的开始、结束、成功、错误或取消状态。弹窗仍为紧凑时间图与 event/content 列表。

### 22.1 目标与范围

用户要在 UI 检查一次响应实际返回的内容，包括交替出现的文本与调用结果，无需去控制台逐条查看。

- 单次响应由调用方提供的 responseId 关联，模块不要求 sourceId/threadId/runId 或任何第三方协议类型。
- 模块只读展示。完成和 error 都是调用方上报的普通事件，不触发内置终态或特殊动作。
- 事件名称、内容、流式合并及时间边界由接入方定义；组件不认识哪些事件是工具、思考、回答。
- Message Card 拥有自己的按钮与开关。生成期间禁用按钮使用 Card 已有 branchStatus，不在记录器中重复维护。
- 消息删除或 Card 卸载时入口自然消失；不加保活、恢复、重建消息或额外查找入口。
- 数据保存在当前拥有者的内存中，释放时清理。不做搜索、导出、跨轮统计、持久化或会话轨迹平台。

### 22.2 公共数据契约

```ts
type ResponseTraceReport = {
  type: string;
  name?: string;
  content?: unknown;
  id?: string;
  startedAt?: number;
  endedAt?: number;
  details?: unknown;
};
```

接入方只需上报自己的 type，name 可选。未传起点时取上报时间；没有固定枚举。content/details 支持可复制的完整数据，不以字段白名单裁剪。

不传事件 id 时追加；同一响应内重用事件 id 时更新该行并保持首次出现顺序。未再次提供 startedAt 时保留原起点。模块不自动拼接字符串、不推断工具关系、不补造起止节点。

responseId 只是业务给出的字符串，模块不解析其格式。当前 AG-UI 观察器内部按真实来源与运行 ID 关联实际消息 ID，不读取 Runtime、Turn 或 Branch；其他协议可完全自行命名。

### 22.3 目录与职责

```text
src/features/ai-response-trace/
  responseTrace.ts                 # 通用上报、只读快照、订阅与读取 hook
  ResponseTraceDialog.tsx          # 时间图、event/content 列表、详情内页
  ResponseTraceDialog.module.css
  index.ts
  README.md

src/plugins/ag-ui-response-trace/
  observeAgUiResponseTrace.ts      # 独立订阅、消息 ID 关联与清理
  agUiEvents.ts                   # 标准 AG-UI 事件处理
  backendEvents.ts                # 当前后端 RAW 帧处理
  index.ts
```

记录模块不导入 @ag-ui/client、ag-ui-lifecycle、core、Agent 或通知协议。不引入全局单例、Provider、协议投影器或运行状态机。

### 22.4 上报与读取

```tsx
const traces = createResponseTraceStore();

traces.report(responseId, {
  type: "my-service-event",
  name: "业务自定义名称",
  content: nativePayload,
});

// 完成、失败同样上报普通事件；不调用 start/finish/markCancelled。
traces.report(responseId, {
  type: "my-error",
  name: "错误",
  content: errorPayload,
});

// 任意 Card 或其他组件：
const trace = useResponseTrace(traces, responseId);
const [open, setOpen] = useState(false);

<button onClick={() => setOpen(true)}>查看响应过程</button>
<ResponseTraceDialog open={open} trace={trace} onClose={() => setOpen(false)} />

// 当前拥有者释放时：traces.dispose();
```

Store 只提供 report、getSnapshot、subscribe、dispose。hook 直接返回记录或 undefined；没有 recording/ready/outcome。每次上报生成冻结快照，保留旧快照，UI 不修改源数据。

弹窗内部处理关闭和空记录，不要求调用方条件渲染。关闭或返回列表仅改变查看状态，不重新请求、执行工具或修改消息。

### 22.5 当前 demo 接入

数据路径改为：

```text
AG-UI Agent → 独立响应记录观察器 → 事件处理插件 → traces.report → 只读弹窗
           └→ 原有消息处理 → Runtime → Message Card（按实际 message.id 读取记录）
```

- 新增独立的 createAgUiResponseTraceObserver；旧 observeAgUiAgentLifecycle 保持不动，不混合两者职责。
- 标准 AG-UI 文本/推理/工具及未知事件在插件内处理，不依赖 demo 的 Runtime 或 Card。默认标准事件批次在源清理后整理为只读记录，记录器没有 finish API 或成功/错误状态。
- 当前后端的原生帧在有损转换之前通过标准 RAW 事件保留；backendEvents 负责合并原生文本、工具 ID 关联和完整字段。已有消息转换继续原有行为；无 trace 专用开关或取消回调。
- 插件按 sourceId + 实际 message.id 关联记录，支持同一响应的多个消息以及 A/B 同名消息；初始历史消息不会误关联到新响应。不再反查最后一条 user，不扫描 Turn/Branch，也不使用“最新一个响应”查找历史 Card。
- runtime 仅创建、注册和清理观察器；原来的 parseMessage 自定义回调、Agent 回调与 traceRefs Map 全部移除。
- 原 projectBackendResponseTrace/projectEvents 接口仍然移除；通用记录器不导入 AG-UI 或 AgUiLifecycleNotification。
- SDK 的连接/解析错误由新观察器上报为普通事件，不额外增加记录器生命周期状态或取消追踪。
- Assistant 和 AI 错误 Card 经已有 extensions，用自己的消息 ID 读取记录；按钮仍由原有 branchStatus 控制。
- 不改 core；正文编辑、引用、Chat from here、分支与队列保持原语义。

### 22.6 时间口径

- 总耗时是已上报事件范围的跨度：最晚时间点减最早 startedAt。
- 最晚时间点取 endedAt ?? startedAt；不再统计初始化到 finalize 的运行生命周期时间。未上报的请求等待不在其中。
- 单事件只有明确起止时间才显示耗时，否则显示“—”。瞬时事件可上报相同起止点。
- 使用同一毫秒基准，允许区间重叠，不累加事件耗时作为总耗时。
- 当前 demo 的 streaming 使用自己收到 streaming_started/streaming_completed 的观测区间；缺少开始时从首个收到的正文帧开始。规则只在 demo 接入层，不是组件协议。
- 不展示工具计数、阶段计数、原始事件计数或无来源指标。

### 22.7 弹窗布局

小标题与关闭按钮；第一部分为紧凑的总耗时与事件时间图，第二部分仅 event/content 表格。

event 优先显示 name，没有 name 时显示 type；content 为单行摘要。点击内容或时间条，在同一弹窗内查看完整内容，可展开完整数据并返回列表。没有常驻侧栏、额外统计卡片或第二个弹窗。

保留 Portal、Escape、Tab 范围、关闭回焦和返回列表恢复位置；不改变 core 焦点机制。空记录显示空列表。

### 22.8 验证边界

- 不使用任何 Agent/AG-UI 通知即可上报自定义 type/name，立即得到只读记录。
- completed/error 被当成普通事件，可继续追加；不存在模块终态推断。
- 同一事件更新顺序稳定，旧快照与调用方数据不被修改，缺少结束时间不伪造。
- 不同 responseId 隔离，拥有者释放后清理记录与订阅。
- demo 的多段文本、原始字段、同名工具关联、未知帧与连接/解析错误可查看。
- Message Card 依自身生成状态控制按钮，原有 A/B、消息编排及工具闭环行为保持。
- 组件不实现消息删除后的额外动作。

### 22.9 DeepSeek 最小工具闭环

BE 已实现可选 `demo_calculate_sum(numbers)`，使用 BigDecimal 真正求和，返回 tool/numbers/count/sum 的完整 JSON。默认关闭；仅开启且该请求没有声明原有前端 UI 工具时注册，避免接管原流程。

```text
run_started
  DeepSeek 请求 → thinking_* / function_call（真实调用 ID）
  BE 执行 → tool_result（同一 ID，完整 JSON）
  回填 assistant.tool_calls + role=tool/tool_call_id
  DeepSeek 继续请求 → thinking_* / streaming_*
completed（整个循环结束后一次）
```

最多请求模型 3 次；错误参数、未知调用、循环超限及流提前断开均明确失败，不伪造成功。每轮独立思考/文本 ID，按当前模型要求回传 reasoning_content。沿用真实模型配置，已验证实际工具执行、回填与后续回答。

修改位于 BE 的 `DeepSeekStreamingChatService.java` 和 `ServerMessage.java`；FE 转换器保留调用 ID 并支持独立 tool_result。后端现有 `application.yml` 用户修改保持原样，以 `--copilot.demo-tool.enabled=true` 显式开启。

## 23. 统一 Plugin 与输入框 Command 设计

接到已有业务时可先读[输入框和插件接入指南](src/features/plugin-command/README.md)。其中按当前源码列出两套接入示例、资源注册入口、发送协议和联调步骤。

> 2026-12-12 已在 `/extension-poc` 接入独立编辑器。第 20、21 节保留旧版方案。实现和验证见第 23.6 节。本节取代其中的四类管理入口、固定菜单分组、单选覆盖和统一预览规则。业务可以单独采用本设计，无需接入第 19 节的远程宿主或特定聊天 Runtime。

输入框使用统一的 **Plugin** 注册机制。管理页支持独立维护 Skill 和 MCP 服务，发布后会自动提供可用命令，也可被插件复用。一个 Plugin 可以提供多项能力，作者通过 **Command** 决定用户能在输入框里选择哪些操作。用户可以直接搜索「风险检查」「基金筛选」这样的操作，无需先判断它是 Skill、MCP 还是 Agent。

| 用户操作 | 选中时 | 草稿中留下什么 | 点击发送时 |
| --- | --- | --- | --- |
| `@风险检查` | 插入引用，不弹窗、不自动预览 | `[风险检查]` | 带上版本化引用，不执行额外前端逻辑 |
| `@基金筛选` | 打开选择器，实时同步勾选 | 合并为 `[基金 A、基金 B]`，点击标签恢复勾选，点取消恢复打开前的选项 | 读取最终选中的 ID，生成后端参数 |
| `/Stock Screener` | 打开条件选股，预览问句可手动修改 | 确认后把问句追加到已有正文末尾 | 作为普通文本发送 |
| `/Stock list` | 按市场、代码或名称选股 | 勾选立即插入、取消勾选立即删除，每只股票生成独立引用，如 `[平安银行....000001]`，后跟普通空格 | 在原位置写入 `[stock:000001]`，前导零保留 |
| `/紧凑模式` | 切换显示密度并反馈当前状态，关闭提示不会改变显示密度 | 保留原正文，不插入引用 | 不参与发送 |

这些命令使用同一个注册表。**入口决定能找到什么，注册声明决定选中后做什么，发送只处理草稿里仍然存在的引用。**

### 23.1 对照 Codex 的产品流程与资源机制

从使用者的角度看，Codex 先让人发现并[安装插件、连接所需服务](https://learn.chatgpt.com/docs/plugins)，再从输入框选择操作或引用。引用随问题提交，真正调用有副作用的工具时还可能需要[单独审批](https://learn.chatgpt.com/docs/app-server)。

下表分别标明桌面产品、开源终端客户端（TUI）和公开 App Server 协议的证据范围。基金选择器、Agent 资源类型、具体字段及发送前回调均为本方案设计。

| 环节 | Codex 可核实的做法 | 本方案采用的规则 |
| --- | --- | --- |
| 打包和安装 | [Plugin 架构](https://developers.openai.com/plugins/concepts/plugins)允许将工作流、外部服务与可选 UI 组合交付。[清单规范](https://developers.openai.com/plugins/build/plugins)用稳定名称区分包和资源。 | Plugin 负责身份、版本和启停。内部资源允许不同结构，统一由命令公开用户操作。 |
| 市场与输入框 | [TUI 的候选加载改动](https://github.com/openai/codex/pull/57855)从已安装集合读取，排除未安装、停用和管理员禁用的项。[App Server](https://learn.chatgpt.com/docs/app-server)对应用分别表达可访问、启用和可调用状态。 | 管理页发现和安装插件。输入框查询当前可用目录，不随每次按键刷新市场或连接所有 MCP。 |
| 触发与选择 | [桌面端 `/`](https://learn.chatgpt.com/docs/reference/slash-commands)支持过滤、切换模式、打开选择器或弹窗，也可列出已启用 Skill。[桌面端更新记录](https://learn.chatgpt.com/docs/changelog?type=chatgpt-desktop-app)在 26.318/319 将 Skill 加入 `@`。[TUI 源码](https://github.com/openai/codex/blob/7c52dddf6dd18fe3e7f55c90ec95e436fe183c51/codex-rs/tui/src/bottom_pane/chat_composer.rs#L36-L48)默认在 `@` 列出插件、文件和 Skill，所属插件出现时隐藏其内含 Skill。`$` 可单独找 Skill 和应用，行为受功能开关影响。 | 保留快速检索和多种选择行为。我们只设 `/` 内部功能和 `@` 全部入口，包含内置功能，不要求用户记第三个前缀。 |
| 读取资源 | [Skill 按需加载](https://learn.chatgpt.com/docs/build-skills)先提供名称、说明等摘要。公开协议中 [MCP 服务目录与单项读取](https://learn.chatgpt.com/docs/app-server)分开，Skill 列表也有变更通知。 | 目录只取摘要。打开选择器才查询候选基金，提交后由服务端按稳定引用解析 Skill 正文。资源变动只刷新受影响的目录。 |
| 引用与提交 | [桌面端预填链接](https://learn.chatgpt.com/docs/reference/commands)可保留 `plugin://` 目标，用户仍需发送。[公开输入类型](https://github.com/openai/codex/blob/7c52dddf6dd18fe3e7f55c90ec95e436fe183c51/codex-rs/protocol/src/user_input.rs#L15-L58)将正文、Skill 和具名目标分开。[App Server 示例](https://learn.chatgpt.com/docs/app-server#skills)在 `turn/start` 中提供显式引用。 | 展示标签和执行身份分离。正文与多个引用按原顺序保存，服务端不猜测用户手打的同名文字。 |
| 编辑与恢复 | Codex TUI 修过[同名插件遮蔽 Skill](https://github.com/openai/codex/pull/51865)以及[历史重编辑丢失目标和参数](https://github.com/openai/codex/pull/66559)的问题。 | 候选以来源和命令 ID 区分。每次插入都有独立实例 ID，恢复草稿时还原原目标，禁止按名称重新匹配。 |

### 23.2 注册机制

#### 创建一个 Plugin

1. 在「插件」里填写名称、说明和图标。一个插件可添加多个资源，例如 Skill 包、MCP 连接、Agent 配置或业务数据源。资源的类型由提供方声明，可扩展。
2. 为需要出现在输入框里的操作添加命令，选择绑定的资源，填写显示名、说明和搜索别名。只有辅助用途的资源无需生成入口。一项资源也可以提供多个命令。
3. 分别配置「选中时」和「发送时」。管理界面只列出该提供方已实现的组合。例如 Skill 模板默认直接引用，基金模板可绑定筛选组件。发布前可试选、取消并查看模拟发送内容。
4. 发布得到固定版本，在当前工作区启用。单个 Skill 可以直接生成一个单命令 Plugin。启用插件不会自动授予其资源访问权。

以「投研助手」为例，它是一个 Plugin，「基金目录」是可访问的资源，「基金筛选」是一条命令，「基金 A、基金 B」是某次确认得到的值。新增一万只基金不会新增一万条命令。MCP 服务新发现的工具也不会自动变成可调用入口。

#### 注册时提供的数据

下面是一份可保存的清单示例。`resources` 的键只在本插件内唯一。`type` 描述业务能力，`select` 和 `submit` 决定交互。`target` 指向服务端或宿主已登记的资源，具体绑定由提供方解释。

```json
{
  "id": "research",
  "name": "投研助手",
  "revision": 7,
  "resources": {
    "risk":    { "type": "skill", "target": "risk-check", "revision": 3 },
    "funds":   { "type": "fund.directory", "target": "fund-catalog" },
    "quotes":  { "type": "mcp", "target": "quote-service" },
    "analyst": { "type": "agent", "target": "research-analyst", "revision": 2 }
  },
  "commands": [
    { "id": "check", "name": "风险检查", "resource": "risk",
      "select": "reference", "submit": "reference" },
    { "id": "screen", "name": "基金筛选", "aliases": ["fund"], "resource": "funds",
      "select": "picker", "editable": true, "submit": "prepare" },
    { "id": "ask", "name": "投研分析师", "resource": "analyst",
      "select": "reference", "submit": "reference", "exclusiveGroup": "agent" }
  ]
}
```

发布时固定配置版本，实时资源按业务含义处理。上例固定第 3 版风险检查规则。基金选择器实时记录勾选的基金 ID，不冻结行情，也不在发送时重新跑一遍筛选扩大选中范围。

这里 `quotes` 只作为插件内部依赖。若要让用户直接选行情查询，另加一条绑定它的命令。内置功能也用同一格式，例如内置插件的 `{ "id": "compact", "name": "Compact mode", "aliases": ["紧凑模式", "聊天"], "select": "action" }`，由宿主绑定执行函数。

| 归属 | 必需内容 | 可选内容及约束 |
| --- | --- | --- |
| Plugin | 宿主命名空间内稳定的 `id`、`name`、发布 `revision`、`commands` | 说明、图标、资源和依赖。启用状态、来源和实际权限由宿主管理。 |
| Command | 插件内稳定的 `id`、`name`、`select`。生成引用的命令还须提供 `resource` 和 `submit` | 说明、别名、图标、`editable`、`exclusiveGroup`。同一互斥组出现第二项时先提示替换，不静默覆盖。 |
| 运行时绑定 | 按命令 ID 提供所需的选择器、值校验、发送处理或立即执行函数 | 普通静态引用无需代码。组件、回调、密钥、编辑器实例和弹窗句柄都不进入清单或草稿。 |

代码注册和配置页创建使用同一份契约。开发者交付资源类型和可选行为，插件作者在配置页选用。宿主根据插件版本和命令 ID 找到对应实现，注册一次得到注销函数。不可从配置文本执行任意脚本。

可用下列联合类型表达有效组合，配置界面按同一规则限制选项。类型检查只改善作者体验，加载清单时仍需校验数据和实际绑定。

```ts
type CommandBehavior =
  | { select: "reference"; resource: string; submit: "reference" | "text" | "prepare"; editable?: never }
  | { select: "picker"; resource: string; submit: "text" | "prepare"; editable?: boolean }
  | { select: "action"; resource?: string; submit?: never; editable?: never }
```

#### 输入框如何查询目录

- 用 `pluginId + commandId` 标识命令，再用 `revision` 指定发布版本。注册前检查命令 ID 冲突、资源存在性、版本和行为组合。缺少依赖的版本不替换当前正常版本，错误定位到具体命令。注销旧版本不得卸掉新版本。
- 工作区目录按当前用户、工作区和权限隔离。先按当前环境和访问范围生成目录。可执行集合只包含已启用、依赖就绪且有使用权限的命令。`/` 仅取宿主标记为内部的子集，`@` 取全集。注册方不能自行声明内部身份。同一命令经两个入口选中时，行为完全相同。
- 工具栏只保留一个 `+` 入口，点击后搜索范围与 `@` 相同。命令菜单显示图标、命令名、所属 Plugin 和描述，省略快捷键提示与右侧动作标签。标题、命令名和说明可拖选复制，拖选文字不会执行命令。搜插件名可看到该插件的所有可用命令，搜别名可直接命中具体项。例如键入 `@投研助手`，同组展示「风险检查」「基金筛选」「投研分析师」。插件名只作为分组，绝不猜测默认操作。同名命令保留来源。
- 本地绑定 `MenuIcon` 可为每条命令提供 React 图标。未配置、加载中或渲染失败时回退到命令图标、插件图标、插件名首字符。File、Stock Screener、Stock list 分别使用回形针、筛选滑杆、趋势箭头。此扩展只影响菜单展示，清单字段 `icon` 保持字符串类型。
- 无匹配、加载失败和待连接分别提示。已安装且允许用户自行连接的项可单列「需要连接」，只能引导授权，回来后保留草稿，重新检查通过才允许使用。无查看权限的能力不展示。

### 23.3 组件选中、编辑与最终执行

#### 选择阶段

| `select` | 注册方提供什么 | 宿主负责什么 |
| --- | --- | --- |
| `reference` | 资源绑定与名称 | 在触发位置插入一个引用。无额外请求、弹窗、预览或自动发送。 |
| `picker` | 选择组件。生成引用时需提供值校验器，可选再次编辑 | 移除本次触发串并记住位置。`pickerInteraction` 默认为 `"confirm"`，确认后追加文本或写入引用。`"live"` 按勾选变化实时同步引用。 |
| `action` | `run`，例如切换紧凑模式或打开设置 | 调用一次并显示反馈。保留其余草稿，不产生引用，不允许配置发送钩子。需要确认的外部操作在实际执行前另行确认。 |

选择器只接收本次交互所需参数。宿主提供对话框、关闭、焦点恢复与取消信号。业务组件自行管理检索、分页和错误，不接触 Tiptap。默认确认模式首次打开没有 `initial`，再次编辑传入原值副本。确认、取消只能有一个生效。校验失败时保留弹窗内的选择并显示原因。列表翻页或搜索后，已勾选项按 ID 保留。

```ts
type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

type Choice<T> = { label: string; value: T }

type PickerProps<T> = {
  initial?: Readonly<T>
  signal: AbortSignal
  confirm(result: { kind: "text"; text: string } | Choice<T> | Choice<T>[]): void
  cancel(): void
}

type LivePickerProps<T> = {
  choices: readonly (Choice<T> & { key: string })[]
  signal: AbortSignal
  syncChoices(choices: readonly (Choice<T> & { key: string })[], options?: { suffix?: string }): void
  close(): void
}

type DraftView = readonly (
  | { kind: "text"; text: string }
  | { kind: "ref"; refId: string; label: string }
)[]

type PrepareInput<T> = {
  refId: string
  value: Readonly<T>
  draft: DraftView
  signal: AbortSignal
}

type Prepared =
  | { kind: "intent"; args: Record<string, Json> }
  | { kind: "text"; text: string }
  | { kind: "error"; message: string }
```

以下是「基金筛选」的注册示意。`research` 是上一节的清单。[FundPicker](src/chat/demo/extension-poc/plugins/research.tsx) 每次变更调用 `syncChoices`，两只基金对应一项 `{ key: "funds", label: "基金 A、基金 B", value: { ids: ["F01", "F02"] } }`。从 `choices` 读取当前值。加入输入框或更新选择只关闭弹窗，取消时先同步打开前的快照。

```ts
const unregister = catalog.register(research, {
  screen: {
    Picker: FundPicker,
    pickerInteraction: "live",
    validate: isFundSelection,
    async prepareSubmit({ value, signal }) {
      const ids = [...new Set(value.ids)]
      const result = await checkReadableFunds(ids, signal)
      if (result.unavailable.length) {
        return { kind: "error", message: "部分基金已不可用，请重新选择。" }
      }
      return { kind: "intent", args: { fundIds: ids } }
    }
  }
})
```

这是运行时绑定示例。`checkReadableFunds` 表示可选的只读校验，若后端能在同一次提交中验证，可直接生成参数，省去预检请求。`check` 和 `ask` 只传引用，所以无需绑定空回调。`action` 提供 `run({ signal, status })`，可选的 `binding.status` 控制持续展示。`catalog.register` 校验清单与绑定是否一一匹配。例如 `picker` 缺少 Picker 或校验器、`prepare` 缺少处理函数、`action` 又声明 `submit`，都应在注册时报告。

#### 发送阶段

**用户点发送时取一次快照。** 正文、引用和段落顺序来自同一份文档。插件只读取自己的值，以及获准访问的只读草稿视图。默认不提供其他插件的参数。每项处理只能返回自己所在位置的内容或错误，不允许多个插件依次改写整个输入框。

| `submit` | 适用场景 | 发往后端的内容 |
| --- | --- | --- |
| `reference` | 选中固定资源即可，例如 Skill | 宿主生成的版本化目标。后端解析目标，无需发送 Skill 正文或 Agent Prompt。 |
| `text` | 选股问句、股票代码等纯文本 | 默认使用正文或标签。绑定提供 `formatText(value)` 时，复制和发送统一使用它返回的文本。不会生成执行请求。 |
| `prepare` | 需要根据最终选择或上下文处理内容 | 仅在发送时调用 `prepareSubmit`。可返回结构化意图、替换本段的文本或阻止发送的错误。 |

`picker` 返回业务值时必须选择 `prepare` 或明确选择 `text`，避免误用静态引用丢失选项。静态引用也可选择 `prepare`，此时 `value` 为 `null`，处理器可读取获准提供的草稿。真正的业务写操作留给最终执行方，预处理不得提前产生订单、订阅等副作用。

1. **冻结。** 记录草稿版本和 `submissionId`。菜单或弹窗未结束时 Enter 只交给当前交互。发送准备期间合并重复点击和长按，禁止第二次提交同一快照。
2. **核对。** 按文档顺序收集仍在草稿里的全部引用，检查插件版本、当前可用性、互斥组和参数。失效引用保留原标签并允许重选、移除。禁止改用同名或最新版本。
3. **准备。** 只对声明 `prepare` 的引用按顺序调用，每个 `refId` 每次提交一次。删除的引用、已取消的选择和立即执行过的命令不会被调用。只读查询可按资源 ID 去重，但不同位置的引用不能合并。
4. **提交。** 所有项成功后，宿主按原顺序组装一次请求，校验参数能序列化且符合命令约定。后端按可信版本和当前用户重新校验资源、权限、参数，再解析上下文或执行获准动作。后端未支持的结构化意图要明确报错。
5. **恢复（设计目标）。** 预处理失败或草稿已变化，丢弃未提交结果，保留当前内容并定位问题。提交被可靠接收后只清理对应版本。网络结果未知时先按 `submissionId` 查状态，重试使用原请求和同一键。服务端按用户、会话、提交 ID 及引用实例去重。若接收后执行失败，保留失败消息和「重新编辑」入口，不覆盖新草稿。用户改稿后重新发送算新请求。

例如草稿为「`[风险检查]` 对比 `[基金 A、基金 B]`」。发送时的业务数据可定义为以下结构，具体传输方式由接入方选择。

```json
{
  "submissionId": "s-42",
  "parts": [
    { "kind": "reference", "refId": "r1", "pluginId": "research", "revision": 7, "commandId": "check" },
    { "kind": "text", "text": " 对比 " },
    { "kind": "intent", "refId": "r2", "pluginId": "research", "revision": 7, "commandId": "screen",
      "args": { "fundIds": ["F01", "F02"] } }
  ]
}
```

这里的 `7` 是 Plugin 发布版本，服务端据此将 `check` 解析到第 3 版 Skill。由后端统一保存发布版本，发送时按插件、版本与命令标识读取绑定。本地动作和纯文本路径可以独立使用。`intent` 表达请求的操作及参数，执行结果由后端返回。历史显示可使用原标签。重新编辑须另存可恢复的引用快照或受权限保护的结果 ID。仅有提交后的文字或参数时，无法恢复的引用要标明需要重选。回放历史不会触发执行。

当前实现以宿主 `onSend` 成功作为交接点。示例页入队后，流式请求失败由消息层处理。工作区后端按 `threadId + submissionId` 拒绝重复的结构化请求，尚未实现提交状态查询与结果重放。详见[发送与重试边界](src/features/plugin-command/README.md#send)。

### 23.4 Tiptap 接入与联动

**编辑器只需要认识文字和一种行内引用。** 接入方负责把编辑器操作翻译成下列交互，插件不直接持有 Editor。换用其他编辑器时，清单、选择组件和发送协议可保持不变。

```text
键入 / 或 @ → 目录查询 → 选择一条命令
                         ├─ reference → 原位插入引用
                         ├─ picker    → confirm → 确认后写入，取消不写入
                         │              live    → 勾选时同步，关闭后保留
                         └─ action    → 立即执行并返回编辑器

点击发送 → 导出有序草稿 → 校验 → 按引用准备提交内容 → 一次提交
                     └ 失败时保留草稿，标出对应引用
```

| 责任 | 输入与输出 |
| --- | --- |
| 插件目录 | `search({ trigger, query, scope, signal })` 返回可见命令摘要。`scope` 来自宿主当前工作区和会话。更新时按稳定 ID 保持高亮项。 |
| 交互层 | `choose(commandKey)` 或 `edit(reference)` 根据声明处理，返回插入、替换、已完成或取消。选择器不需要知道光标位置。 |
| 编辑器接入 | 捕获触发范围，映射位置，写入或移除节点，导出顺序正确的 `parts`。引用节点是已确认选择的唯一来源。 |
| 发送层 | `prepareSubmission(snapshot, signal)` 将完整快照转换为请求或带 `refId` 的错误。具体的入队、网络和结果回显由接入方完成。 |

#### 菜单与键盘

- [触发识别](src/features/plugin-command/composer/document.ts)和 [CommandMenu](src/features/plugin-command/composer/CommandMenu.tsx) 共用 `@` 与 `/` 的查询逻辑。`+` 打开全部工具且保留编辑区焦点，独立搜索框默认隐藏，可通过 `showToolSearch` 恢复。
- 单个空格继续匹配多词名称，例如 `@Stock list`。连续两个空格、起始空格或没有候选的多词短语结束搜索。Esc 后继续输入同一短语不会重新弹出。
- 在段首、空白或中文开标点后识别两种键，`@` 也接受紧接汉字的输入。排除邮箱、网址、路径中间、代码区、粘贴及输入法组词过程。菜单打开后上下键移动，Enter 选择，Esc 关闭并保留手打的查询。触发串没变时不反复弹出。没有匹配项时收起菜单，不显示空结果提示。修正查询后自动恢复候选，单词查询无匹配时第一次 Enter 只结束查询，避免误发草稿。
- 只替换本次命中的范围，不截断后文。异步检索按会话、触发键、查询序号丢弃过期结果。选择时再核对高亮项身份，不能因为列表刷新选到同一行的新工具。

#### 引用、弹窗和编辑

- 使用行内原子节点 `commandReference`。基本属性为 `{ refId, pluginId, revision, commandId, label, value }`。实时选择额外保留 `live: { groupId, key }`，仅用于编辑和回显，不进入模型请求。`value` 只保留可校验的最小选择数据，静态引用用 `null`。大结果用有权限和有效期约束的结果 ID，不塞整个列表。禁止把函数、凭据、完整配置或组件放进节点。
- 普通引用原位插入。支持一条消息混用多个插件和多次同名选择。编辑某个基金引用只更新它自己的 `refId`，取消编辑保留原值。未声明 `editable` 的引用仅可选中和删除，不弹窗、不重放命令。
- 首次弹窗只清除本次查询，并在编辑器内部保留临时书签。用 [ProseMirror 位置映射](https://github.com/ProseMirror/prosemirror-transform/blob/master/src/map.ts)随事务更新书签。默认模式在确认时核对当前草稿、调用实例和锚点，成功后一次事务写回并恢复焦点。锚点被删、旧弹窗被替换、会话切换或卸载时取消本次调用，晚到回调不得写到新位置。
- Backspace 整体删掉引用，撤销或重做同时恢复标签和绑定。外部粘贴按普通文字处理，不能从 HTML 属性或同名文本推断执行身份。可信的内部粘贴生成新的 `refId` 和分组 ID。恢复历史或切回草稿时只重建节点和可用状态，不触发选择、预处理或执行。
- 发送按文档树依次读取文字、换行与节点，不能只取纯文本或最后一个引用。普通消息照常发送。只有工具引用时提示补充问题。声明了 `formatText` 的股票引用会产生正文，可单独发送。

### 23.5 评审与验收

| 需要验证的实际情形 | 期望行为 |
| --- | --- |
| 同时注册内部紧凑模式和投研插件，再新增一种业务类型 | `/` 只看到内部功能，`@` 可搜索二者。新类型复用三种交互之一，不改编辑器。 |
| 选择多个条件后手工补充问句，再改一个数值区间 | 替换原区间，保留其余内容，确认后可直接改写正文。 |
| 选择多只股票，移除一只，再发送并重新编辑 | 撤销可整批恢复。两路请求按顺序保留剩余代码，重新编辑恢复带名称的引用。 |
| `@风险检查` 后接 `@基金筛选`，取消一次再确认两只基金 | Skill 直接引用，取消不留工具节点，确认后两个引用共存。发出前没有业务执行。 |
| 选中基金 A、B，编辑改成 B、C，再删除另一处同名引用 | 最终只处理仍存在的引用和 B、C。手打的同名文字保持普通正文。 |
| 同时选中两个互斥 Agent，或两家插件都有「风险检查」 | 互斥项明确提示，同名项按来源区分，绝不依靠展示名决定执行目标。 |
| 弹窗打开后切换会话、快速切换 `/` 和 `@`、中文输入法按 Enter | 旧结果不会写入新草稿，组词确认不会选命令或发送，菜单高亮保持准确。 |
| 选择后权限被撤销、版本下架、基金失效、第二个预处理失败 | 不部分提交，不静默降级成普通消息。错误对应到具体引用，其余内容仍可编辑。 |
| 双击发送、发送时继续输入、超时后重试、从历史再编辑 | 同一次提交不会重复执行业务动作。后续输入不丢，恢复的历史引用保留精确目标且不自动执行。 |

### 23.6 工作区落地与数据边界（2026-12-14）

#### 注册、选择和提交

- [命令核心](src/features/plugin-command/index.ts)独立于管理页、Workbench 和聊天业务。宿主创建 `CommandCatalog`，只在初始化时提供内部命令。[资源管理模块](src/features/plugin-management/index.ts)通过 `PluginWorkspace` 获取外部配置并注册到目录。`CommandComposer` 通过 `ComposerApi` 暴露草稿、焦点、命令调度和引用操作，插件拿不到 Tiptap 实例。聊天页只负责运行时、排队与发送。
- `GET /api/workspace/catalog` 返回启用状态、插件清单、Skill 摘要和 MCP 服务。进入设置后可搜索、刷新、新增、编辑、停用或删除。内置资源只能停用。`POST /plugins`、`POST /skills`、`POST /mcp` 均相对于 `/api/workspace`。传入上次读取的 revision，新建传 0。后端校验并原子写入新版本，冲突返回 409。成功后同步当前聊天菜单，未发布草稿不注册。
- 含后端待解析引用或意图的消息携带 `submissionId` 和有序 `parts`。直接引用 Skill 或 MCP 服务时使用 `skill:<id>`、`mcp:<id>`，组合插件保留自身标识和固定资源版本。后端再次验证可用性与动作类型，手动输入同名文本不会触发命令。`/` 紧凑模式在本地执行。

#### 复制核心组件与接入业务

| 需要的功能 | 复制和接入范围 |
| --- | --- |
| 独立输入框 | [CommandComposer.tsx](src/features/plugin-command/composer/CommandComposer.tsx) 是主组件。复制 [plugin-command](src/features/plugin-command/index.ts) 整个目录即可。V1 已冻结。已有业务样式按[增量清单](.agents/skills/plugin-common/references/v1-migration.md)保留，只接入逻辑。入口包含注册表、编辑器、提交和消息回显，保留 [composer](src/features/plugin-command/composer/index.ts) 导入路径。 |
| 资源注册与管理 | 增加 [plugin-management](src/features/plugin-management/index.ts)。`settings/` 维护管理页与 `PluginWorkspace`，`plugins/` 负责可信资源绑定和 MCP 选择器。管理模块依赖命令核心、[Skill 文件包与编辑器](src/features/ai-config/skill.ts)、[工作区请求](src/features/workspaceApi.ts) 和独立 Workbench。当前路径不依赖旧版 IndexedDB 仓库。 |
| 聊天业务 | [接入配置](src/chat/demo/extension-poc/plugins/resources.ts)提供投研、基金、时钟等资源模板和可信绑定。设置和聊天用同一份稳定的 `pocResources` 调用 `getPluginWorkspace`。不同宿主使用各自的数组或显式创建 `PluginWorkspace`。`systemIcons` 由宿主提供。 |
| 工作台 | 从 [workbench](src/features/workbench/index.ts) 导入并保留主题变量。聊天专用的来源定位、图表、看板、股票和回填动作在 [会话适配器](src/chat/demo/extension-poc/workbench/chatWorkbench.tsx) 注册。 |

从[聊天页](src/chat/demo/extension-poc/ExtensionPocPage.tsx)的 `<CommandComposer>` 进入[输入框主组件](src/features/plugin-command/composer/CommandComposer.tsx)。`useEditor` 初始化 Tiptap，`<EditorContent>` 是编辑区。同一个 `return` 中可调整引用区、`@` 和 `/` 按钮、模型控件插槽与发送按钮。[命令菜单](src/features/plugin-command/composer/CommandMenu.tsx)负责检索和键盘选择，[资源弹窗](src/features/plugin-command/composer/PickerDialog.tsx)挂载插件注册的选择器。

[ComposerSession](src/features/plugin-command/composer/ComposerSession.ts)按输入框管理选择、异步取消、撤销和发送状态。[提交模块](src/features/plugin-command/submission.ts)校验引用并通过 `toCommandRequest` 生成结构化请求。宿主负责入队、会话历史和网络发送。资源清单只包含可序列化数据，选择器和处理函数留在宿主。

运行 `pnpm check:extensions` 可复查[已列入的前端模块](scripts/check-extensions.mjs)。可复用模块、业务组件、`extension-poc` 和股票模块中的普通函数最多 15 行，按声明到结束的物理行数计算，包含首尾。返回 JSX 的 React 组件本身不限制长度，组件内的函数、箭头函数和事件回调仍单独检查。所有列入的文件都检查条件分支大括号、控制流和函数嵌套最多 4 层，以及在同一函数的 `try` 内直接抛出又自行捕获的异常。脚本还检查工作台和输入框的直接依赖。前端错误和校验提示用英文，业务名称、操作标签和服务端返回的错误原文保留。

#### 开发者添加内置功能

[股票插件](src/features/stocks/commands/index.ts)在 `manifest.commands` 定义稳定 ID、名称、别名、操作方式和资源，`bindings` 按 ID 绑定组件。`stockCommands` 从股票模块导出，[紧凑模式](src/chat/demo/extension-poc/plugins/compact.ts)由聊天页提供。宿主 [ExtensionPocPage](src/chat/demo/extension-poc/ExtensionPocPage.tsx) 在 `usePluginCatalog` 的 `internal` 列表注册。通过 `/` 或 `@` 均可搜索。后台发布的插件不能覆盖该命名空间。

- Stock Screener 参考[同花顺问财的条件选股](https://www.iwencai.com/screener)，把 66 个指标分成技术面、行情面、基本面、财务面、阶段表现、特色数据。选择下拉项会拼接问句，再选同一项可移除，数值区间同组替换。确认时返回 `{ kind: "text", text }`，只在草稿末尾追加文本。筛选条件由[本地规则](src/features/stocks/commands/conditions.ts)生成，确认不会自动发消息或请求行情。
- [实时选择](src/features/plugin-command/composer/livePicker.ts)由绑定声明 `pickerInteraction: "live"`，默认打开新命令时新建一组，点击已有标签时只读取同一命令、版本和组的存活引用。插件传入包含稳定 `key` 的完整选择，核心先整体校验，再按键更新、移除或追加，单次同步可一次撤销。空数组清空本组。更新期间保留弹窗和焦点，关闭、Esc 或点外部保留当前选择，过期回调失效。
- 插件可调用 `syncChoices(next, { suffix: " " })`，在每个新增引用的样式之外插入普通文本。省略选项时不追加。已有键不会重复追加。引用及其后缀在同一次编辑中写入和撤销。[后缀标记](src/features/plugin-command/composer/liveSuffix.ts)在草稿中通过 `suffixOf` 记录归属。取消勾选时只移除对应的自动后缀，保留原有空格和用户输入。插件的 `prepareSubmit` 和模型请求只接收文本内容。
- [Stock list](src/features/stocks/commands/StockList.tsx) 使用六位代码作为 `key` 和 `value`，`validate(value, label)` 核对名称和代码。每只股票保留独立的 `refId`，点击任一标签恢复同组选择，确认只关闭弹窗。`formatText` 保证纯文本复制和消息正文中的代码一致。与 Skill 等混用时，代码仍在有序 `parts` 的文本段中。历史中的 `commandDraft` 用于显示与重新编辑，模型只读取消息文本。
- 已用浏览器验证单项编辑、批量撤销、搜索、多选、复制和刷新后重新编辑。Stock list 开启空格后缀，连选两只股票时，A/B 请求正文均为 `[stock:000001] [stock:600519]`，消息首尾空白按原规则去除。静态名单仅用于交互，不提供证券行情。

#### 输入框插槽与插件状态

[输入框核心](src/features/plugin-command/composer/CommandComposer.tsx)通过 `slots` 提供四个 `ReactNode` 区域。`editorTop` 在已有 `children` 之前，`editorBottom` 在正文和工具栏之间，`toolbarStart` 紧挨 `+`，`toolbarEnd` 放在已有 `toolbarExtra` 和发送按钮之间。宿主控制各区域的内容和顺序。图片预览可放在状态栏前，或由宿主提供一个可横向滚动的定宽预览条放在 `toolbarStart`。插件组件和上传逻辑由接入方实现。发送和草稿协议保持不变。

- 仅设置工具栏插槽时仍显示默认 [PluginStatusBar](src/features/plugin-command/composer/PluginStatusBar.tsx)。显式放置状态栏会替代默认位置，自定义编辑区插槽时由宿主决定位置。
- 插件在本地绑定的 `status` 中配置展示。`inline` 默认并排、超宽换行，可以自定 `width`。`row` 独占整行。两种布局都可提供 `Content` 替换默认标签。组件接收 `label`、`value` 和 `dismiss()`。用户主动关闭时触发 `onDismiss`。自定义展示失败时回退到可关闭的默认标签。
- `action` 不声明 `status` 时维持临时提示。声明后，`run` 可以读取当前状态，执行成功后用返回的文本、`{ label, value }` 或默认命令名更新状态，返回 `null` 移除。外部也可通过 `ComposerApi.setStatus(key, data)` 控制已声明状态的命令，传 `null` 清理。
- [ComposerSession](src/features/plugin-command/composer/ComposerSession.ts)按输入框和命令隔离状态，原位更新，不写入编辑器。输入、提交和恢复草稿不改变状态。注销、版本更换、权限撤销和会话卸载后清理，过期动作结果不能重建旧状态。参见[接入示例](src/features/plugin-command/README.md#slots)。
- 确认和实时 Picker 声明 `status` 后都能读取当前状态副本，使用 `setStatus(data)` 和 `clearStatus()` 更新。弹窗关闭后旧回调失效。只展示选择时通过 `close()` 结束，状态不会附带到消息中。

#### 输入框的本地文件预览与语音入口

[聊天页](src/chat/demo/extension-poc/ExtensionPocPage.tsx)在当前会话注册内置 `File` 动作。通过 `@file`、`+` 或 `/` 选择 File 后直接打开本地多选框。取消保留已有预览。选择的文件只保存在组件内存中，[FilePreview](src/chat/demo/extension-poc/ComposerExtras.tsx) 在 `editorTop` 中排在 `PluginStatusBar` 前面。常见图片显示缩略图，其余文件和解码失败的图片显示文件名与大小。预览可横向滚动、单独移除，正文提交成功或会话卸载时清理，图片对象地址随预览释放。文件不上传，不写入正文、草稿、历史或发送参数，单独选择文件不会启用发送按钮。

`toolbarEnd` 在模型控件和发送按钮之间显示禁用的麦克风图标，未接入录音或语音识别。预览与图标的[样式](src/chat/demo/extension-poc/ComposerExtras.module.css)由聊天页单独提供。

#### 输入框的模型与工具预览

[聊天页](src/chat/demo/extension-poc/ExtensionPocPage.tsx)通过 `slots.toolbarEnd` 放置[模型控件](src/chat/demo/extension-poc/ModelControls.tsx)。当前固定为 DeepSeek，默认 Fast。点击模式名、拖动滑条或按方向键都可以切换模式。上方的联网搜索、数据分析、文件检索可单独开关。点击外部或按 Esc 收起，Esc 会把焦点还给入口按钮。

这一组状态仅由控件保存，切换会话或刷新后重置。调整开关不会修改 `@` 菜单、已选 MCP、提交参数或后端可调用的工具。插件试用输入框可以省略这个位置。

#### 用户消息回显

[用户消息正文](src/features/plugin-command/CommandMessageContent.tsx)根据发送时保存的 `commandDraft` 逐项还原文字、换行和引用标签，沿用输入框样式。标签只读，不提供单项编辑和删除。点击整条消息的「重新编辑」才恢复可操作的草稿。当前目录中的改名、停用和版本更新不影响历史标签，重新发送时再按第 23.3 节校验。没有可用快照时显示原文，不从手打标记推断命令。

例如，输入框与已发消息都显示 `[平安银行....000001]`。请求正文和模型历史仍为 `[stock:000001]`。消息回显不创建 Tiptap 实例，也不调用插件。

#### Skill 文件包

- 点击已发布的 Skill，在工作台按版本读取 `GET /skills/{id}/versions/{revision}`，默认渲染 Markdown 正文。新增时填写名称、描述、指令。根据名称生成符合格式的包名，导入已有包保留其名称。源码、表单与预览共享同一份 `SKILL.md`。支持导入 Markdown 或 ZIP、导出 ZIP，历史版本可作为新草稿再发布。
- 点击「新建文档」并输入 `guide`，创建 `references/guide.md` 并追加正文链接。上传的参考文档同样放入 `references/`。预览中的包内链接可直接打开文件。模型只收到正文与其中直接链接的 Markdown 或 TXT 参考内容。附件默认位于 `assets/`，保留原始字节，不自动执行或发送。
- 已发布插件固定引用的 Skill 版本。Skill 更新后可在插件中显式更新版本，停用或删除时关联入口失效。旧浏览器中的本机数据不会被自动上传或清除。

#### MCP 服务

- 进入「MCP 服务」新增，或从「新建插件 → MCP → 新增 MCP 服务」进入。填写免认证的 Streamable HTTP 端点，测试连接并勾选需要的工具。内嵌弹窗的「发布并添加」会保留原插件草稿。服务发布与插件发布彼此独立。
- `POST /mcp/test` 只初始化和枚举模型可见工具，发布时复核勾选范围。打开输入框选择器时，`GET /mcp/{id}/tools?revision=…` 返回仍然可用的已选工具。提交时只传 `toolName`，服务地址由后端解析。服务更新后需在关联插件显式确认新版本。
- 在 `@` 选择整个插件时沿用 `reference` 协议，以 `auto:plugin:<id>`、插件版本和命令 `use` 指定范围。只授权该插件实际绑定且可用的能力，不代点本地动作和表单。MCP 限于已授权且对模型可见的工具，Skill 先提供摘要，模型调用 `load_skill` 后按本轮许可加载正文。单选 MCP 工具和 Skill 仍走原流程。
- 显式选择工具时，后端只向模型提供本次选中的 MCP 工具，工具参数由模型按 schema 生成。A/B 对比时仅 A 能调用所选工具，B 分析问题。调用结果通过已有工具事件和模型续答返回。普通对话仍可使用已启用的内置工作区服务。仅当服务地址与 `copilot.mcp.url` 完全相同时，允许通过内置 MCP App 桥展示卡片。旧工作区在读取目录时会升级内置服务命令，保留原有启停状态和历史版本。
- 支持公网标准 HTTPS，受信的内网或 HTTP 端点由部署者通过 `copilot.mcp.allowed-urls` 明确配置。OAuth、密钥托管、stdio 和有副作用操作的单独审批仍待设计。

#### 会话与 Redis

- `GET/POST /api/workspace/sessions` 查询和新建会话。`GET /sessions/{id}` 与 `GET/PUT /sessions/{id}/messages` 分离目录和可见历史，`PUT /sessions/{id}/title` 更新标题。每个会话按顺序保存，未加载完成时不回写，版本冲突保护其他页面的新消息。
- [页面数据访问](src/chat/demo/extension-poc/chatHistory.ts)只收发普通数据。聊天页恢复 Agent A 主历史，包括命令快照、引用与工具卡片。切换设置保留当前聊天，切换会话释放旧 Runtime。模型按 `threadId` 独立追加消息，默认读取最近 10 条。
- [CompareChatRuntime](src/core/chat/runtime/CompareChatRuntime.ts) 的 `historyTurns` 兼容单分支 `messageIds`。多分支按同一个问题组织 `branches`，每项用 `sourceBranchId` 和 `messageIds` 从对应 Agent 的消息中读取回答。未指定 `selection` 时展示全部分支，最多一个分支可带选择记录。`createMultiBranchHistoryTurns(sources, { createTurnId })` 按首个来源的问题顺序关联其他来源。默认按问题消息 ID 匹配，工作台的「两轮对话示例」使用 `message.clientTurnId ?? message.id`，直接加载两份历史。其他来源有非空助手回答时保留该轮的所有消息，只有事件、工具调用或错误时跳过该分支。业务可通过 `isAnswerMessage` 自定义回答判定。
- 后端通过 Spring Data Redis 的 `StringRedisTemplate` 保存工作区、版本、消息列表和提交去重键。资源与会话不设置过期时间，去重窗口 24 小时。持久化级别取决于 Redis 的部署配置。当前未启用语义检索或独立的 Spring AI 记忆仓库。

### 23.7 资源与输入框的后续优化

> 2026-12-13 核对。保留注册、选择、发送三段流程，已补上批量插入。

| 优先级 | 当前具体问题 | 建议与验收 |
| --- | --- | --- |
| 已实现 | [输入框](src/features/plugin-command/composer/CommandComposer.tsx)支持外部批量插入 | 沿用校验、互斥组、光标和撤销逻辑。任一项失效时草稿保持原样，成功后一次撤销整批 |
| 随下一种资源做 | [资源配置](src/features/plugin-management/settings/ResourceEditor.tsx)和[资源实现](src/features/plugin-management/plugins/providers.ts)分别判断分类、默认命令、允许的行为与绑定 | 每种资源在同一处声明分类、可选交互、发送方式和校验。配置表单与安装校验共享声明，后端保留独立鉴权与参数校验。新增资源不需要修改 Tiptap。 |
| 补齐发送规则 | [发送准备](src/features/plugin-command/submission.ts)根据是否有 `formatText` 判断引用能否单独发送，格式化和发送资格因此耦合 | 独立声明「可单独发送」。股票可以直接发，Skill 仍需问题。改变复制格式不会改变发送资格。失效引用保留原标签，提示用户重新选择，禁止自动改用新版。 |

### 23.8 外部触发命令、重选和回填

宿主通过 [ComposerApi](src/features/plugin-command/contract.ts) 传递当前输入框的操作。给工具栏、消息卡片或工作台提供所需的回调即可。以下操作均不会自动发送消息。

```ts
invokeCommand(key: CommandKey): boolean
editReference(refId: string): boolean
insertReferences(key: CommandKey, choices: readonly Choice[]): readonly string[]
```

- 需要执行命令时调用 `invokeCommand`。`key` 指定 `pluginId`、`revision` 和 `commandId`。[调度逻辑](src/features/plugin-command/composer/ComposerSession.ts)复用命令菜单的注册校验、引用插入、弹窗和立即执行流程。外部调用保留触发文本和选区内容，在选区末尾插入引用。纯文本选择器仍追加到文末。
- 修改当前草稿中的可编辑引用时调用 `editReference`。按 `refId` 定位原引用，校验当前版本、可用性和引用值。确认模式原位替换，实时模式恢复同组选项。默认重新触发会建立独立选择组。
- `instanceMode` 默认 `multiple`。声明 `single` 后，`@`、`/`、`+` 和 `invokeCommand` 在当前草稿内复用同一命令与版本的标签或 Live 组。固定引用不重复写入，确认模式恢复 `initial` 并原位更新，Live 组通过 `choices` 回显。取消保留已提交值，删除或发送成功后可重新创建。纯文本没有引用身份。
- 两个调度方法同步返回是否受理。输入框未就绪、禁用、正在组词或发送、已有选择器或动作进行中、命令失效或用户拒绝替换互斥引用时返回 `false`。弹窗选择和异步动作各自沿用原有生命周期。参见[外部调用示例](src/features/plugin-command/README.md#history)。
- 已经拿到选项时可调用 `insertReferences`，写入前校验当前注册版本和全部选项。在选区末尾一次写入，保留选中文字，返回新引用 ID 列表。单项写入可使用 `insertReference`。

### 23.9 选择器位置与行内引用（2026-12-17 已实现）

[命令核心](src/features/plugin-command/index.ts)持有定位、键盘、光标书签、提交和回显。[资源管理](src/features/plugin-management/plugins/providers.ts)只把可信的本地绑定转交给目录，切换成纯文本提交时保留展示配置。选择器组件、样式和回调均不进入清单、草稿或请求。参见[接入示例](src/features/plugin-command/README.md#presentation)。

- `menuPlacement` 控制 `@` 和 `/` 的候选菜单。每条命令的 `CommandBinding.pickerPresentation` 独立控制选中后的选择器。省略或指定 `{ mode: "dialog" }` 时沿用居中弹窗。`mode: "popover"` 锚定整个输入框。两种模式的外框默认由内容撑开，插件可用 `width` 指定像素数或 CSS 宽度值，核心保留视口边距。
- [选择器容器](src/features/plugin-command/composer/PickerDialog.tsx)默认使用 `dismissMode: "auto"`，显示标题和关闭按钮。手动模式 `"manual"` 默认隐藏 ×，忽略外部点击、失焦和 Esc。插件调用 `close()` 关闭，或使用 `confirm(result, { close: true })` 在写入成功后关闭。Picker 的 `insert`、`insertText`、`confirm` 和 `syncChoices` 提供布尔反馈。浮层打开时仍可发送已写入的草稿，成功后沿用统一清空逻辑，失败保留。关闭前由当前 Picker 管理写入，宿主单条和批量引用插入使用同一编辑锁。异步 Action 完成时保留其他控件的焦点。点击标题或空白区域后宿主将焦点还给输入框时，两种模式都保留弹窗。禁用、卸载和会话失效仍清理。命令可通过 `pickerPresentation.showCloseButton: false` 只隐藏 ×，或用 `showHeader: false` 隐藏整行，交给插件绘制。无内置标题时沿用命令名作为无障碍名称。插件内部可用 `preventDefault()` 优先处理 Esc。
- 外框样式由 `pickerPresentation.className`、`style` 和 `unstyled` 控制。默认沿用现有外观，新增样式单独放在 [Picker.module.css](src/features/plugin-command/composer/Picker.module.css)。浮层仅提供可用尺寸 CSS 变量，宿主可覆盖宽高限制。两种模式都通过 `getPopupContainer()` 提供独立的下拉容器，避免撑高或裁剪表单，并保留原生模态下的交互。插件自行控制下拉定位，参见 [Stock Screener](src/features/stocks/commands/StockScreener.tsx)。
- [定位逻辑](src/features/plugin-command/composer/pickerPosition.ts)跟随滚动、视口、输入框和选择器尺寸变化。浮层 `placement` 支持 `"above"`、`"below"` 两种偏好和 `"auto"` 自动选边。插件可传 `({ above, below }) => "above" | "below"`，按两侧可用高度（px）直接决定方向，核心按选定方向定位并提供滚动。浮层始终保持非模态，插件负责内部布局和窄屏适配。沿用同一个选择器实例，保留筛选状态。选择器内的点击、空白区域和同一 React 树下的 Portal 下拉选项属于内部交互。自动模式下 Esc 恢复编辑焦点，浮层外点击或焦点移出时取消且不抢焦点。真正的插入位置仍由 [ComposerSession](src/features/plugin-command/composer/ComposerSession.ts) 的文档书签决定。
- 固定引用和选择器返回的 `Choice` 均为原子节点。`referenceClassName` 设置外框，`ReferenceContent` 渲染内容。[ReferenceView](src/features/plugin-command/composer/ReferenceView.tsx) 复用编辑器的 React 树和只读消息展示。光标不能进入引用内部，退格或 Delete 整块删除，支持撤销。仅当选择器命令启用 `editable: true` 时，核心给编辑器中的引用绑定点击重开。
- 消息带 `catalog` 和完整快照时按同版本命令重新校验，仅读取展示信息。没有对应绑定、只有脱敏快照或渲染异常时显示原标签。复制与发送仍遵循原有 `formatText` 和 `prepareSubmit`。
- `picker + text` 可调用 `insertText(text)` 从触发位置连续写入正文并保持弹窗打开，关闭不回滚。确认模式的 `confirm({ kind: "text", text })` 仍追加到文末，默认按关闭策略处理。两种正文都可逐字编辑，点击不会重开。逐字编辑时保留 Markdown 样式、光标锚点浮层与指定侧栏容器留待单独设计。

## 24. 右侧 Workbench 首版设计

> 2026-12-13 已接入 `/extension-poc`。第 24.1 节保留产品研究，第 24.2～24.4 节说明公共接口，第 24.5～24.6 节区分浏览器能力和隔离保证，第 24.7 节介绍消息联动，第 24.8 节列出验证范围，第 24.9 节说明资源如何选择运行环境与调度优先级，第 24.10 节说明插件管理和本地示例。

**决策**　先让没有聊天的页面也能独立打开、切换、关联和关闭资源。聊天页只提供当前可用的资源、来源定位和「加入输入框」等操作。关闭工作台不得停止对话，打开资源也不等于把内容发给模型。

### 24.1 Codex 如何组织工作区

#### 桌面端能确认的行为

| 观察点 | 证据 | 对我们有用的设计 |
| --- | --- | --- |
| 新标签页 | 本次截图中，顶部有标签、展开和收起。中间可搜索文件或输入 URL，下面有 Side chat、Terminal、Page、Files 和建议项。[浏览器指南](https://learn.chatgpt.com/docs/browser?surface=app)也确认新标签页和聊天链接均可打开网页 | 新标签页是资源入口。搜索、快捷项、推荐、消息卡片均可产生同一种打开请求。推荐算法未公开 |
| 布局和标签 | [桌面端快捷键](https://learn.chatgpt.com/docs/reference/commands)支持全屏、并排、隐藏、切换及重开标签。[更新日志](https://learn.chatgpt.com/docs/changelog?type=chatgpt-desktop-app)的 26.409 和 26.410 还记录了拖动排序、文件预览和会话内终端标签 | 分开保存布局、标签实例和资源状态。收起后再展开应回到原来的位置 |
| 文档和网页 | [Page](https://learn.chatgpt.com/docs/space/pages)是可以编辑、引用和评论的文档。[内置浏览器](https://learn.chatgpt.com/docs/browser?surface=app)使用独立于日常浏览器的配置，支持本地网页、元素评论和受控操作 | Page 以文档 ID 定位，网页以 URL 或已有浏览器标签定位。访问页面、读取选区和操作页面需要不同能力 |
| 侧聊和终端 | [Side chat](https://learn.chatgpt.com/docs/app/slash-commands)可以与主会话并行。[Terminal](https://learn.chatgpt.com/docs/integrated-terminal)关联当前项目或 worktree，可执行脚本，当前输出可供助手读取 | 资源有自己的会话或进程。切换显示位置、读取输出、执行命令要分开授权 |
| 从内容回到对话 | [浏览器评论](https://learn.chatgpt.com/docs/browser?surface=app)允许标记元素后再发送反馈。[更新日志](https://learn.chatgpt.com/docs/changelog)也记录了从 diff 在对应行打开文件、发送后预览所选文字 | 传递目标和具体位置，在用户确认时再生成引用。选区变化本身没有写入或发送权限 |

**当前桌面客户端可见的打开接口**　`open_in_codex` 接受一个带类型的 `target`，默认发往发起请求的窗口和会话。可选的 `threadId` 负责投递范围。下面列出关键字段，省略了无关选项。该接口体现当前客户端对助手开放的能力，公开文档没有承诺它是面向第三方的稳定 SDK。

| 目标 | 定位字段 | 区分的概念 |
| --- | --- | --- |
| `file`、`library-file` | `path` 与可选 `line`，或 `libraryFileId` | 同一文件可以从不同行打开。资料库文件有自己的 ID |
| `page` | `pageId` | 可协作的文档与访问它的网页地址分开 |
| `browser` | `url` 或已有 `tabId` | 新建一次浏览与找回某个已有浏览状态分开 |
| `terminal` | 可选 `sessionId` | 终端会话、面板标签、模型一次命令的进程 ID 分开 |
| `review` | 可选 `path`、比较视图或基准分支 | 同一文件可同时作为源码和差异视图打开 |

例如，在当前会话请求展示一个文件中的第 48 行，输入只需要以下信息。`placement` 属于展示位置，`line` 属于阅读位置，都不决定文件身份。

```json
{ "placement": "right", "target": { "type": "file", "path": "docs/guide.md", "line": 48 } }
```

接口只负责请求展示。读取文件、操作浏览器或读取当前终端输出是其他能力。截图中的 Side chat 有独立入口，本次打开接口没有对应的 `target`。**新标签页上的每个入口不必都对应一种视图**，例如 Files 可以先打开选择器，再把用户选中的文件交给阅读器。

#### 公开源码如何实现类似交互

[OpenAI 的架构说明](https://openai.com/index/unlocking-the-codex-harness/)把会话运行与客户端展示分开。[App Server 协议](https://learn.chatgpt.com/docs/app-server)提供线程、轮次、文件和执行等能力。下面逐条引用的是 **Codex 开源终端客户端（TUI）**。它提供了可核对的实现参考，不能据此断言桌面端采用同一套代码、进程划分或插件注册表。

| 公开实现 | 可复用的判断 |
| --- | --- |
| [打开请求](https://github.com/openai/codex/blob/rust-v0.177.0/codex-rs/tui/src/open_in_codex.rs#L79-L124)校验路径和行号，限制待处理数量，在所属线程下解析路径，投递打开事件后返回 `queued` | 请求被接收和视图已可用是两个状态。不要用一个成功布尔值表示整个过程 |
| [侧栏状态](https://github.com/openai/codex/blob/rust-v0.177.0/codex-rs/tui/src/app/sidebar.rs#L82-L116)分别保存内容、`tabs`、`visits`、焦点、隐藏状态和待处理文档 | 拖动标签改变排列，切换标签改变最近访问，隐藏保留可恢复内容。后台完成的请求不能抢焦点 |
| [文档打开逻辑](https://github.com/openai/codex/blob/rust-v0.177.0/codex-rs/tui/src/app/sidebar_document.rs#L777-L871)按后端和路径查找已打开文档，区分用户与模型来源、实时阅读与快照，能复用时只移动定位点 | 资源身份、查看位置、访问权限独立。一个低权限请求不能通过复用已打开的高权限标签获得额外数据 |
| [文档状态](https://github.com/openai/codex/blob/rust-v0.177.0/codex-rs/tui/src/app/sidebar_document.rs#L267-L369)在本页处理加载、显示和错误。[文件监听](https://github.com/openai/codex/blob/rust-v0.177.0/codex-rs/tui/src/app/sidebar_document/watch.rs)随对应视图释放 | 每个标签独立加载、隔离错误、取消和清理，外层不重建会话 |
| [主分支的链接返回逻辑](https://github.com/openai/codex/blob/main/codex-rs/tui/src/app/sidebar_visibility.rs#L34-L165)还记录跳转来源、焦点和阅读位置，处理重复跳转 | 标签顺序、最近访问顺序和链接返回路径解决三种不同的导航需求。来源关联另存，不随导航栈一起清空 |

**我们的取舍**　Codex 的文件打开路径明确带有线程归属。我们把这个约束留在接入层，由外部绑定工作台实例与当前作用域。下面的统一资源注册是本项目的设计选择。公开的目标类型和 TUI 分支逻辑不能证明桌面端内部存在一个可安装任意组件的通用注册表。

### 24.2 独立模块与新标签页

[src/features/workbench/](src/features/workbench/index.ts) 独立维护标签、搜索、视图选择、交互分发和清理。不导入 `chat`、`plugin-command`、Tiptap、MCP 客户端或具体业务目录。可单独挂载一个空工作台，未提供资源时仍能看到新标签页和空状态。

```mermaid
flowchart TB
  Entry["新标签页 · 搜索 · 推荐"] --> Open["统一打开请求"]
  External["外部入口，例如消息卡"] --> Open
  Open --> Provider["提供方检查访问范围"]
  Provider --> Tabs["工作台复用或分配标签"]
  Tabs --> View["解析资源并在允许的环境展示"]
  View -->|"报告选区或关联目标"| Tabs
  Tabs -->|"用户确认"| Actions["可选的宿主操作"]
  Actions --> Locate["定位来源"]
  Actions --> Draft["加入输入框"]
```

| 工作台负责 | 接入方负责 |
| --- | --- |
| 新建、排列、复用、激活、隐藏、关闭标签与恢复焦点 | 提供可见的快捷入口、资源搜索、规范化 ID、内容读取与鉴权 |
| 显示加载、内容、错误和重试，约束视图权限和生命周期 | 提供领域视图和选区校验，例如文档行号、股票代码或订单 ID |
| 管理当前选区、链接跳转、返回和可用操作 | 决定是否有「定位原消息」「加入输入框」「另开侧聊」，以及操作如何生效 |
| 管理本实例内部的状态 | 决定工作台出现在哪个位置、归哪个作用域、何时销毁实例 |

**新标签页的交互**

- 顶部保留新建、标签、关闭、展开与收起。新标签页优先聚焦搜索。使用快捷入口或推荐打开资源时，优先占用当前空白标签。若目标已打开则切换过去，避免遗留多余空标签。
- 搜索聚合已注册且有权限的资源。可识别的 URL 显示明确的打开方式，按 Enter 才导航。输入过程中不把查询发给未知站点。取消旧搜索，一个来源超时不阻塞其他结果。
- 快捷入口根据当前宿主能力生成。可用资源少时直接列出，不展示空分类。推荐区提供本会话近期回复、打开过的图表和带标记的示例图表，不预加载网页、不自动打开、不启动终端。权限变化后重新过滤。
- 当前快捷入口有会话回复、本地文件、股票列表和运行日志。输入网址可以打开网页资源。搜索框用方向键和 Enter 选择。标签用左右键切换、Shift 加左右键调序、Delete 关闭。工作台内按 Esc 收起，搜索有内容时先清空。

### 24.3 资源接入和展示

[WorkbenchStore](src/features/workbench/WorkbenchStore.ts) 按实例保存注册项与标签，配合 [Workbench](src/features/workbench/Workbench.tsx) 独立挂载。应用只从[公共入口](src/features/workbench/index.ts)导入，完整字段见[契约](src/features/workbench/contract.ts)。只有随宿主发布的接入代码能注册组件或动作。远程 UI 方案中的 `mount` 只适用于第 19 节隔离页内部。

| 接口 | 职责 |
| --- | --- |
| `register` | [单视图接入](src/features/workbench/README.md)。一次注册资源、组件和该类型的操作，返回统一注销函数。多视图、共享视图和沙箱继续使用下方接口 |
| `registerProvider` | 按 `type` 声明 `views`、`execution`、快捷项、搜索与可选地址识别。`canOpen` 检查权限，`resolve(target, signal)` 只解析标题、图标和已批准的视图名 |
| `registerView` | 为本地视图注册组件。组件拥有正文布局，接收 `target`、`output`、`active`、`signal`、`selection`、`setSelection`、`requestOpen` 和 `fail` |
| `registerSandboxView` | 注册经过宿主审核的 iframe 容器，必须明确配合 `execution.mode = "sandbox"`。实际的 iframe 权限、来源和消息校验由容器实现 |
| `preparePreview(type, input, signal)` | 内联预览可直接借用已注册的 Worker，无需打开标签。输入由受信接入层生成，调用方在视图离开时取消 |
| `registerAction` | 宿主通过 `when` 和 `enabled` 决定动作是否显示和可用。`run(context, signal)` 在点击时重新验证选择，支持异步取消和成功后清空选择 |
| `open` | 接受 `{ type, id, revision?, at? }`，可传 `{ source, mode, focus }`。同步返回标签 ID，解析与渲染随后完成。`mode: "new"` 强制新开，`focus: false` 不切换当前标签 |
| `close`、`dispose` | 单页释放与整实例销毁。各注册接口均返回可重复调用的注销函数。注销提供方会关闭其标签并撤销相关操作及计算任务 |

`useWorkbenchLifetime(store, setup)` 按实例初始化。替换注册回调不会重置标签或选区，切换实例和卸载时释放资源。`Workbench` 和 `WorkbenchSplit` 支持 `className` 与工具栏、标签标题、新标签页插槽。

#### 给某种资源单独定义布局

以下 TSX 可在前端项目根目录使用。外部为每个作用域创建一个实例，渲染 `panel`，离开该作用域时调用 `workbench.dispose()`。真实场景用已经获准访问的业务数据替换 `reports`。可以把报告详情做成分栏看板或可交互图表，外层标签栏与故障恢复保持一致。

```tsx
import { Workbench, WorkbenchStore } from "./src/features/workbench"

const reports = new Map([["monthly", "月度报告"]])
const workbench = new WorkbenchStore()

workbench.register({
  type: "report",
  shortcuts: [{ title: "月度报告", target: { type: "report", id: "monthly" } }],
  canOpen: ({ id }) => reports.has(id),
  resolve: ({ id }) => ({ title: reports.get(id)! }),
  View: ({ target, setSelection }) => (
    <article>
      <h2>{reports.get(target.id)}</h2>
      <button onClick={() => setSelection({ kind: "report", ids: [target.id] })}>
        选中这份报告
      </button>
    </article>
  ),
  actions: [{
    id: "copy-title",
    label: "复制标题",
    enabled: ({ target, selection }) => selection?.ids[0] === target.id,
    run: ({ target }) => navigator.clipboard.writeText(reports.get(target.id)!),
  }],
})

export const panel = <Workbench workbench={workbench} />
export const openReport = () => workbench.open({ type: "report", id: "monthly" })
```

提供方负责把 ID 规范化，作用域由宿主绑定。实例内的 `type + id + revision` 决定是否复用，`at` 只负责定位。[ResourceVersions](src/features/workbench/ResourceVersions.ts) 按实例维护快照。宿主用 `capture(identity, signature, data)` 提供逻辑标识、内容签名和只读数据。相同类型、标识与签名复用目标，`lookup` 按版本读取，`latest` 枚举每项最后创建的版本。若同一对象需要同时开两种独立视图，使用不同资源类型或显式新开，不能用不同权限的请求共享同一个标识。相同目标在解析中再次打开会复用请求。打开失败只影响该页，重试生成新的生命周期和 `AbortSignal`。解析超时为 15 秒，搜索等待上限为 4 秒。

### 24.4 交互与关联

工作台内部区分四个对象。资源可以长期存在，标签只活在当前实例里，选区随用户操作变化，来源关系用于回答「从哪里来」。

| 概念 | 示例 | 生命周期 |
| --- | --- | --- |
| 资源 `target` | 文件 `docs/guide.md`、某次股票结果的快照 | 可按授权重新解析。标题和 URL 的显示文本不充当实例 ID |
| 视图 `tabId` | 同一文档的阅读页和独立预览页 | 每次新建分配唯一 ID。关闭某个视图不删除资源 |
| 选区 `selection` | 图表数据点的索引、按勾选顺序排列的两个代码 | 只属于当前视图的当前内容版本。重载后先失效，用户明确确认后才可生成可带走的引用 |
| 关联 `source → target` | 说明文档指向明细、两条消息指向同一文件 | 由发起打开的宿主记录，可多对一。来源不可用时保留目标并提示，禁止跳到其他同名内容 |

**交互**　受信视图通过回调报告失败、选区变化或请求打开关联目标。用户可执行的操作来自宿主注册，例如「在新标签打开」「定位来源」「加入输入框」。按钮由宿主绘制。宿主在显示和执行时核对来源、资源、选区类型、权限及当前版本。普通网页没有通道。远程视图不能调用任意宿主函数，也不能冒充用户点击按钮。

**关联**　工作台维护目标间的导航和来源记录。外部来源可以登记为只支持定位的目标，由外部宿主处理。`source` 不授权读取原文，不能由子页面伪造。目标复用时保留多个来源，默认返回最近一次明确跳转的来源。失效来源不跳到同名内容。引用取当前选择的快照或受控 ID，之后改变选区或关闭标签不影响已有引用。

例如，文件阅读器上报第 12～18 行的选区。单独运行时宿主可以只注册「复制选区」。聊天接入层另外注册「加入输入框」，点击时才用当前权限和版本获取相应行。两者接收同样的选区数据。外部宿主可以通过 `registerAction` 扩展操作，未提供的动作不展示。操作执行中禁止重复确认，切换来源或内容版本后取消过期操作。

**三个容易混淆的顺序**

- **标签排列**决定相邻切换顺序。拖动标签只改变排列。
- **最近访问**决定关闭当前标签后默认切回哪一页。关闭后台标签不改变当前页。
- **链接返回**记录用户从哪个位置跳来。A 文档第 48 行 → B 页面 → C 明细，点「返回」先回 B，再回 A 第 48 行。通过链接打开的新页直接关闭时优先恢复仍有效的来源。手动切换标签结束这次连续返回，保留可主动定位的来源。循环跳转不重复入栈。

### 24.5 Terminal、Console 和网页

| 用户要做的事 | 适合的资源 | Web 端能力 |
| --- | --- | --- |
| 看业务日志、工具进度和报错 | Console / 运行日志 | 消费当前应用主动提供的脱敏事件，按来源过滤，限制条数和大小。首版提供只读视图，不改写全局 `console`，不执行用户输入的脚本 |
| 调试网页的 DOM、脚本或网络 | 浏览器开发者工具 | [Chrome Console](https://developer.chrome.com/docs/devtools/console/)用于日志和 JavaScript 调试。普通网页没有把原生 DevTools 面板嵌入自身或读取任意跨域页面控制台的标准接口。[DevTools 扩展](https://developer.chrome.com/docs/extensions/how-to/devtools/extend-devtools)和 [Codex 浏览器开发者模式](https://learn.chatgpt.com/docs/browser?surface=app)使用另外授予的调试能力 |
| 运行项目脚本、Git、交互式 Shell | Terminal | 需要真实执行环境。前端可用 [xterm.js](https://xtermjs.org/docs/guides/security/)展示输入输出，执行侧由独立受控环境提供伪终端（PTY）。运行在哪一台机器、哪个目录、使用谁的权限都必须可见。连接服务器不会自动获得用户电脑上的 Shell |
| 阅读项目文件或 Page | 文件阅读器、文档编辑器 | 由授权文件源或文档服务提供内容。路径只在其所属来源有意义。普通浏览器不能凭字符串路径浏览整台电脑 |
| 打开网站 | 网页预览或外部浏览器 | 按第 24.6 节处理。普通网页预览不承诺具有 Codex 桌面浏览器的配置、登录能力、页面标注或调试权限 |

Codex 的公开 [`command/exec` 协议定义](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/v2/command_exec.rs)和[服务端实现](https://github.com/openai/codex/blob/main/codex-rs/app-server/src/command_exec.rs)能验证 PTY、标准输入、输出增量、调整尺寸和终止这些机制。[App Server 文档](https://learn.chatgpt.com/docs/app-server)还说明命令可以独立于聊天轮次运行。公开材料不足以确定桌面可见终端使用哪条内部链路，不能把进程 ID 用作桌面终端会话 ID。

**本项目已提供只读运行日志。** [运行日志](src/chat/demo/extension-poc/workbench/SessionViews.tsx)可按 Agent 筛选，会话内显示最近 30 轮分支状态及工具、MCP、插件的名称和进度。不回显原始输入、工具参数、结果或异常正文。切走标签时暂停监听工具变化。普通网页调试仍使用浏览器开发者工具。后续确需终端时，使用独立授权的执行环境、按用户和项目绑定的短期会话、输出限流及超时回收。连接挂起、重连和终止进程分别处理。关闭前明确是否结束进程，刷新不重跑命令。禁止给网页或 MCP 视图转发 Shell 输入。

### 24.6 隔离与故障恢复

**需要同时保护权限和可用性。** 本节包含首版实现与后续接入规范。已落地的浏览器路径包括本地受信组件、可终止的计算任务、无脚本网页预览和已有 MCP 经营看板的受限消息桥。远端内容不得读取或修改 Chat。某个标签的加载、渲染、交互或销毁失败时，其他标签和 Chat 仍应可用。浏览器中的内存耗尽、主线程卡死和整个进程崩溃另有边界。

```text
页面宿主（掌握窗口布局、强制关闭和重新打开）
├─ Chat（Runtime、队列、流、消息、输入框和草稿）
└─ Workbench 自己的错误边界
   ├─ 标签管理、导航、权限判断与恢复操作
   ├─ 标签 A 的错误边界 → 已审核的内置阅读器
   └─ 标签 B 的错误边界 → 沙箱页面或受控的远程视图
```

- **壳层可丢弃。** 错误边界和异步加载占位只包右侧。Chat 和 Workbench 是兄弟区域。宿主始终保留一个不依赖工作台代码的关闭入口。工作台异常时只替换右侧，允许关闭或重新创建工作台。禁止重载整个页面、重建 Chat、清空输入框或停止 A/B 流。全屏与并排只改变布局。
- **单页可恢复。** 各标签单独捕获渲染错误。事件、异步请求、消息解析和清理各自处理异常，[React 错误边界](https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary)无法覆盖所有异步与事件回调。失败页提供重试、关闭或外开，重试只重建该视图，不重新执行原业务。短时间重复失败后停止自动重试。
- **请求有归属。** 加载、选区、动作回复都绑定实例、`tabId`、本次加载序号和授权版本。关闭、导航、重试或撤权先使旧序号失效，再取消请求、终止计算、关闭消息端口、释放订阅并移除视图。晚到结果直接丢弃。用户已切换焦点时，后台成功只更新对应页。
- **主页面不托管任意脚本。** 随宿主发布的内置视图限制数据量、渲染成本和样式范围。大图表的解析和聚合交给可终止的 [Web Worker](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers)，支持 [OffscreenCanvas](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas) 时在 Worker 内生成图层。远端 HTML、脚本和独立部署的业务代码不得通过主页面的 `import()`、`eval` 或 HTML 注入执行。

#### 按资源决定运行环境

| 资源 | 运行位置 | 允许的交互与失败退路 |
| --- | --- | --- |
| 只读文件、声明式表格、内置股票列表 | 宿主内受审组件，逐标签错误边界 | 只接收经过校验的数据。富文本清洗，链接和动作按允许列表处理。格式不支持时显示安全摘要 |
| 大图表 | 受信模块 Worker 执行计算，React 显示摘要、坐标轴、选区和当前页 | 可用时离屏绘制，缺少绘制能力时显示采样 SVG。Worker 不可用时提示错误并允许重试 |
| 普通网址 | 默认在外部浏览器打开。经批准且允许嵌入的网站才可用受限 iframe 预览 | 不授予消息桥、应用身份、选区读取或自动化权限。保留外开入口。用户输入的 URL 不触发服务端代抓。禁止把当前聊天页递归嵌入自己 |
| 可协作业务页面、MCP App | 独立来源的隔离页，最小化 iframe 权限，MCP App 沿用其协议 | 只开放当前视图获准的方法，初始化失败时降级为摘要。读取业务数据和调用工具各自鉴权，禁止默认转发 |
| 需要强故障隔离的未知页面或可执行内容 | 当前 Web 页内不执行。可选择外开、受限的独立进程或服务端隔离环境 | 无合适环境时拒绝运行，保留安全文本或链接。即使外开也不向其传递聊天状态 |

**网站限制。** 先校验 URL 的协议、来源和用途，默认只接受 HTTPS，本机回环地址使用 HTTP 时也需显式配置。聊天宿主从 `VITE_WORKBENCH_EMBED_ORIGINS` 读取逗号分隔的精确来源，再传入[网页提供方](src/features/workbench/web.tsx)，例如 `https://reports.example.org,https://docs.example.org`。不填时所有 HTTPS 链接只提供外开。拒绝含用户名或密码的地址，当前应用自身的来源不嵌入。预览使用空 `sandbox` 与 `no-referrer`，没有消息桥。遵守目标站的 [CSP `frame-ancestors`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors) 和 [X-Frame-Options](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Frame-Options)。不能通过改写响应头绕开站点选择。外开使用 `noopener noreferrer`。普通跨域站点没有就绪协议，[iframe 的 load 事件即使失败也可能触发](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#error_and_load_event_behavior)，不得声称已验证加载成功。外开选项始终可见。

**后续接入受控页面的通信要求。** 默认收紧 [iframe sandbox](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#sandbox)、CSP 和浏览器权限。禁止随意导航顶层、打开弹窗或申请设备权限。需要脚本时单独授权。与宿主同源的嵌入内容不可同时放开脚本和同源权限。

- 可验证来源的协作页在握手时核对精确 `origin`、对应的 `event.source` 和本次实例，使用明确目标源。可用 [MessageChannel](https://developer.mozilla.org/en-US/docs/Web/API/Channel_Messaging_API) 将后续消息限定在独立端口。页面导航后撤销旧通道并重新鉴权。[postMessage 注意事项](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage#security_concerns)
- 沙箱 `srcdoc` 可能产生不透明来源，`origin === "null"` 不能证明身份。只接受宿主创建并绑定的预期窗口和本次协议实例，不向未知窗口广播内容。无法核验归属时只读或拒绝接入。对消息的类型、大小、频率、方法、参数和返回对象设限。桥接错误不能抛到聊天页。
- [OpenAI 的 MCP UI 文档](https://developers.openai.com/plugins/build/chatgpt-ui)说明了沙箱、资源和消息桥。这些是可复用的插件协议证据，无法据此断定 Codex 的整个内置浏览器也是 iframe。

**保证范围。** [Chromium 的站点隔离](https://www.chromium.org/Home/chromium-security/site-isolation/)以站点为单位，跨源不一定跨站，Web 应用无法为每个标签强制分配独立进程。沙箱、错误边界和超时不能保证在共享进程卡死或内存耗尽时 Chat 仍然响应。若业务要求恶意或失控内容也绝不能拖住 Chat，应禁止在本页执行该类内容，使用单独受限进程或远端渲染，并对故障恢复做独立验证。

**浏览器机制验证（2026-12-13）**　在 Chrome 158 的独立测试页用 Playwright 拦截并模拟两个源。被 `frame-ancestors 'none'` 拒绝的 iframe 仍触发 `load`，没有触发 `error`。另一个启用 `sandbox="allow-scripts"` 的子页主动抛出异常，父页仍能持续更新、保留并编辑草稿、记录本地提交和移除子页。这只验证了浏览器的事件和普通脚本异常行为。真实 Chat 联调和资源耗尽场景仍按下方验收要求执行。

### 24.7 在现有聊天页接入

[ExtensionPocPage](src/chat/demo/extension-poc/ExtensionPocPage.tsx) 通过 [useChatSession](src/chat/demo/extension-poc/useChatSession.ts) 管理会话并持有输入框，[会话适配器](src/chat/demo/extension-poc/workbench/chatWorkbench.tsx)绑定本次会话的资源与操作。[ResponsiveSidePanel](src/chat/demo/extension-poc/ResponsiveSidePanel.tsx)负责聊天设置与工作台的切换，和插件管理共用[分栏组件](src/features/workbench/WorkbenchSplit.tsx)。内容区宽度达到 900px 时默认并排，可拖动分隔条、双击还原或用方向键调宽。窄屏覆盖聊天，加入输入框或定位来源后自动收起。临时打开聊天设置、插件管理再回来，标签和选择保留。切换会话时销毁旧实例，刷新后从 Agent A 主历史手动重新打开已保存的结果。

#### 组件挂载、数据流与线程边界

**聊天区与工作台共用 React 根节点，资源可以独立选择计算环境。** [应用入口](src/main.tsx)创建根节点，[路由](src/App.tsx)按需加载 `/extension-poc`。React、DOM 与输入交互在主线程，只有已登记的后台任务进入模块 Worker。嵌入的 MCP 页面在自己的 iframe 文档内初始化。

```text
ExtensionPocPage（当前会话）
├─ useChatSession → 历史加载、首条消息交接、队列、保存与释放
├─ useChatWorkbench → WorkbenchStore、消息入口、侧栏控制接口
│  └─ ResourceScheduler → 当前标签计算或消息预览 → 已注册的模块 Worker
└─ ResponsiveSidePanel → WorkbenchSplit
   ├─ 聊天区 → ChatRuntimeView、CommandComposer（含 ModelControls）
   └─ aside → Workbench（首次打开时挂载）
      ├─ 新标签页、标签栏、资源操作
      └─ 每个资源标签 → 独立错误边界 → 已注册的 View
```

- **打开。** 接入层把资源快照和消息出处保留在当前会话，以 `target` 调用 `store.open`。提供方解析身份和标题。需要后台任务时，工作台稍后把结果交给视图与动作的 `output`。异步函数本身仍在调用它的线程执行，避免在 `resolve`、`input`、React 渲染函数里处理大数据。
- **切换和释放。** 收起侧栏或切换标签会隐藏原视图，并通过 `active` 通知视图暂停需要前台运行的工作。关闭标签会取消该页任务、卸载视图。会话内仍可用已有快照重新打开。切换会话时通过 [useWorkbenchLifetime](src/features/workbench/useWorkbenchLifetime.ts) 释放整个实例。
- **回到聊天。** 视图只上报选择和关联目标。用户点击「加入输入框」时，接入层核对选区并调用输入框 API。组件间通过本地回调传递信息。MCP 看板使用受限 iframe 消息桥，普通网页没有这个桥。
- **故障范围。** 主线程上的同步长任务可能同时影响聊天输入和侧栏响应。错误边界处理渲染异常，不能打断死循环。iframe 的脚本和访问权限由沙箱限制，进程分配由浏览器决定，详见第 24.6 节。

#### 消息图表与专属布局

1. [MarkdownMessage](src/chat/demo/MarkdownMessage.tsx) 提供围栏和表格的渲染入口。[chartText](src/features/message-chart/chartText.ts)保存会话内的大图表片段，[chartMarkdown](src/features/message-chart/chartMarkdown.ts)折叠长围栏并还原块偏移。[消息卡](src/chat/demo/demoRenderer.tsx)使用当前分支、消息和展示文本，通过 `DemoChatExtensions.workbench` 请求打开。卡片不持有 WorkbenchStore、Runtime 或输入框实例。
2. [图表模块](src/features/message-chart/Chart.tsx)共用一份声明式数据。`ChartPreview` 在消息内展示小图，`ChartDetail` 在工作台内拥有标题、图形切换、图例、明细表及选区。组件只依赖数据与回调。新业务可另外注册整页布局，不必扩展通用工作台的条件分支。
3. 资源按当前实例内的分支、消息、块位置和种类分配 ID，数据变化时分配新版本。重开相同图表复用原标签。点选小图后再打开时通过 `at.point` 带入该位置。不同消息、A/B 分支、同一消息的不同图表各自独立。
4. 完整的图表围栏可以在后续文字仍在生成时打开。打开和重试只读已有结果。通过「在工作台阅读完整回复」可查看后来补齐的正文，点「返回」回到图表，点「定位原消息」回到对应分支。选择图表中的点或明细行不会改写草稿。点击「加入输入框」才插入标题、类别、数值和单位组成的文本。

**可直接试用的 Markdown**

在 `/extension-poc` 编辑一条已完成的助手回复，将以下内容保存到消息的本地展示副本。也可由后端在回复中输出相同格式。无需改变历史或 SSE 协议，前端不会要求模型默认生成此格式。

````markdown
```chart
{
  "title": "月度销售额",
  "type": "line",
  "unit": "万元",
  "labels": ["1月", "2月", "3月"],
  "series": [
    { "name": "线上", "data": [120, 170, 158] },
    { "name": "门店", "data": [75, 92, 130] }
  ]
}
```
````

[校验逻辑](src/features/message-chart/chartData.ts)支持折线 `line` 和柱状 `bar`，默认折线。独立的 `chart` 围栏最多 8,388,608 个 UTF-16 代码单元、10 万个类别和 6 个系列。每个系列须与类别数等长，只接受有限数值和指定字段。消息内只同步解析 8,192 个代码单元以内的输入，超过 120 行即转入后台。大段未闭合内容显示接收提示。小块格式错误时保留源码，大块无效、超限或计算失败时显示局部提示。拒绝任意 HTML、执行函数和图表库配置。

普通 Markdown 表格保留原表。2～120 行的完整数值表格可选择「在工作台绘图」，首列为类别，其余各列可使用千分位和同列一致的百分号。大数据请直接生成 `chart` 围栏。

#### 其他已接入资源

| 资源 | 接入和交互 |
| --- | --- |
| 会话回复 | 新标签页展示近期回复，搜索当前会话中已结束的助手回复。阅读页可以继续打开图表和网页。站外图片只显示替代文字 |
| 本地文件 | [本地阅读器](src/features/workbench/files.tsx)通过文件选择器读取 1 MB 以内的 Markdown、TXT、LOG、CSV 和 JSON，按纯文本显示。不上传、不执行、不根据路径遍历电脑 |
| 股票列表 | 输入框弹窗与工作台共用[股票选择器](src/features/stocks/index.tsx)。工作台按勾选顺序保存代码，确认后使用 `stocks/list` 批量插入。显示 `[平安银行....000001]`，发送 `[stock:000001]`。未提交的工作台选择不会混入消息 |
| MCP 看板 | [McpAppCard](src/chat/demo/extension-poc/McpAppCard.tsx) 在当前入口只为 `ui://analytics-dashboard/index.html` 提供侧栏看板。先校验工具结果中的经营数据。缺少必需字段时只在当前标签显示错误，空对象 `{}` 允许看板显示标注的示例。按需读取受信服务的 UI 资源并传入原工具结果，使用沙箱、CSP 和只读桥，不转发额外工具与资源请求。初始化超时或失败可单独重试。原订单选择器仍在消息中，其他 MCP 应用不会自动获得侧栏权限 |
| 其他工具 | 普通进度信息只进入运行日志。没有完整结果或对应视图时沿用原消息展示，不自行执行工具、打开侧栏或发送给模型 |

### 24.8 已验证范围和后续工作

| 范围 | 验证结果 |
| --- | --- |
| [独立工作台](test/features/workbench/Workbench.test.tsx)和[资源生命周期](test/features/workbench/WorkbenchStore.test.ts) | 无 Chat、BE 或模型时可挂载。覆盖按需打开、复用与新开、返回、拖动排序对应的状态、搜索取消、超时重试、注销、单页异常、只读文件、网址限制与沙箱 |
| [Skill 预览](test/features/ai-config/SkillLibrary.test.tsx)和[插件、MCP 联动](test/features/plugin-management/McpLibrary.test.tsx) | 验证读取中关闭、失败重试、跨版本切换、关联详情、返回插件、定位到目录和刷新删除。仅查看 MCP 不建立连接 |
| [调度器](test/features/workbench/ResourceScheduler.test.ts) | 验证标签优先、抢占后重算、隐藏和恢复、权限复查、队列上限、超时、重试、过期回包、注销与会话销毁 |
| [消息图表](test/features/message-chart/Chart.test.tsx)与[计算结果](test/features/message-chart/chartTask.test.ts) | 验证围栏位置、非法输入、10 万行极值和跨系列对齐、原始序号、缓冲区转移、缺失绘制能力以及未采样行的精确取值 |
| [流式接入](test/chat/demo/extensionPocRuntime.test.ts)与[轨迹](test/plugins/ag-ui-response-trace/backendEvents.test.ts) | 验证拆分的围栏、同名分支、断流、保存和历史恢复。轨迹逐帧追加且旧快照只读 |
| [聊天接入](test/chat/demo/ExtensionPocPage.test.tsx)和[输入框](test/features/plugin-command/CommandComposer.test.tsx) | 模拟 A/B 同名消息、晚到正文、来源定位、设置与会话切换、批量插入撤销、只读运行日志。看板快照不完整时不发起连接。模拟服务故障时聊天继续流式接收并保留草稿，工作台根异常后可单独恢复 |
| 浏览器 | 用模拟会话核对生产构建的宽屏并排、窄屏覆盖、图表切换与选点、股票引用、收起与再打开。通过模拟的 MCP 资源接口加载项目实际构建的经营看板，核对收入和订单汇总与消息传入的数据一致、重复打开复用同一 iframe、关闭后卸载、缺失字段时提示错误。未连接真实模型或 MCP 服务 |
| 离线演示 | `offline-demo` 通过宿主的 `registerWorkbench` 注册 Side chat。标签独占消息、草稿、队列和运行时，切换标签时保留，关闭标签或切换主会话时释放。定时任务由演示页管理，跨会话共享，刷新后重置。正式入口沿用原来的消息操作和资源列表 |
| 后续按需扩展 | 协作文档、真实终端、远程插件 SDK、进程级隔离、跨刷新恢复标签均未实现。未知网页与任意第三方脚本不得在 Chat 环境执行 |

### 24.9 资源执行环境与调度

**资源在注册时声明执行方式。** 工作台根据用户正在看的内容分配计算时间。聊天输入、消息流和命令发送继续走原有路径，无需等待工作台队列。接入其他业务只需添加它自己的提供方、视图和可选计算入口。

| `execution.mode` | 适用对象 | 分工 |
| --- | --- | --- |
| `native` 或省略 | 本地阅读器、股票列表、轻量交互 | 主线程渲染可信组件。大型同步计算仍会占用输入时间 |
| `worker` | 数据校验、筛选、采样、聚合 | Worker 返回数据，宿主渲染有限的行或图元。消息预览固定用此模式 |
| `worker-canvas` | 密集图表或需要离屏绘制的图层 | Worker 可计算并绘图，宿主保留坐标轴、键盘操作、选区和自定义页面布局。图表适配器处理绘制降级 |
| `sandbox` | 已批准的网页预览、MCP 经营看板 | 只接受 `registerSandboxView` 注册的容器。容器按第 24.6 节设置 iframe 权限。浏览器决定进程分配 |

#### 注册时怎么选

下面的例子在新的工作台实例上注册一种独立的趋势图。`lookup` 由业务方提供，只返回当前会话有权访问的原始 JSON 和已经生成的预览。`target` 只包含标识和定位参数。真实消息接入还处理了打开来源、已验证的小图和向草稿写入选区，见[会话适配器](src/chat/demo/extension-poc/workbench/chatWorkbench.tsx)。

```tsx
import { useMemo } from "react"
import { type WorkbenchStore, type WorkbenchTarget } from "./src/features/workbench"
import {
  ChartDetail, chartDetailTask, createChartWorker, readChartColumns, type ChartSample,
} from "./src/features/message-chart"

type Trend = { code: string; sample: ChartSample }

export function registerTrend(store: WorkbenchStore, lookup: (target: WorkbenchTarget) => Trend | undefined) {
  const offView = store.registerView("trend.detail", function TrendView({ target, output, selection, setSelection }) {
    const sample = lookup(target)?.sample
    const full = useMemo(() => readChartColumns(output, sample), [output, sample])
    if (!sample || !full) throw new Error("图表已不可用")
    return <ChartDetail chart={sample.chart} sample={sample} full={full}
      selected={selection ? Number(selection.ids[0]) : undefined}
      onSelect={i => setSelection(i === undefined ? null : { kind: "point", ids: [String(i)] })} />
  })
  const offProvider = store.registerProvider({
    type: "trend",
    views: ["trend.detail"],
    execution: {
      mode: "worker-canvas",
      createWorker: createChartWorker,
      input: target => chartDetailTask(lookup(target)!.code),
      timeoutMs: 10000,
    },
    canOpen: target => !!lookup(target),
    resolve: target => ({ title: lookup(target)!.sample.chart.title, view: "trend.detail" }),
  })
  return () => { offProvider(); offView() }
}
```

- `createWorker()` 每次创建新的受信模块 Worker。工厂由应用打包，参见[图表工厂](src/features/message-chart/index.ts)和 [Vite 的 Worker 入口规则](https://vite.dev/guide/features.html#web-workers)。外部资源不得提供脚本 URL 或可执行函数。
- `input(target)` 只提取可重放的轻量任务描述。返回 `undefined` 时跳过计算，适用于已有完整结果的小图。输入保留在宿主，支持抢占后重算。Worker 收到 `{ id, mode, input }`，返回 `{ id, ok: true, output }` 或 `{ id, ok: false, error }`。视图和动作共享当前标签的结果。宿主校验返回值后才使用。
- `preparePreview(type, input, signal)` 的输入由受信业务代码直接提供。它只请求预览，不创建标签，不能绕过业务鉴权去读取其他资源。消息适配器只传入当前已可见消息中的图表文本。

#### 哪个任务先执行

[调度器](src/features/workbench/ResourceScheduler.ts)按工作台实例管理一个计算槽位。这个限制只覆盖被它调度的 Worker，普通网页、模型请求和输入框均不排队。

1. **先显示标签。** `resolve` 解析标题、视图和可选的原生视图数据，超时 15 秒。需要后台任务时，标签保持加载中。活动标签在下一次定时任务执行。新预览延迟 32 毫秒，同级按入队顺序执行。队列最多 32 个未完成任务，其中预览最多 16 个，溢出显示可重试提示。
2. **优先响应用户。** 可见的活动标签优先于预览。切换或收起工作台时，未完成的原标签任务暂停排队。忙碌的 Worker 直接终止。重新激活会检查权限并以原输入从头计算，已完成标签保留结果和选区。只有可见区域附近的聊天图表才请求预览，离开时取消未完成的预览。
3. **计算有时限。** 默认累计运行 10 秒，提供方可指定正数且最多 30 秒。等待与隐藏期间不计时，抢占前已用的运行时间会扣除。失败或超时只影响本标签或预览。手动重试分配新任务，旧 Worker 的消息不可覆盖新结果。
4. **释放和恢复。** 关闭标签、注销提供方或切换会话会取消相关任务并清理监听与计时器。视图卸载释放图片 URL。注册表、会话临时文本和已完成标签结果均不跨会话共享。执行方式只由受信代码选择，Worker 负责计算隔离，iframe 负责限制页面权限。内存耗尽、浏览器进程退出和主线程死循环超出本机制的保证范围。

#### 大图表如何通过聊天链路

```text
A/B 流 → 分支内识别围栏 → 消息保留临时引用和普通正文
                         ├─ 临近可见的图表 → 排队采样 → 小型 SVG
                         ├─ 用户打开 → 优先计算 → 离屏图层 + 原始列 → 详情页
                         └─ 阅读、编辑、引用或保存 → 恢复原文
```

- [会话适配](src/chat/demo/extension-poc/workbench/chartTranscript.ts)只折叠助手字符串中的大型独立 `chart` 围栏。不同运行和消息分别处理，分片可以切在围栏中间。闭合后按块恢复并复用数据，后续正文无需反复解析整段 JSON。导航提示只显示短摘要。保存时仍按 Agent A 主历史还原原文。原始响应事件保留在[响应轨迹](src/features/ai-response-trace/responseTrace.ts)，逐帧追加，查看明细时再按快照展开。Chat Core、SSE 与后端消息格式保持不变。
- [图表任务](src/features/message-chart/chartTask.ts)按区间保留每个系列的高低点、首尾行和原始行号。所有系列共享同一组采样位置。消息预览最多 120 行，`at.point` 始终传原始行号。
- [详情任务](src/features/message-chart/chart.worker.ts)把数值列、标签字符和偏移表的 [ArrayBuffer 转移](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects)给宿主。支持离屏绘制时生成折线和柱状两张图层。折线保留区间高低点，柱状表示区间极值。缺少绘制能力时使用采样 SVG，仍能精确选取所有行。Worker 不可用时提示错误，避免把全量计算回退到主线程。
- [详情视图](src/features/message-chart/Chart.tsx)按需读取当前点和每页最多 40 行大图表明细。点击「加入输入框」只插入选中的原始标签、各系列原始数值和单位。打开、切图和翻页都不重新请求模型。

#### 性能验证口径

使用 Chrome 加载生产构建，以模拟 SSE 和工作区接口复现双路流式返回。每路 10 万行、两个系列，图表后各追加 100 段文字。输入期间打开工作台，检查两份预览、一份离屏图层、完整输入、末尾进度与长任务。输入延迟取浏览器 `input` 时间戳到下一次 `requestAnimationFrame` 回调的间隔。该指标用于本机回归对比，不能代替真实设备的端到端输入延迟或服务端吞吐量。

2026-12-13 本机生产构建最后一轮回归，时间取整到毫秒。

| 场景 | 输入次数 | 输入到下一帧回调 P95 | 最长间隔 | 操作窗口内主线程 ≥ 50 ms 的任务 |
| --- | ---: | ---: | ---: | ---: |
| 每路约 200 万字符，按 32,768 个字符分片，流式接收并打开详情 | 67 | 5 ms | 5 ms | 0 |
| 每路约 680 万字符，按 131,072 个字符分片，流式接收并打开详情 | 67 | 5 ms | 6 ms | 0 |
| 从历史打开同一张 10 万行图表三次，同时接收双路文字 | 27 | 5 ms | 9 ms | 0 |

三次均逐项核对两路的第 1～100 段正文和输入草稿。历史场景的操作窗口只统计三次打开期间，页面初次加载时另有 80 ms 和 65 ms 两个长任务。关闭 OffscreenCanvas 后仍可从第 2,161 页选取原始第 86,420 行。禁用 Worker 后只在预览处提示失败，恢复能力并重试可显示图表，草稿不变。测试未启动项目服务或请求真实模型。

#### 标签独立性、Worker 池与计算缓存

当前每个工作台最多运行一个 Worker 任务，每次创建新的 Worker，完成或取消后终止。**Worker 池**用于复用空闲的计算线程，适合大量短任务反复启动的场景。即使以后使用线程池，任务和结果也要按标签和加载代次隔离。

**跨标签计算缓存**适合两个独立视图读取同一权限范围、同一数据版本和相同参数的聚合结果。例如，同一份报表的折线图和柱状图都要先计算每日销售合计。筛选条件、版本或权限发生变化就不能复用。当前没有引入这两项机制。已完成标签保留自己的结果，两个标签各自维护选区、滚动位置和交互状态。

### 24.10 插件管理与聊天示例

#### 管理工作台

[插件管理](src/features/plugin-management/settings/PluginSettings.tsx)与当前聊天共用 `WorkbenchSplit` 和 `Workbench`，各自创建 `WorkbenchStore`。管理工作台只注册目录资源，聊天工作台只持有当前会话允许访问的内容。来回切换保留已打开的标签。窄屏和展开时暂停背景区域的交互，编辑弹窗挂在分栏之外。

| 操作 | 调用和关联 | 数据生命周期 |
| --- | --- | --- |
| 点击目录项 | [接入层](src/features/plugin-management/settings/ResourcePreview.tsx)用 `store.open(target, { source })` 打开。`target` 记录类型、资源 ID 和版本，`source` 记录目录分类与条目 ID | 目录点击相同版本复用标签。`mode: "new"` 可显式新开。`at` 是定位信息，不参与资源身份比较 |
| 查看 Skill | `native` 提供方在 `resolve(target, signal)` 读取指定版本。Markdown、包内文件、导出和试用在当前标签展示 | 读取结果随本次标签的 `output` 交给视图。关闭中止请求，重试使用新代次。历史版本可单独打开，允许以此版本编辑 |
| 从插件看资源 | 插件中的可解析 Skill、MCP 通过 `requestOpen(next)` 打开。工作台把当前插件作为来源，点「返回」回到原标签 | MCP 展示已发布服务和工具。点「测试连接」才发起发现请求。刷新目录会清理已删除或已失效的版本 |
| 回到调用方 | 从目录进入时「定位到目录」切换分类、清除搜索并聚焦条目。从图表进入时「定位原消息」按分支与消息 ID 定位 | `source` 是最近一次明确指定的来源，`sources` 记录去重后的来源。工作台内的返回路径另行记录。来源不能授予数据访问权限 |

#### 没有后端时如何体验

1. 打开 `/extension-poc`。会话列表返回空数据或请求失败时，左侧聊天历史为空，右侧显示可输入的「新对话」。刷新列表不会替换当前草稿。
2. 点击「图表示例」。[本地会话](src/chat/demo/extension-poc/chartExample.ts)包含一问一答，回复中的 `chart` 围栏经过与正式消息相同的渲染路径。示例独立于后端历史，不创建远程会话，不调用模型，不保存消息。
3. 在「月度渠道订单量」上点「在工作台打开」，选中 11 月后点击「加入输入框」。草稿出现 `月度渠道订单量 · 11月（线上 928单，门店 602单）`。点「定位原消息」回到原图。示例允许输入，发送按钮禁用。
4. 列表为空时自动出现的空白对话在首次发送时创建真实会话并读取历史。手动点「新建对话」会立即尝试创建。创建或读取失败时保留草稿，切换会话后丢弃迟到的发送请求。已有会话的历史读取失败时保留重试入口，在获得有效版本前不会用空数组覆盖服务端记录。
