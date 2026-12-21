# plugin-command V1 增量迁移任务

请直接在目标项目完成下列迁移。本文自包含，不需要访问源仓库。目标目录可能叫 `plugin-common` 或 `plugin-command`。先按方法名查找现有实现，已具备的能力跳过。以下是相对已有手动关闭版的逻辑增量，文件名仅供定位。

## 先保护现有 UI

- 不覆盖目录。不要替换或合并 `Composer.module.css`、`ComposerSlots.module.css`、`Picker.module.css`。保留公司已有 Provider、主题、JSX、Portal、图标、工具栏、弹窗结构和选择器样式。不要新增 `CommandStyleProvider`、`styles` 参数或外部主题依赖。
- 插件自己渲染内容。保留现有弹窗定位、`getPopupContainer()`、手动关闭和外部点击判断，不给按钮、标题或内容添加强制样式、关闭按钮或全局焦点监听。
- 不改发送协议、文本替换、引用序列化、选择器默认插入位置、业务插件和 Workbench。不要对项目做全量格式化。

## 1. 给两种 Picker 补齐状态接口

定位 `contract.ts` 的公共控件类型。保留旧字段，合入下列签名，复用本地类型。

```ts
// PickerControls，两种 Picker 共用
readonly status?: Readonly<PluginStatus>
setStatus(status: PluginStatus | null): boolean
clearStatus(): boolean

// PickerProps
confirm(result: PickerResult<T>, options?: { close?: boolean }): boolean

// LivePickerProps
syncChoices(choices: readonly LiveChoice<T>[], options?: LiveSyncOptions): boolean
```

- `ComposerSession.startPicker` 为本次打开创建稳定的两个状态回调，绑定当前条目和会话。每次写之前检查当前实例相同、signal 未取消、目录仍指向同一条目且声明了 `binding.status`。任何条件不满足都返回 `false`。卸载时先清空 activePicker 再 abort，避免取消监听写回旧状态。
- 复用现有 `setStatus(entry, data)` 和状态栏。状态按输入框实例及命令隔离，同命令原位更新。校验非空 label、JSON 数据，安全复制，无法复制时返回 false 并保留旧值。`clearStatus()` 等于 `setStatus(null)`，无状态时返回 false。只有用户点击状态栏移除时触发 onDismiss。
- `CommandComposer` 从当前 statuses 找到 `item.entry === picker.entry` 的 data。`PickerDialog` 仅在原有控件参数中增加状态副本和两个回调，确认与实时模式共用。不要改弹窗 JSX 结构。每次重开可读到上次状态，`initial` 仍只表示重选引用的旧值。
- 状态不写入正文、草稿或发送参数。保留宿主 `ComposerApi.setStatus(key, data)`。只展示选择时可以直接使用下面的按钮逻辑。

```tsx
if (setStatus({ label: "Europe", value: "eu" })) { close() }
```

## 2. 插入成功才关闭

- Picker 对外的 `insert`、`insertText`、`confirm`、`syncChoices` 均返回布尔值，所有中间转发函数都要 return。保留宿主旧 API 的返回类型。失效、禁用、输入法组词、校验失败均拒绝写入。失败时保留原稿和弹窗，错误仍显示在原位置。完整选择先校验再一次性写入。
- `dismissMode` 默认 auto，普通确认成功关闭。manual 成功后保持打开。`confirm(result, { close: true })` 只在成功后关闭，`close: false` 单次保持打开。实时模式 `syncChoices(next)` 自身不关闭，已同步后完成按钮只调用 `close()`。保留 `cancel()` 及旧调用。
- 宿主 `insertReference` 和 `insertReferences` 共用 `insertionPoint()` 的编辑锁，弹窗打开、禁用、组词或发送锁定时拒绝外部插入。仍分别返回 ID 和 ID 数组，保留原本的选区规则。Picker 内部写入走当前会话校验，避免被外部编辑锁拦截。
- 保持 `insert` 默认最新光标，`insertText` 沿用书签，`syncChoices` 未指定位置时跟随原组，`at: "cursor"` 仅影响新增项。不要把所有调用统一成文末追加。

### 保持浮层打开时发送

- `CommandComposer.tsx` 的 `sendDisabled` 移除 `|| !!picker`。
- `ComposerSession.ts` 的 `send()` 从解构与提前返回条件中移除 `activePicker`。保留其他编辑锁和关闭策略。复用 `submit()` 成功后的 `clearContent()`，不再单独清理或关闭 Picker。

