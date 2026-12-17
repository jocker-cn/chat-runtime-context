# AI definitions / Skill packages

`/extension-poc` 通过 [PluginWorkspace](../plugin-management/settings/pluginWorkspace.ts) 从后端查询插件、Skill 和 MCP 服务。发布版本与消息由后端写入 Redis。工作台只在当前页面临时保存草稿。流程和验收见 [Command 设计第 23 节](../../../CHAT_TURN_NAVIGATION_DESIGN.md#23-统一-plugin-与输入框-command-设计)。

## 当前接入

- `adapters/skillDocument.ts` 解析和修改 `SKILL.md` 的 YAML 信息与 Markdown 正文。
- `adapters/skillPackage.ts` 处理路径校验、ZIP 导入导出和文件包边界。
- `controllers/skillEditorModel.ts` 用同一文件包支持表单、源码、预览与包内文件。新建时自动从展示名称生成包名，用户无需填写文件夹。
- `ui/SkillEditor.tsx` 和 `ui/SkillMarkdown.tsx` 用于新建和编辑弹窗，以及工作台中的只读详情。参考文档存放在 `references/`，生成链接后可以在正文预览中打开。普通附件进入 `assets/`。
- `domain/`、`data/`、`DefinitionService` 和 `SkillWorkspace` 保留独立的领域校验及旧仓库实现，供独立消费者和兼容测试使用。[独立 Skill 入口](skill.ts) 仅依赖文件包和编辑器。旧版 `SkillWorkspace.start()` 只读取已有定义，空仓库不会自动写入示例。当前工作台不从 IndexedDB 或 localStorage 读取、发布或删除配置。

## 文件包边界

符合 [Agent Skills specification](https://agentskills.io/specification) 的 `SKILL.md` 为内容真源，表单更新同一文件，保留 YAML 注释和非表单字段。未知顶层字段保留原文但阻止发布，当前不假定未知执行语义；扩展元数据使用标准 `metadata`。

文件包适配器支持以下操作。

- 创建、编辑、删除配套文件（主文件不可删除），references/assets/scripts 均可保存。
- 标准 frontmatter、机器名/根目录对应、表单/源码切换、错误与行号。
- UTF-8 Markdown 或单根 ZIP 导入；完整 ZIP 导出，包括原始二进制字节。
- ZIP 中央目录预检查、路径遍历/大小写冲突/文件目录冲突、符号链接/加密/不支持压缩方式拒绝。
- 限制 200 文件、单文件 2 MiB、解压总计 20 MiB、压缩包 12 MiB；流式解压检查实际字节，避免只信任声明大小。
- 二进制附件按字节保留，脚本不执行，HTML 和 SVG 附件不作为网页渲染。
- 保存可修复的无效主文件草稿；发布时重新校验完整包。

ZIP 中只接受文件；空目录不作为独立领域对象保存，Unix 执行权限也不进入配置。平台压缩包安全策略比原始标准文件格式更严格；不声称接受所有 ZIP 扩展。
