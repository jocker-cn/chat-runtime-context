---
name: plugin-common
description: 给 React 项目接入 plugin-common 或 plugin-command 核心输入框时使用。涵盖 CommandComposer、宿主样式隔离、CommandCatalog、插件注册、@ 和 / 搜索、MenuIcon 菜单图标、instanceMode 单实例引用与多实例、Picker 弹窗与 dismissMode 关闭策略、insert 统一插入、光标跟随、可编辑代码、defineFormat 自定义格式、行内引用、slots 布局、PluginStatusBar 插件状态、发送前处理与 ComposerApi。
---

# 接入 Plugin Common 核心输入框

先在目标项目搜索 `CommandComposer` 和 `CommandCatalog` 的公开导出及现有调用点。组件目录可能叫 `plugin-common` 或 `plugin-command`，导入路径和支持的属性以当地代码为准。不要根据 Skill 名安装同名包。

用户只问用法时，给出适合现有页面的最小接法。要求实现时，复用现有输入区布局、发送回调和会话标识。已有输入框只需新增插件时，优先向现有目录注册，避免重复挂载或在核心中写业务分支。

## 接入步骤

已有公司样式时，先读[整目录升级](references/composer.md#host-styles)，保留已定制文件后再覆盖核心。

1. 从组件入口导入 `CommandComposer` 和 `CommandCatalog`。保持目录实例稳定，传入 `<CommandComposer catalog={catalog} onSend={onSend}/>`。省略 `onSend` 只能编辑和选择，不能发送。切换会话需要隔离草稿时用 `key={sessionId}`。
2. 定义 `PluginManifest`。`resources` 的键由 `commands[].resource` 引用，`bindings` 按 **命令 ID** 索引。清单只存数据，组件和函数放在 `CommandBinding` 中。注册版本 `revision` 用正整数。
3. 选择一种注册方式。`new CommandCatalog({ internal: [plugin] })` 注册内置命令，可由 `/`、`@` 和 `+` 找到。`catalog.register(manifest, bindings)` 注册外部命令，仅在 `@` 和 `+` 下可见。动态注册要保留返回的注销函数，避免重复注册同一 ID。
4. 分开决定选中行为 `select` 和发送行为 `submit`。需要完整代码时读[最小可运行示例](references/composer.md)，只取本次任务相关的部分。

| 需求 | 命令配置 | 绑定或返回值 |
| --- | --- | --- |
| 自定义候选项左侧图标 | 适用于所有 `select` 类型 | 在对应的 `bindings[commandId]` 上提供 `MenuIcon: MyIcon`。见[菜单图标](references/composer.md#menu-icon) |
| 立即执行并临时提示 | `select: "action"`，省略 `submit` | `run({ signal })` 可返回提示文本。关闭提示不撤销动作 |
| 展示多个持续状态 | 在本地绑定上配置 `status` | `run({ status })` 返回文本或 `{ label, value }`，返回 `null` 清除。布局、示例和手动更新见[插槽与状态栏](references/slots.md) |
| 重复选择时复用同一标签或 Live 组 | `commands[].instanceMode: "single"`，省略为 `"multiple"` | `@`、`/`、`+` 和 `invokeCommand` 共用当前草稿中的实例。见[单实例选择](references/composer.md#instance-mode) |
| 直接插入固定引用 | `select: "reference"` | `submit: "reference"` 保留命令身份，`"text"` 只发名称。固定引用没有重选弹窗 |
| 按光标、选区或指定位置插入 | `picker + text`、Action 或宿主 | 用 `insert({ format, value, at })`，支持代码、引用、自定义格式。先读[统一插入](references/insertion.md) |
| 逐次插入普通文字并保持弹窗打开 | `picker + text` | 调用 Picker 参数里的 `insertText(text)`，从触发位置连续写入，可逐字编辑。见[插入方式](references/composer.md#picker-text) |
| 只允许插件按钮关闭主弹窗 | `pickerPresentation.dismissMode: "manual"` | 确认和实时模式都可调用 `close()`，见[关闭策略](references/composer.md#picker-dismissal) |
| 生成文字后关闭弹窗 | `picker + text` | `confirm({ kind: "text", text }, { close: true })` 写入成功才关闭 |
| 弹窗插入整体引用，发送纯文本 | `picker + text` | `confirm({ label, value })` 在触发位置插入，`validate` 校验，`formatText` 控制复制和发送 |
| 勾选立即插入、取消勾选立即删除 | `picker + text` 或 `picker + prepare` | 绑定设置 `pickerInteraction: "live"`，用 `LivePickerProps.choices` 回显，`syncChoices` 默认接在同组末尾，`{ at: "cursor" }` 跟随光标，`close()` 收起 |
| 发送时再生成参数 | `picker + prepare` | 提供 `Picker`、`validate`、`prepareSubmit`。返回 `intent`、`text` 或 `error` |

Picker 内 `insert`、`insertText`、`confirm`、`syncChoices` 均返回 `boolean`。失败时保留用户选择，避免无条件关闭。需要弹窗打开时移动光标，选择 `mode: "popover"` 并启用 `allowEditorInteraction: true`。新 `insert` 默认跟随光标。旧 `insertText`、`confirm`、`syncChoices` 保持各自的默认位置。自定义格式的草稿保存 `kind: "formatted"`，发送和复制使用当前编辑内容。

## 调整布局或接入插件状态

- 先读[插槽与状态栏](references/slots.md)。仅配置 `toolbarStart` 或 `toolbarEnd` 时保留默认状态栏。自定义 `editorTop` 或 `editorBottom` 时把 `<PluginStatusBar/>` 放在需要的位置。文件预览由宿主实现。
- 绑定声明 `status: {}` 后，两种 Picker 均可读取 `status`，调用 `setStatus(data)`、`clearStatus()`。宿主原有 `ref.current?.setStatus(key, data)` 继续有效。状态不进入草稿或发送参数。
- 视觉样式由接入方按自己的设计规范提供。优先在宿主样式表使用 `data-command-surface` 和 `data-command-format`，不要在通用插入逻辑中添加主题或额外样式依赖。
- 已有定制项目按[迁移清单](references/v1-migration.md)仅移植逻辑，保留宿主的 CSS、Provider、弹窗组件和 DOM。

## 容易接错的地方

- `menuPlacement` 控制命令菜单。`binding.pickerPresentation` 设置选中后的弹窗模式、宽度和选边策略。`showToolSearch` 只影响 `+` 打开的独立搜索框。
- 控制主弹窗只需 `pickerPresentation.dismissMode`，省略时沿用自动关闭。手动模式必须提供可操作的关闭入口。点击标题和空白处由核心处理，无需插件监听失焦或全局点击。
- 要定制外框，给 `pickerPresentation` 配置 `className`、`style` 或 `unstyled`。下拉选项超出滚动区时优先用 Picker 的 `getPopupContainer`，见[弹窗外观与下拉](references/composer.md#picker-surface)。
- 点击重开由核心根据 `manifest.commands[].editable` 绑定。`select: "picker"` 且 `editable: true` 才能重选引用。省略或设为 `false` 保留整体标签并关闭点击重选。`submit: "text"` 只决定发送格式。默认确认模式从 `initial` 读取旧值。多实例可返回 `Choice[]`，单实例把多个条件放进一个 `Choice.value`。实时模式从 `choices` 读取同组选择，保存按钮只调用 `close()`。`ReferenceContent` 只负责行内展示。
- `onSend(submission, draft)` 收到已准备的内容。不要再次执行 `prepareSubmission`。正文取 `submission.text`，通过 `toCommandRequest(catalog, submission)` 保留必要的结构化参数。`draft` 是可恢复的编辑快照，单独传递。返回真实交接 Promise，失败时拒绝以保留草稿。
- 外部按钮通过 `ref` 获取 `ComposerApi`。新触发命令用 `invokeCommand(key)`，重开当前草稿里的可编辑引用用 `editReference(refId)`。已有选项时可用 `insertReferences`。只传所需的回调，避免模拟键入 `@` 或直接操作 Tiptap DOM。

## 验证

按改动验证注册范围、单实例重复激活及删除重建、取消未确认选择、已插入文字保留且点击不重开、实时模式关闭后回显、重选原位替换、复制与发送格式、提交失败保留草稿。至少对比一次界面标签、`getDraft()` 和 `onSend` 的实际结果。涉及布局时验证窄屏换行、多个状态独立关闭和切换会话隔离。使用目标项目已有的类型检查和测试，说明哪些行为已实测。
