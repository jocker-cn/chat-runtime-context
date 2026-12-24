# 配套模块的接入边界

## Capability Registry

按名称、kind、market 与精确 version 选择函数或组件。指定版本时依次尝试市场精确、全局精确、市场 fallback、全局 fallback。省略版本只查 fallback；空市场归到全局。版本区分大小写，注册声明显式选择 version 或 fallback。

声明模块用稳定 module ID 成组收集并原子 commit；冲突保留旧代，卸载 dispose 自己的注册。实现声明在 React render 前装载。随条件变化需保持组件边界时用 `CapabilityView`，排查命中用 `explain`。输入框命令由 `src/features/plugin-command/` 管理。验证 `test/core/capability/`。[模块说明](../../../../src/core/capability/README.md)

## 单次回答的响应轨迹

通用 `src/features/ai-response-trace/` 接收 `report(responseId, event)`。省略事件 ID 则追加，同 ID 则更新并保留首次位置；接入方负责合并 delta。记录器只保存独立只读快照，总耗时按最早到最晚事件跨度，单阶段耗时需要明确结束时间。

AG-UI 的解析和 `sourceId + messageId` 到响应的关联在 `src/plugins/ag-ui-response-trace/`。保留原始事件与标准事件之间的去重；既有 `src/plugins/ag-ui-lifecycle/` 可独立使用。Runtime 所有者负责注册与 dispose。Card 通过 session extensions 获取记录器和解析能力，按 branchStatus 决定查看入口。排查“无记录”时从真实消息 ID 查，避免扫描最后一条消息。验证 `test/features/ai-response-trace/`、`test/plugins/ag-ui-response-trace/` 和 `test/chat/demo/responseTraceCard.test.tsx`。[响应轨迹说明](../../../../src/features/ai-response-trace/README.md)

## Pendo

先判定是 demo 行为计数，还是目标业务主动上报对话。可移植模块在 `src/features/pendo/`，由宿主按环境或市场决定开关，根节点一次性加载官方脚本。SDK 自己排队，SSR、禁用、方法缺失或抛错不影响聊天；不要创建新的 Provider、私有重试队列或重复注入脚本。

- demo 的限制与只读观察器在 `src/chat/demo/extension-poc/analytics/`。记录实际切换、提交及观察到的分支终态，A/B 可有两次运行结果。流式更新、历史回放与重渲染不重复计数。保持只观测元数据。
- 目标业务需要 Full conversations 时，在实际提交、回答明确结束、用户评价节点调用 `trackAgent`。会话 ID 一致，问题与回答 ID 独立，评价复用回答 ID；首个 sessionId 晚到时保存该次请求快照。SSE chunk、断连或失败提示不充当回答结束。调用方负责去重和正文处理。
- Pendo Agent ID 与 Public App ID 分开；第二参是 agentic 字段，第三参是业务属性。公司接入示例在第三参传 `wiMarket`；通用模块的 environment 另有含义。普通埋点用 `track`，退出 flush 是尽力发送。验证 `test/features/pendo/`，真实采集单独查看相应事件。[模块说明](../../../../src/features/pendo/README.md) · [目标业务接入说明](../../../../PENDO_AGENT_INTEGRATION_COPILOT.md)

## 白皮书

`whitepaper/` 是独立 Vite 入口。静态架构、包含关系和接入样例在 `whitepaper/src/data/`，动态生命周期由确定性场景和 `whitepaper/src/lib/simulator.ts` 的纯 reducer 驱动。修改公共契约时按需校准样例，保持静态定义与动态 Turn/Branch 实例分离。离线交付物为单个内联资源 HTML，使用 hash 导航。用 `pnpm whitepaper:test` 和 `pnpm whitepaper:build` 验证；部署到 Confluence 前另核对宿主允许的脚本和嵌入方式。[白皮书入口](../../../../whitepaper/README.md)
