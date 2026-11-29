# 正式配置、存储与演进方向

判断阶段先读 [正式领域设计第 13–14 节](../../../../AGENT_SKILL_MCP_DESIGN.md) 与 [模块实现说明](../../../../src/features/ai-config/README.md)，再从 `src/features/ai-config/index.ts` 跟到实际实现。菜单预览、配置保存、服务发现、实际执行分别核对。

| 范围 | 已落地的基础 | 后续设计方向 |
| --- | --- | --- |
| A/B 阶段（领域与 Skill 包） | domain 定义可序列化 schema，adapters 处理标准包，data 提供异步 Repository，controllers 处理校验/发布，ui 负责编辑。已有 IndexedDB、内存测试实现、文件编辑、导入导出、版本查看及固定 revision 引用。 | 版本 diff、依赖影响分析、跨 tab 刷新、分页、完备的迁移报告与幂等映射。 |
| C 阶段（MCP） | 有连接定义、公开配置约束和 POC 配置入口，另有独立 MCP Apps 示例。 | 正式区分连接定义、授权绑定和 tools/resources/prompts 发现缓存。保存地址不等于已授权或发现；按主体与 revision 隔离缓存，新增工具要显式授权。 |
| D 阶段（Agent 与 Composer） | 有 Agent 合约、POC 表单、工具菜单与结构化引用。 | 引入模型/策略 profile、固定版本依赖与执行限制；让业务模块注册选择行为。Composer 只提交意图。 |
| E 阶段（BE） | 工作台已有真实聊天传输，设计记录有 DeepSeek 求和工具闭环。 | 通过 Resolver 预检版本、权限、凭据与模型；A/B 分支各用自己的 run、计划和工具结果。执行时复核撤权，非幂等失败不能自动重放。提案里的 run-plan/REST 端点需核实后再接。 |

## 修改文件包和存储时

- 以包内 `SKILL.md` 为正文真源，表单和源码编辑同一文件。根目录机器名与显示名分开。保留可回写的 YAML 注释/扩展数据，遵循当前校验对草稿、发布的不同要求。导入时检查路径、ZIP 大小/条数、编码、摘要；附件与脚本只作为文件保存。
- 分清平台 schemaVersion、已发布 definition revision、作者 metadata.version 与 MCP protocolVersion。元数据、草稿、不可变发布版、启用状态各有语义，归档保留历史。Agent 与菜单选择固定已发布版本，新发布不回写历史调用。
- `definitions` 与 `blobs` 分别存记录和按内容寻址的字节。写入检查 ETag，发布和文件引用在一次事务内完成，commit 成功后才展示保存成功。浏览器不可用或配额不足显式报错。MCP 连接只存公开声明，凭据和真正的执行权限由 BE 管理。
- 通用 `src/core/indexedDB/` 只负责连接、升级、表与事务。升级同步，多表事务回调只等待事务自身的请求，网络/摘要计算在事务外完成。领域校验、唯一约束映射与保存提示留在 feature Repository。[IndexedDB 约束](../../../../src/core/indexedDB/README.md)
- 迁移旧 POC 时保留备份和稳定 ID，冲突显式报告，导入草稿并记录 migration ID。旧 catalog 与正式 schema 即使版本数字相同也需按格式辨别。当前代码是否已迁移某一种定义要逐类查证。

## 两条独立的研究与演进线

**远程 Workbench。** 规划先定义 manifest、apiVersion、可信来源和 activate/dispose，再接 framework-neutral mount、宿主 AI 引用与面板，随后才讨论分发与回滚。远程 ESM 与宿主同权限，Shadow DOM 只隔离样式；不可信 UI 走隔离渲染。Plugin Host 通过公共能力与 Runtime 交互，勿将装载器塞进 Snapshot、FrameSlot 或队列。这条路线独立于 MCP Apps。[工作台设计第 19–20 节](../../../../CHAT_TURN_NAVIGATION_DESIGN.md)

**交互式 UI。** 讨论模型生成的结构、数据晚到和用户交互状态时，区分项目的 Markdown 组件约定、MCP 工具关联的 UI 资源、外部实验性 DSL。比较 DIL/OpenUI/Codex 时区分官方材料、公开源码、逆向观察和推断；研究报告未决定替换现有 renderer。开发 skill 也不会自动写入业务模型的提示词。[研究记录](../../../../INTELLIGENT_UI_IMPLEMENTATION_RESEARCH.md)

**测试入口**　用 `test/features/ai-config/` 核对非法包、草稿冲突、固定版本、失败恢复；通用事务用 `test/core/indexedDB/`。