## 3. 焦点与状态栏

- `runAction` 的中途插入不要立即 focus。异步动作结束、弹窗关闭和发送成功时，仅在编辑器仍为当前实例、可用、且 ownerDocument.activeElement 为空或 body 时恢复焦点。其他控件已有焦点就保留。显式 `api.focus()` 不变。替换草稿时取消旧 Action。
- `CommandComposer` 和 `PluginStatusBar` 保持现有插槽。只加 toolbarStart 或 toolbarEnd 时，默认状态栏仍位于正文上方。宿主已经显式放置状态栏时只展示一次，可以利用原有状态上下文注册挂载和清理。自定义 editorTop 或 editorBottom 时沿用宿主布局，editorTop 为 null 时不显示默认栏。

## 4. CSS 差异只作参考

功能迁移需要新增的 CSS 为 **0 行**。当前已有定位正常可跳过本节。不要只复制新版 `pickerPosition.ts` 或新版外框类名，否则可能丢失原有定位或高度约束。

源项目的可选变化是把 JS 强加的 maxWidth、maxHeight 改成提供 `--picker-available-width`、`--picker-available-height`，保留 `--picker-anchor-width`。如目标项目确有尺寸冲突，只把测量结果作为变量提供给原弹窗，是否使用由公司样式决定。保留原来的 top、left、定位方向、滚动和视口监听。其他 CSS 变化是默认主题回退值和选择器权重，均无需迁移。

## 5. 验收后停止

1. 确认与实时 Picker 都能只更新状态、关闭重开、清空，正文和请求保持不变。关闭、卸载和换会话后旧回调返回 false。
2. 重复 key 或非法数据不改变原稿。失败保持打开，成功才按策略关闭。单条和批量引用均遵守编辑锁。
3. 点标题和空白不误关。在另一个输入框打字期间让旧弹窗完成、Action 返回、发送结束，焦点不跳回。
4. 只加语音按钮仍有状态栏，手动挪动后无重复。验证输入框和弹窗视觉无变化。
5. 运行目标项目的类型检查和相关测试。汇报修改文件、跳过项及验证结果，确认 CSS 和现有 Provider 没有改动。V1 到此冻结。

## 附录 · 核心逻辑变更原文

以下是相对 `35e8624` 的五个源文件的逻辑片段，已排除主题导入和外框类名变更。按方法定位，结合目标项目差异手动合入。请勿直接应用补丁或替换文件。

### src/features/plugin-command/composer/CommandComposer.tsx

```diff
@@ -29,4 +28,2 @@ export interface ComposerSlots {
 
-const defaultSlots: ComposerSlots = { editorTop: <PluginStatusBar/> };
-
 export interface CommandComposerProps {
@@ -39,3 +36,3 @@ export interface CommandComposerProps {
   showToolSearch?: boolean;
-  /** Defaults to a status bar above the editor. In custom layouts, place <PluginStatusBar/> explicitly. */
+  /** Toolbar-only slots retain the status bar. Custom editor slots own its placement. */
   slots?: ComposerSlots;
@@ -50,3 +47,3 @@ export interface CommandComposerProps {
 export function CommandComposer({
-  catalog, disabled = false, menuPlacement = "above", showToolSearch = false, onSend, slots = defaultSlots,
+  catalog, disabled = false, menuPlacement = "above", showToolSearch = false, onSend, slots = {},
   children, toolbarExtra, ref,
@@ -58,3 +55,4 @@ export function CommandComposer({
   const { query, picker, pickerError, notice, error, busy, empty, statuses } = useSyncExternalStore(session.subscribe, session.getSnapshot);
-  const statusContext = useMemo(() => ({ items: statuses, dismiss: session.dismissStatus }), [session, statuses]);
+  const { context: statusContext, fallback } = usePluginStatuses(statuses, session.dismissStatus);
+  const editorTop = slots.editorTop === undefined && slots.editorBottom === undefined ? fallback : slots.editorTop;
   const revision = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot, catalog.getSnapshot);
@@ -158,2 +156,3 @@ export function CommandComposer({
         <PickerDialog anchor={root.current} session={picker} error={pickerError}
+          status={statuses.find(item => item.entry === picker.entry)?.data}
           insert={request => session.insertContent(request, picker)}
@@ -164,4 +163,4 @@ export function CommandComposer({
       )}
-      {slots.editorTop != null && (
-        <div data-composer-slot="editorTop" className={layout.editorSlot} {...slotEvents}>{slots.editorTop}</div>
+      {editorTop != null && (
+        <div data-composer-slot="editorTop" className={layout.editorSlot} {...slotEvents}>{editorTop}</div>
       )}
@@ -194,3 +193,3 @@ export function CommandComposer({
           aria-haspopup="listbox" aria-expanded={menuOpen && query?.trigger === "@"} aria-controls={listId}
-          disabled={!editor || disabled} onMouseDown={(event) => event.preventDefault()}
+          disabled={!editor || disabled || picker?.manualDismiss} onMouseDown={(event) => event.preventDefault()}
           onClick={() => session.toggle("@")}>
```

