---
name: chat-runtime-context
description: 在 chat-runtime-context 项目设计、实现或审查聊天 Runtime、/extension-poc 工作台、AG-UI 消息与 A/B 分支、队列、导航、MCP Apps、Agent/Skill/MCP 配置、Pendo、响应轨迹或白皮书时使用。按实际入口确定职责、可复用契约、演进阶段和行为验收。
---

# Chat Runtime Context 项目开发

从用户可见行为定位改动。先看 [项目约束](../../../AGENTS.md)，再从下表选一条路径，打开对应实现和最近的行为测试。正文里的源码路径均相对于 `chat-runtime-context/`。需要重划模块、收敛 props 或删除包装时，配合 [frontend-feature-boundaries](../frontend-feature-boundaries/SKILL.md)。

| 任务 | 先读 | 首个代码入口 |
| --- | --- | --- |
| 发送、取消、历史、队列、A/B、错误与流式性能 | [运行与渲染](references/runtime.md) | `src/chat/demo/extension-poc/extensionPocRuntime.ts` |
| Think、Tool/MCP 状态、消息卡片、Markdown、导航与键盘 | [运行与渲染](references/runtime.md) | `src/chat/demo/demoRenderer.tsx`、`src/core/chat/plugins/chat-turn-navigation/` |
| 页面生命周期、Composer、工具菜单、MCP App、主题 | [工作台与扩展](references/workbench.md) | `src/chat/demo/extension-poc/ExtensionPocLayout.tsx` |
| 正式配置、Skill 包、IndexedDB、BE 执行或远程插件规划 | [配置与演进](references/roadmap.md) | `src/features/ai-config/` |
| Capability Registry、Pendo、响应轨迹、交互白皮书 | [配套模块](references/integrations.md) | 按模块查各自的公共出口、README 与测试 |

## 决定改在哪里

1. 从 `src/App.tsx` 找到实际路由。新增工作台业务从 `/extension-poc` 接入；旧 demo 同时承担已有示例和回归场景。沿真实调用链核对公共导出、注册入口和消费者。
2. 把会话所有权给聊天页，把传输差异给 adapter，把消息交互给业务 renderer/Card，把持久化给数据模块。能通过现有扩展点完成的需求直接用扩展点。确需改 Core 时，先说明缺少的通用能力、受影响的调用方和最小契约变化。
3. 查 [导航与工作台计划](../../../CHAT_TURN_NAVIGATION_DESIGN.md) 第 0 节和相关实施记录；查 [正式配置计划](../../../AGENT_SKILL_MCP_DESIGN.md) 第 14 节确认阶段。计划中的接口签名、REST 路由和外部产品研究只能作为设计输入。判断“已支持”要能指出当前代码路径和对应行为。
4. 从用户操作验证结果。会话切换看历史与资源释放，A/B 看在途请求与后续派发，流式看终态和旧卡片，工具看“选中、提交、实际执行”分别发生在哪里。设计发生实质变化时同步修正导航设计记录中相应段落。

## 选择验证范围

在项目根目录执行。单模块改动优先运行最接近行为的测试，例如 `pnpm exec vitest run test/chat/demo/ExtensionPocPage.test.tsx`。公共契约改动同时覆盖消费者；全量回归用 `pnpm test` 和 `pnpm build`。键盘与焦点用 `pnpm test:accessibility`；白皮书有独立的 `pnpm whitepaper:test`、`pnpm whitepaper:build`。真实 SSE 或 MCP 联调需要相应服务，单测通过和真实服务验证分别记录。
