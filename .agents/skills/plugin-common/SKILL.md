---
name: plugin-common
description: 给 React 项目接入 plugin-common 或 plugin-command 核心输入框时使用。涵盖 CommandComposer、CommandCatalog、插件注册、@ 和 / 搜索、Picker 弹窗、行内引用、slots 布局、PluginStatusBar 插件状态、发送前处理与 ComposerApi。
---

# 接入 Plugin Common 核心输入框

先在目标项目搜索 `CommandComposer` 和 `CommandCatalog` 的公开导出及现有调用点。组件目录可能叫 `plugin-common` 或 `plugin-command`，导入路径和支持的属性以当地代码为准。不要根据 Skill 名安装同名包。

用户只问用法时，给出适合现有页面的最小接法。要求实现时，复用现有输入区布局、发送回调和会话标识。已有输入框只需新增插件时，优先向现有目录注册，避免重复挂载或在核心中写业务分支。

## 接入步骤

1. 从组件入口导入 `CommandComposer` 和 `CommandCatalog`。保持目录实例稳定，传入 `<CommandComposer catalog={catalog} onSend={onSend}/>`。省略 `onSend` 只能编辑和选择，不能发送。切换会话需要隔离草稿时用 `key={sessionId}`。
2. 定义 `PluginManifest`。`resources` 的键由 `commands[].resource` 引用，`bindings` 按 **命令 ID** 索引。清单只存数据，组件和函数放在 `CommandBinding` 中。注册版本 `revision` 用正整数。
3. 选择一种注册方式。`new CommandCatalog({ internal: [plugin] })` 注册内置命令，可由 `/`、`@` 和 `+` 找到。`catalog.register(manifest, bindings)` 注册外部命令，仅在 `@` 和 `+` 下可见。动态注册要保留返回的注销函数，避免重复注册同一 ID。
4. 分开决定选中行为 `select` 和发送行为 `submit`。需要完整代码时读[最小可运行示例](references/composer.md)，只取本次任务相关的部分。

| 需求 | 命令配置 | 绑定或返回值 |
| --- | --- | --- |
| 立即执行并临时提示 | `select: "action"`，省略 `submit` | `run({ signal })` 可返回提示文本。关闭提示不撤销动作 |
| 展示多个持续状态 | 在本地绑定上配置 `status` | `run({ status })` 返回文本或 `{ label, value }`，返回 `null` 清除。布局、示例和手动更新见[插槽与状态栏](references/slots.md) |
| 直接插入固定引用 | `select: "reference"` | `submit: "reference"` 保留命令身份，`"text"` 只发名称。固定引用没有重选弹窗 |
| 弹窗生成可逐字编辑的文字 | `picker + text` | `Picker` 调用 `confirm({ kind: "text", text })`，追加在文末 |
| 弹窗插入整体引用，发送纯文本 | `picker + text` | `confirm({ label, value })` 在触发位置插入，`validate` 校验，`formatText` 控制复制和发送 |
| 勾选立即插入、取消勾选立即删除 | `picker + text` 或 `picker + prepare` | 绑定设置 `pickerInteraction: "live"`，用 `LivePickerProps.choices` 回显，`syncChoices` 同步，`close()` 收起 |
| 发送时再生成参数 | `picker + prepare` | 提供 `Picker`、`validate`、`prepareSubmit`。返回 `intent`、`text` 或 `error` |

## 调整布局或接入插件状态

- 先读[插槽与状态栏](references/slots.md)。用 `slots.editorTop`、`editorBottom`、`toolbarStart`、`toolbarEnd` 组合 React 组件。自定义 `slots` 时在目标位置显式放一个 `<PluginStatusBar/>`。宿主提供文件预览等组件。
- `binding.status` 配置 `layout: "inline" | "row"`、可选的 `width` 和 `Content`。外部使用 `ref.current?.setStatus(key, data)` 更新，传 `null` 移除。状态不进入草稿和发送参数。
- 复制增量样式只需 `composer/ComposerSlots.module.css`。保留目标项目已定制的 `Composer.module.css` 和主题变量。

## 容易接错的地方

- `menuPlacement` 控制命令菜单。`binding.pickerPresentation` 设置选中后的弹窗模式、宽度和选边策略。`showToolSearch` 只影响 `+` 打开的独立搜索框。
- 点击引用重选用 `select: "picker"` 和 `editable: true`。默认确认模式从 `initial` 读取旧值，多选传 `Choice[]`。实时模式从 `choices` 读取同组选择，保存按钮只调用 `close()`。`ReferenceContent` 只负责行内展示。
- `onSend(submission, draft)` 收到已准备的内容。不要再次执行 `prepareSubmission`。正文取 `submission.text`，通过 `toCommandRequest(catalog, submission)` 保留必要的结构化参数。`draft` 是可恢复的编辑快照，单独传递。返回真实交接 Promise，失败时拒绝以保留草稿。
- 外部按钮通过 `ref` 获取 `ComposerApi`。新触发命令用 `invokeCommand(key)`，重开当前草稿里的可编辑引用用 `editReference(refId)`。已有选项时可用 `insertReferences`。只传所需的回调，避免模拟键入 `@` 或直接操作 Tiptap DOM。

## 验证

按改动验证注册范围、确认模式取消不写入、实时模式关闭后回显、重选原位替换、复制与发送格式、提交失败保留草稿。至少对比一次界面标签、`getDraft()` 和 `onSend` 的实际结果。涉及布局时验证窄屏换行、多个状态独立关闭和切换会话隔离。使用目标项目已有的类型检查和测试，说明哪些行为已实测。