### src/features/plugin-command/composer/ComposerSession.ts

```diff
@@ -49,2 +49,12 @@ function message(reason: unknown) {
 
+function copyStatus(data: PluginStatus) {
+  try {
+    if (typeof data?.label !== "string" || !data.label.trim() || !isJson(data)) { return; }
+    return structuredClone(data);
+  } catch {
+    // Some reactive proxies look like plain JSON but cannot be cloned.
+    return undefined;
+  }
+}
+
 function cursor(editor: Editor): CommandRange {
@@ -121,4 +131,5 @@ export class ComposerSession {
     this.abortAction();
-    this.activePicker?.controller.abort();
+    const picker = this.activePicker;
     this.activePicker = undefined;
+    picker?.controller.abort();
     this.state = { ...this.state, statuses: [] };
@@ -249,3 +260,3 @@ export class ComposerSession {
     const locked = busy && (!editText || !!this.retry);
-    if (!editor || disabled || editor.isDestroyed || locked || activePicker || editor.view.composing) {
+    if (!editor || disabled || editor.isDestroyed || locked || activePicker || this.composing || this.writing || editor.view.composing) {
       throw new Error("Finish the current edit and try again.");
@@ -261,3 +272,3 @@ export class ComposerSession {
     const content = documentBlocks(draftContent(draft, false, this.catalog.formats));
-    if (this.action) { this.action.trigger = undefined; }
+    this.abortAction();
     this.change(() => editor.commands.setContent({ type: "doc", content }));
@@ -294,3 +305,3 @@ export class ComposerSession {
     if (this.state.pickerError) { this.set({ pickerError: "" }); }
-    if (!this.activePicker) { editor.view.focus(); }
+    if (!this.activePicker && entry?.command.select !== "action") { editor.view.focus(); }
     return true;
@@ -311,4 +322,4 @@ export class ComposerSession {
     insertReference: (key, choice) => {
-      if (!this.editor) { throw new Error("The composer is not ready."); }
-      return this.insert(this.catalog.require(key), cursor(this.editor), choice)[0] ?? "";
+      const { editor } = this.insertionPoint();
+      return this.insert(this.catalog.require(key), cursor(editor), choice)[0] ?? "";
     },
@@ -370,4 +381,5 @@ export class ComposerSession {
     const index = statuses.findIndex((item) => item.entry === entry);
-    if (data === null) {
-      if (index < 0) { return false; }
+    const snapshot = data === null ? null : copyStatus(data);
+    if (snapshot === undefined || (snapshot === null && index < 0)) { return false; }
+    if (snapshot === null) {
       if (this.action?.entry === entry) { this.abortAction(); }
@@ -375,4 +387,3 @@ export class ComposerSession {
     } else {
-      if (typeof data?.label !== "string" || !data.label.trim() || !isJson(data)) { return false; }
-      statuses[index < 0 ? statuses.length : index] = { entry, data: structuredClone(data) };
+      statuses[index < 0 ? statuses.length : index] = { entry, data: snapshot };
     }
@@ -426,3 +437,3 @@ export class ComposerSession {
       if (this.action?.controller === controller) { this.action = undefined; }
-      if (!controller.signal.aborted && !editor.isDestroyed) { editor.view.focus(); }
+      if (!controller.signal.aborted && action.trigger !== undefined) { this.focusIfIdle(editor); }
     }
@@ -430,5 +441,15 @@ export class ComposerSession {
 
+  private focusIfIdle(editor: Editor) {
+    if (this.disabled || editor.isDestroyed || editor !== this.editor) { return; }
+    const { activeElement, body } = editor.view.dom.ownerDocument;
+    if (!activeElement || activeElement === body) { editor.view.focus(); }
+  }
+
   private startPicker(editor: Editor, entry: RegisteredCommand, anchor: number, previous?: CommandReference) {
     const manualDismiss = entry.binding.pickerPresentation?.dismissMode === "manual";
-    const picker: PickerSession = { entry, controller: new AbortController(), trigger: anchor, anchor, manualDismiss };
+    const picker: PickerSession = {
+      entry, controller: new AbortController(), trigger: anchor, anchor, manualDismiss,
+      setStatus: data => this.activePicker === picker && this.catalog.find(entry) === entry && this.setStatus(entry, data),
+      clearStatus: () => picker.setStatus(null),
+    };
     if (entry.binding.pickerInteraction === "live") {
@@ -452,3 +473,3 @@ export class ComposerSession {
     this.focusAfterPicker = false;
-    if (!this.disabled && this.editor && !this.editor.isDestroyed) { this.editor.view.focus(); }
+    if (this.editor) { this.focusIfIdle(this.editor); }
   }
@@ -483,11 +504,26 @@ export class ComposerSession {
 
+  private pickerEditor(session: PickerSession) {
+    const { editor, disabled, composing, writing } = this;
+    if (!editor || disabled || editor.isDestroyed || writing || composing || editor.view.composing) { return; }
+    if (this.activePicker !== session || session.controller.signal.aborted) { return; }
+    if (this.catalog.find(session.entry) !== session.entry) { this.refreshCommands(); return; }
+    return editor;
+  }
+
+  private pickerFailure(reason: unknown) {
+    this.set({ pickerError: message(reason) });
+    return false;
+  }
+
   insertPickerText(session: PickerSession, text: string) {
-    const editor = this.editor;
-    if (!editor || !text || typeof text !== "string" || session.entry.command.select !== "picker") { return false; }
-    if (session.entry.command.submit !== "text" || this.activePicker !== session || session.previous) { return false; }
-    const range = { from: session.anchor, to: session.anchor };
-    if (this.catalog.find(session.entry) !== session.entry || session.controller.signal.aborted || editor.isDestroyed || this.disabled) { return false; }
-    this.writeInsertion(editor, { format: "text", value: text }, range, session.entry);
-    session.anchor = editor.state.selection.to;
-    return true;
+    const editor = this.pickerEditor(session);
+    const { command } = session.entry;
+    if (!editor || !text || typeof text !== "string" || command.select !== "picker") { return false; }
+    if (command.submit !== "text" || session.previous) { return false; }
+    try {
+      const range = { from: session.anchor, to: session.anchor };
+      if (!this.writeInsertion(editor, { format: "text", value: text }, range, session.entry)) { return false; }
+      session.anchor = editor.state.selection.to;
+      return true;
+    } catch (reason) { return this.pickerFailure(reason); }
   }
@@ -495,6 +531,5 @@ export class ComposerSession {
   syncChoices(session: PickerSession, choices: readonly LiveChoice[], options?: LiveSyncOptions) {
-    const { editor } = this;
-    const { live, controller, entry } = session;
-    if (!live || session !== this.activePicker || controller.signal.aborted || this.disabled || !editor || editor.isDestroyed) { return; }
-    if (this.catalog.find(entry) !== entry) { return this.refreshCommands(); }
+    const editor = this.pickerEditor(session);
+    const { live } = session;
+    if (!live || !editor) { return false; }
     try {
@@ -504,3 +539,4 @@ export class ComposerSession {
       if (this.state.pickerError) { this.set({ pickerError: "" }); }
-    } catch (reason) { this.set({ pickerError: message(reason) }); }
+      return true;
+    } catch (reason) { return this.pickerFailure(reason); }
   }
@@ -508,8 +544,10 @@ export class ComposerSession {
   confirm(session: PickerSession, result: PickerResult, close = !session.manualDismiss) {
-    if (!this.editor || this.writing || session.live || this.activePicker !== session || session.controller.signal.aborted) { return; }
+    const editor = this.pickerEditor(session);
+    if (!editor || session.live) { return false; }
     try {
-      if (!this.applyChoice(this.editor, session, result)) { return; }
+      if (!this.applyChoice(editor, session, result)) { return false; }
       if (close) { this.cancelPicker(session); }
       else if (this.state.pickerError) { this.set({ pickerError: "" }); }
-    } catch (reason) { this.set({ pickerError: message(reason) }); }
+      return true;
+    } catch (reason) { return this.pickerFailure(reason); }
   }
@@ -526,3 +564,3 @@ export class ComposerSession {
       this.change(() => editor.commands.clearContent());
-      editor.view.focus();
+      this.focusIfIdle(editor);
     }
```

