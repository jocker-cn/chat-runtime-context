# 工作台、工具入口与 MCP Apps

## 从页面找到最小接入点

| 所有者 | 修改规则 |
| --- | --- |
| `ExtensionPocLayout` / `ExtensionPocSidebar` | 布局选择功能页、Session，处理离开确认；侧栏管理目录、加载、新建与改名。切配置保留当前聊天；切 Session 释放旧实例并按 ID 读历史。只挂载一个会话，不引入 controller Map。 |
| `ExtensionPocPage` / `chatHistory.ts` | 聊天页接收 `sessionId`，自己创建 controller、组合消息区/导航/输入、维护引用和 A/B 开关。历史未加载时避免以空 Runtime 覆盖已存历史；晚到结果不能串 Session。存储只传可序列化数据。 |
| `ExtensionComposer` / `extensionReferenceNode.ts` | 所有 Tiptap 选择、预览、清除与结构化提交都在输入模块。引用节点保留稳定 ID、类型与所需版本，可见短名称只用于展示。消息引用支持跳回原消息，目标消失时给反馈。 |
| `ExtensionSettings.tsx` / `src/features/ai-config/ui/` | 各功能拥有表单和业务状态；共用 `DefinitionManager` 只负责可搜索目录、独立滚动编辑区和操作栏。切换编辑对象处理未保存草稿，搜索保持当前编辑。 |
| `src/theme/tokens.css` | 工作台与工具 UI 引用语义颜色、字级、间距、焦点 tokens；布局宽高与断点留在组件。复用旧 demo 卡片时把样式覆盖限制在工作台作用域。[主题约定](../../../../src/theme/README.md) |

## 增加一个可选择工具

先确认用户需要的是菜单入口、按市场/版本选实现，还是模型执行工具。菜单用 `src/core/tools/`，实现选择用 `src/core/capability/`，后端调用走实际传输与执行链路。

- 工具描述可存 POJO。注册/执行回调、Dialog 句柄、JSX、编辑器实例只在运行时存在。模块顶层创建类型绑定，React 所有者通过 `useRegisterTool` 注册并随卸载注销；普通模块保存 `register` 返回的清理函数。ID 唯一。
- `ToolMenu`、`useToolMenu` 处理两级菜单、搜索与键盘。进入 group 只展开，选子项先关闭再交给该分类的回调。`extensionToolMenu.tsx` 负责业务字段及详情。区分 `onSelect` 与 `onReferenceClick`，让工具决定插入引用、打开预览或 Dialog。
- 需要公共 Dialog 的工具可复用 `ToolPresentation` 机制，业务组件负责确认、校验、请求与错误。保留焦点恢复、旧句柄隔离与替换语义。不要为一个消息弹窗包住整个会话。
- POC 已使用两级菜单，Composer 能生成 invocation。修改正式工具行为时核对其是否真的注册、是否序列化到请求、是否有 BE 消费者。选择条目本身不授予执行权限。[工具模块说明](../../../../src/core/tools/README.md)

## 改 MCP App 消息

从 `mcpAppActivity.ts`、`McpAppCard.tsx`、`mcpAppsClient.ts` 和 `vite.config.ts` 追踪。当前 `/mcp-apps` 代理连接 MCP 服务；示例提问可分页发现对模型可见的工具。订单选择器是消息内 iframe，经营看板在点击入口后才挂载。按资源 URI 与 MIME 校验 HTML，通过 sandbox iframe、CSP 和 AppBridge 转发受支持的交互；校验应用通知，卸载时取消请求、关闭连接。保留同一实例内用户的选择。

这条真实资源/交互路径与配置页的 MCP 服务条目、未来的远程 Workbench Host 分别验收。改变菜单不能证明模型已执行，iframe 能显示也不能证明后端已采用用户配置的授权与版本。[本地联调入口](../../../../README.md)

**测试入口**　工作台用 `test/chat/demo/ExtensionPocPage.test.tsx`，Session 与运行用 `test/chat/demo/extensionPocRuntime.test.ts`，工具用 `test/core/tools/`，主题用 `test/theme/tokens.test.ts`。
