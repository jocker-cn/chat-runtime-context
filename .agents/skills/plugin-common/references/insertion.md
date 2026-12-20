# 统一插入与光标跟随

从项目中核对 `ComposerApi.insert`、`PickerProps.insert`、`LivePickerProps.insert` 和 `defineFormat` 的导出。升级时整体同步 `plugin-command/` 核心，包含 `insertion/`。定制 CSS 按[宿主样式](composer.md#host-styles)保留在目录外。使用原有 React、Tiptap 和 Zod 依赖。

## 外观由宿主控制

在业务样式表中使用 `[data-command-format="inlineCode"]`、`[data-command-format="codeBlock"]` 或自定义格式 ID，输入框和消息共用这些标记。需要区分场景时，添加祖先选择器 `[data-command-surface="editor"]` 或 `[data-command-surface="message"]`。按宿主的设计规范设置外观，避免依赖构建生成的 CSS Modules 类名。`code`、`pre` 等原生元素仍会使用浏览器或项目全局样式。

## 如何选用

Picker 内的 `insert`、`insertText`、`confirm`、`syncChoices` 都返回 `boolean`。校验失败或旧弹窗回调返回 `false`，不关闭当前弹窗。实时模式提交完整选择时可用 `if (syncChoices(next)) { close(); }`，确认模式用 `confirm(result, { close: true })`。既有调用可忽略返回值。

宿主的 `insertReference` 和 `insertReferences` 分别返回 ID 和 ID 数组，编辑锁期间均拒绝写入并抛错。需要布尔反馈时使用 `ComposerApi.insert`。

| 场景 | 方法 | 省略位置时 |
| --- | --- | --- |
| 插件或宿主一次写入 | `insert({ format, value, at })` | 最新光标 |
| 勾选增删引用 | `syncChoices(next, { at, suffix })` | 首次在触发处，之后接在同组最后一项后 |
| 旧版 Picker 连续写入正文 | `insertText(text)` | 从原书签继续 |
| 确认预览并关闭 | `confirm({ kind: "text", text }, { close: true })` | 去掉首尾空白后追加到文末 |

`at` 支持 `"cursor"` 最新光标、`"trigger"` 原触发位置、`"start"` 文首、`"end"` 文末、`"selection"` 替换选区。宿主直接插入没有触发书签，`"trigger"` 使用当前光标。有选区时 `"cursor"` 取活动端并保留原文。`syncChoices` 只对新增项使用位置策略，保留旧项及其 ID，按稳定的 `key` 移除取消勾选的项。

## 在浮层里插入可编辑代码

命令使用 `select: "picker", submit: "text"`。模态对话框会阻止用户点击外面的编辑器。需要移动光标时，绑定使用下方的浮层配置。点击编辑区保留浮层，默认点击外部或按 Esc 关闭。需要指定按钮关闭时用[手动模式](composer.md#picker-dismissal)。插入后焦点留在浮层，关闭时回到编辑器。

```tsx
import type { CommandBinding, PickerProps } from "./features/plugin-command";

function SnippetPicker({ insert, cancel }: PickerProps) {
  return <div>
    <button type="button" onClick={() => insert({
      format: "codeBlock", at: "cursor",
      value: { language: "typescript", code: "const total = 0" },
    })}>Insert code</button>
    <button type="button" onClick={() => insert({
      format: "inlineCode", at: "selection", value: "total",
    })}>Replace selection</button>
    <button type="button" onClick={cancel}>Done</button>
  </div>;
}

export const snippets = {
  Picker: SnippetPicker,
  pickerPresentation: { mode: "popover", placement: "above", allowEditorInteraction: true },
} satisfies CommandBinding;
```

- Picker 用参数里的 `insert`，返回 `true` 表示已写入。关闭后调用旧回调、确认模式正在重选旧引用、输入法组合中或命令失效时返回 `false`。`submit: "prepare"` 的选择器要保留引用供发送前处理。
- Action 在 `run({ insert, signal })` 内调用，异步工作需在 `run` 返回前完成并响应取消。外部按钮用 `ref.current?.insert({ format: "text", value: "Hello " })`。有 Picker 打开时只使用本次 Picker 的回调。
- 整体标签使用 `insert({ format: "reference", value: { label: "A", value: "a" }, suffix: " " })`。Picker 自动关联当前命令，需提供 `validate`。宿主直接插入引用时额外传 `key: { pluginId, commandId, revision }`。只有 Picker 命令的 `editable: true` 会开启点击重选。
- 要在取消勾选时一起删除，用 `syncChoices(next, { at: "cursor", suffix: " " })`。传完整列表。普通文字和独立 `insert` 的结果不参与勾选同步。详见[实时选择器](composer.md)。
- 代码块内可以逐字修改，Enter 换行，`@` 和 `/` 不触发菜单。在代码块中仅插入普通文字，插入标签前移出代码块。用 `at: "end"` 可以在文末的代码块之后继续写正文。

## 自定义格式

```ts
import { defineFormat } from "./features/plugin-command";

export const formula = defineFormat<{ expression: string }>({
  id: "research.formula",
  version: 1,
  toContent: ({ expression }) => ({ type: "text", text: expression, marks: [{ type: "code" }] }),
  toText: ({ text }) => "[formula:" + text + "]",
});
```

- 本地注册使用 `new CommandCatalog({ internal: [{ manifest, bindings, formats: [formula] }] })`。动态注册使用 `catalog.register(manifest, bindings, [formula])`，保留返回的注销函数。格式 ID 在一个目录内唯一，不能覆盖内置格式。格式结构改变时增加 `version`。
- 调用 `insert({ format: "research.formula", value: { expression: "PE < 30" } })`。`toContent` 只在插入时构造内容，`toText` 从最新的 `content.text` 生成发送和复制文本。不要闭包捕获首次插入值。
- 自定义内容使用 `{ type: "text", text, marks? }` 或 `{ type: "codeBlock", text, language? }`。行内标记支持 `bold`、`italic`、`strike`、`underline`，`code` 单独使用。可用 `[data-command-format="research.formula"]` 定制外观。当前支持组合现有节点，不接受 HTML 和任意 Tiptap 节点。
- `onSend(submission, draft)` 用 `submission.text` 和原有 `parts` 发送，完整保留 `draft` 供恢复和 `CommandMessageContent` 回显。处理草稿的分支要区分 `text`、`ref`、`formatted`。格式未注册或版本不符时回退为可读文本。内置代码以 Markdown 发送，格式注册信息不会进入请求。
- 验证移动光标、取消勾选、关闭后迟到的回调、撤销、编辑代码后恢复并发送。对比 `getDraft()`、消息回显和 `submission.text`。