### src/features/plugin-command/composer/PickerDialog.tsx

```diff
@@ -1,2 +1,2 @@
-import { Component, useCallback, useEffectEvent, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
+import { Component, useCallback, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
 import { createPortal } from "react-dom";
@@ -9,3 +9,3 @@ import frame from "./Picker.module.css";
 
-export interface PickerSession {
+export interface PickerSession extends Pick<PluginPickerProps, "setStatus" | "clearStatus"> {
   entry: RegisteredCommand;
@@ -22,2 +22,3 @@ interface PickerProps {
   session: PickerSession;
+  status: PluginPickerProps["status"];
   error?: string;
@@ -37,3 +38,3 @@ function clickedBackdrop(event: MouseEvent<HTMLDialogElement>) {
 
-export function PickerDialog({ anchor, session, error, insert, insertText, confirm, syncChoices, cancel }: PickerProps) {
+export function PickerDialog({ anchor, session, status, error, insert, insertText, confirm, syncChoices, cancel }: PickerProps) {
   const title = useId();
@@ -51,3 +53,7 @@ export function PickerDialog({ anchor, session, error, insert, insertText, confi
   const escape = () => { if (!manualDismiss) { close(); } };
-  const controls = { signal: controller.signal, getPopupContainer, insert, insertText, close };
+  const snapshot = useMemo(() => structuredClone(status), [status]);
+  const controls = {
+    signal: controller.signal, getPopupContainer, insert, insertText, close,
+    status: snapshot, setStatus: session.setStatus, clearStatus: session.clearStatus,
+  };
   const layer = <div ref={setContainer} className={frame.overlay} data-picker-overlay=""
```

