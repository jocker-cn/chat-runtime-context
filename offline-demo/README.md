# 离线演示

把 `offline-demo/dist/index.html` 单独复制到演示电脑，用 Chrome 或 Edge 打开即可。无需安装依赖、启动服务或联网。页面刷新后会恢复初始数据。

## English demo

Open `offline-demo/dist-en/index.html` directly in Chrome or Edge. You can copy this single file to another computer. It works offline, uses sample data and resets when you refresh.

- **Sales by channel** — Choose **Open in workbench** on the chart. Select **June**, then **Add to chat** and **Send**.
- **Compare answers** — Review two questions with two answers each. Open `Release checklist.txt` in the workbench.
- **Attachments** — Send `Send a file` in the main chat, then select `Weekly support report.md` to preview the report.
- **Plugins** — Type `@`, choose **Business analytics** and ask “How many support tickets were resolved last week?”
- **Workbench** — Open **Side chat** in a new tab to ask a follow-up while keeping your main draft.
- **Tasks** — Choose the 10-second reminder and click **Create**. Keep the page open and check **Done** for the result.

Run `pnpm exec vite build offline-demo --mode english` from the project root to rebuild this file. The original `dist/index.html` stays in place.

## 演示顺序

1. **经营月报 · 渠道增长** 里点「在工作台打开」，在明细表点「6月」→「加入输入框」→ Send。可以看到回填数据和对应的模拟分析。
2. **插件管理** 里查看「经营分析」「经营月报」「行情数据」。Skill 的 `references/guide.md` 可以打开。停用「服务质量助手」后，回到聊天输入 `@`，「查询工单」会消失。再次启用就能恢复。
3. **自动选择** 输入 `@经营分析` 并选中整个插件，分别问“汇总本月渠道订单”和“上周有多少工单”。选 `@投研助手` 可问“对比基金净值和股票成交量”。自动选择仅使用所选插件绑定的能力，重复选择同一插件会保留已有标签。离线版只按示例关键词匹配，不会连接模型或外部服务。
   **手动选择** 新建对话后输入 `@`，选「查询经营指标」→「渠道订单」，再输入“分析上半年订单变化”并发送。可叠加「经营月报」引用。切换会话再回来能看到新消息和引用。
4. **基金对比 · 组合复核** 中点用户消息的「重新编辑」，点击基金标签，勾选基金 C，再发送。**个股观察** 展示股票富文本和柱状图。**客服周报** 展示 SQL、表格、列表和引用，点「在工作台绘图」可将表格转成图表。

5. **工作台 Workbench** 打开新标签，点「Side chat 侧聊」。可在两边分别留草稿、选插件和发送消息。切换标签保留侧聊，关闭标签或切换主会话结束侧聊。
6. **定时任务 Tasks** 在主聊天或侧聊输入 `@schedule`，按 Enter 选中 Schedule，补充「每天早上 9 点汇总订单」，再点 Send。点击任务标题或「打开聊天」进入该任务的独立会话，可以查看执行记录和继续追问。再次运行后，从任务列表打开同一会话即可看到追加的结果。左侧任务列表可试运行、暂停、恢复和删除。现场可试「10 秒后提醒我检查基金走势」，到时间后在「已完成 Done」里查看结果。仅在当前页面内按本地时间模拟，页面关闭后不会运行。

7. **回答附件** 在主聊天发送「返回文件」，点回复中的「客服周报.md」在工作台只读预览。也可在「两轮对话示例」点「发布检查单.txt」。这两个示例都不需要选择本地文件。

## 开发与移除

在已安装依赖的 UI 项目根目录运行以下命令。

- `pnpm exec vite offline-demo` 启动独立入口，访问 `http://127.0.0.1:5175/extension-poc`。
- `pnpm exec vite build offline-demo` 重新生成单文件。`dist/` 是本地构建产物，不随 Git 提交。
- `pnpm exec vitest run offline-demo` 运行离线目录、消息和发送测试。

`resources.ts` 提供插件、Skill 与 MCP。`history.ts` 和 `samples.ts` 提供会话与图表。`workspace.ts` 在页面内存中处理目录、版本和聊天记录。`transport.ts` 和 `reply.ts` 模拟流式回复，按引用和关键词选择示例。MCP 测试、工具结果和模型回复都是本地模拟，任意问题不会触发真实模型推理。

只有独立入口会安装这些模拟接口。普通入口继续使用原有数据源和消息操作。`bilingual.ts` 只给演示入口的关键操作加英文。`SideChat.tsx` 和 `Tasks.tsx` 分别通过工作台资源注册和侧栏插槽接入。演示结束可直接删除整个 `offline-demo/` 目录。
