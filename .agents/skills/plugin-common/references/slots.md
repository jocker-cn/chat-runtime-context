# 插槽与插件状态栏

## 按需复制

从 `plugin-command` 的公开入口导入下例使用的组件和类型。若目录已改名，调整导入路径。升级已有输入框时同步 `contract.ts`、`catalog.ts` 和 `composer/` 下的 `index.ts`、`ComposerSession.ts`、`CommandComposer.tsx`、`PluginStatusBar.tsx`、`ComposerSlots.module.css`。保留现有 `Composer.module.css` 和主题。布局和默认标签样式集中在新增的 `ComposerSlots.module.css`。自定义组件的颜色、图片、交互和滚动条由接入方控制。

## 组合插槽

没有传 `slots` 时，状态栏默认在编辑区上方。传入自定义 `slots` 时，在需要显示状态的位置放一个 `<PluginStatusBar/>`。没有激活状态时它不占空间。插槽均接受 `ReactNode`，可用 Fragment 放多个组件。

| 插槽 | 顺序与用途 |
| --- | --- |
| `editorTop` | 位于原有 `children` 和编辑器之前。把预览放在状态栏前即可让图片位于状态上方 |
| `editorBottom` | 位于正文和工具栏之间。也可把状态栏移到此处 |
| `toolbarStart` | 紧挨 `+` 右侧。可放一个能收缩的横向滚动容器 |
| `toolbarEnd` | 位于原有 `toolbarExtra` 之后、发送按钮之前。可并排放模型和语音按钮 |

## 可独立运行的示例

在 `src/StatusComposer.tsx` 放置以下示例。两个命令仅演示界面状态。已有输入框时复用原来的目录和 `onSend`，把命令加入相应的注册流程。

```tsx
import { useMemo, type ReactNode } from "react";
import {
  CommandCatalog, CommandComposer, PluginStatusBar,
  type PluginBindings, type PluginManifest, type StatusContentProps,
} from "./features/plugin-command";

function DetailStatus({ label, value, dismiss }: StatusContentProps) {
  return <button type="button" onClick={dismiss}>{label} · {String(value)} ×</button>;
}

const plugin = {
  manifest: {
    id: "display", name: "Display", revision: 1, resources: {},
    commands: [
      { id: "focus", name: "Focus", select: "action" },
      { id: "details", name: "Details", select: "action" },
    ],
  },
  bindings: {
    focus: {
      status: { layout: "inline", width: 140 },
      run: ({ status }) => status ? null : "Focus on",
    },
    details: {
      status: { layout: "row", Content: DetailStatus },
      run: () => ({ label: "Selected", value: 3 }),
    },
  },
} satisfies { manifest: PluginManifest; bindings: PluginBindings };

export function StatusComposer({ preview, model, voice }: {
  preview?: ReactNode; model?: ReactNode; voice?: ReactNode;
}) {
  const catalog = useMemo(() => new CommandCatalog({ internal: [plugin] }), []);
  return <CommandComposer catalog={catalog} slots={{
    editorTop: <PluginStatusBar/>,
    toolbarStart: preview,
    toolbarEnd: <>{model}{voice}</>,
  }}/>;
}
```

从 `+` 分别选择 Focus 和 Details。前者使用默认标签，重复执行可切换，后者使用自定义整行组件。若要让预览显示在状态上方，将 `editorTop` 改成 `<>{preview}<PluginStatusBar/></>` 并移除 `toolbarStart: preview`。若要让预览留在 `+` 右侧，宿主可给预览容器应用以下样式。

```css
.preview { display: flex; gap: 6px; width: 240px; max-width: 100%; min-width: 0; overflow-x: auto; }
.preview > * { flex: none; }
```

## 选择状态的来源

- `status` 写在可信的命令绑定上。默认 `inline` 可以并排和换行，`width` 接受正数像素或 CSS 宽度。`row` 独占一行。自定义 `Content` 完全控制内部样式和关闭入口，可调用 `dismiss()`。未配置 `Content` 时显示标签和关闭按钮。
- 配置了 `status` 的 `action` 从 `run({ signal, status })` 读取上次状态。返回字符串显示标签，返回 `{ label, value }` 可携带 JSON 数据，无返回值时显示命令名称，返回 `null` 移除。没有配置 `status` 的动作保持原有临时提示。
- 其他命令或宿主也可通过 `ComposerApi` 显式控制状态。先在绑定上声明 `status: {}`，用 `const key = { pluginId: "display", revision: 1, commandId: "focus" }` 指定命令。`ref.current?.setStatus(key, { label: "Focus on" })` 激活或更新，`ref.current?.setStatus(key, null)` 清理。`picker` 和 `reference` 的选中行为不会自动产生状态。
- 需要联动业务开关时，在 `status.onDismiss(data)` 中处理用户关闭。换版本、注销、手动清理和会话卸载不会调用这个回调。关闭自定义组件时只调用 `dismiss()`，避免重复通知。
- 状态按输入框实例及命令区分。更新原位替换，输入和发送不会清空。切换会话时用 `key={sessionId}` 隔离。状态和插槽均不修改 `getDraft()`、发送条件或 `onSend`。文件选择、预览和上传协议由宿主实现。

## Picker 只更新状态栏

用普通 `picker` 绑定，声明 `status: {}`，并让选择组件通过闭包访问本输入框的 `composerRef`。下面的 `key` 与已注册的插件、版本、命令一致。`cancel()` 只关闭弹窗，`confirm()` 会在正文中插入文本或引用。仅展示时无需调用 `confirm()`。

```tsx
const key = { pluginId: "filters", revision: 1, commandId: "region" };
const bindings: PluginBindings = {
  region: {
    status: {},
    Picker: ({ cancel }) => (
      <button type="button" onClick={() => {
        const selected = { label: "Europe", value: "eu" };
        if (composerRef.current?.setStatus(key, selected)) { cancel(); }
      }}>Europe</button>
    ),
  },
};
```

同一命令再次选择会替换原状态。多选时把结果放在一个 JSON 数组中作为 `value`，可用 `status.Content` 自定义展示。关闭状态需要同步清空业务选择时使用 `status.onDismiss`。状态不会自动进入发送参数，也不会在重新打开时传入 `Picker.initial`，需要回显时由接入方保留选择。