### src/features/plugin-command/composer/PluginStatusBar.tsx

```diff
@@ -1,2 +1,2 @@
-import { Component, createContext, memo, useContext, type ReactNode } from "react";
+import { Component, createContext, memo, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
 import { keyOf, type StatusContentProps } from "../contract";
@@ -8,2 +8,3 @@ interface StatusContextValue {
   dismiss(item: ActiveStatus): void;
+  registerBar(): () => void;
 }
@@ -49,4 +50,21 @@ const StatusItem = memo(function StatusItem({ item, dismiss }: {
 
-/** Place once inside the desired composer slot. Empty bars reserve no space. */
-export const PluginStatusBar = memo(function PluginStatusBar() {
+// A toolbar may already render a bar inside a host component. Do not render a second copy.
+export function usePluginStatuses(items: readonly ActiveStatus[], dismiss: StatusContextValue["dismiss"]) {
+  const [bars, setBars] = useState(0);
+  const registerBar = useCallback(() => {
+    setBars(count => count + 1);
+    return () => setBars(count => count - 1);
+  }, []);
+  const context = useMemo(() => ({ items, dismiss, registerBar }), [items, dismiss, registerBar]);
+  return { context, fallback: bars === 0 && items.length ? <StatusItems/> : null };
+}
+
+/** An explicit placement takes precedence over the default above the editor. */
+export function PluginStatusBar() {
+  const register = useContext(StatusContext)?.registerBar;
+  useLayoutEffect(() => register?.(), [register]);
+  return <StatusItems/>;
+}
+
+const StatusItems = memo(function StatusItems() {
   const context = useContext(StatusContext);
```

### src/features/plugin-command/contract.ts

```diff
@@ -50,2 +50,6 @@ export type PickerResult<T = Json> = TextPart | Choice<T> | Choice<T>[];
 interface PickerControls {
+  /** Local to this command and composer. Declare status on the binding to enable it. */
+  readonly status?: Readonly<PluginStatus>;
+  setStatus(status: PluginStatus | null): boolean;
+  clearStatus(): boolean;
   /** Explicitly dismiss this picker without reverting content already written. */
@@ -65,3 +69,3 @@ export interface PickerProps<T = Json> extends PickerControls {
   /** Close on success in auto mode, keep open in manual mode. Override for a single confirmation. */
-  confirm(result: PickerResult<T>, options?: { close?: boolean }): void;
+  confirm(result: PickerResult<T>, options?: { close?: boolean }): boolean;
   /** Backward-compatible alias for close(). */
@@ -85,3 +89,3 @@ export interface LivePickerProps<T = Json> extends PickerControls {
   /** Submit the whole selection. An empty list clears just this picker group. */
-  syncChoices(choices: readonly LiveChoice<T>[], options?: LiveSyncOptions): void;
+  syncChoices(choices: readonly LiveChoice<T>[], options?: LiveSyncOptions): boolean;
 }
```
