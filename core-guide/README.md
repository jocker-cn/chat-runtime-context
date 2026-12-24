# Core 架构与接入指南

[英文首页](./site/index.html) · [中文首页](./site/zh.html) · [English PDF](./site/en/architecture/core-architecture.pdf) · [中文图册](./site/architecture/core-architecture.pdf) · [可编辑图纸](./site/architecture/core-architecture.drawio) · [组件全图](./site/architecture/core-components.png) · [流转图](./site/architecture/core-flow.png)

## 目录

| 路径 | 用途 |
| --- | --- |
| [site/](./site/) | 完整静态网站。直接打开 `index.html`，默认英文，切换中文会保留当前章节。 |
| [playground/](./playground/) | 网页中交互示例的 React 源码和构建配置。 |
| [core-runtime-pages.zip](./core-runtime-pages.zip) | 发布包。解压后的 `chat-runtime/` 与 `site/` 内容一致。 |

原有的[离线演示](../offline-demo/)和[幻灯片](../docs/slides/)保留在各自目录中。发布指南只需 `site/` 的内容。

## 发布到 GitHub Pages

- **已有站点**　把 `site/` 复制到发布目录并改名为 `chat-runtime/`，或直接使用压缩包中的同名文件夹。例如放在 `modules/chat-runtime/`，从站点首页链接到 `./modules/chat-runtime/`。
- **独立站点**　将 `site/` 内的文件放在独立发布分支的根目录，在 [Pages 设置](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) 中选择该分支和 **/(root)**。

保留两个 HTML 文件和 `architecture/`、`en/` 的相对位置。使用 Git 子模块或站点生成器时，确认发布产物包含这些文件。站点已包含演示脚本，部署无需运行 Vite。

## 在项目中接入

运行 `pnpm install` 后，按接口选择一个文件复制到仓库的 `src/`，再在页面中引入。组件名和下载文件名一致。

| 场景 | 文件 | 使用方式 |
| --- | --- | --- |
| 标准 AG-UI 端点 | [CoreChatExample.tsx](./site/architecture/example/CoreChatExample.tsx) | 传入 `url` 和 `threadId`，使用 HttpAgent 与 SingleAgentRuntime |
| 工作台自定义 SSE | [ProjectChatExample.tsx](./site/architecture/example/ProjectChatExample.tsx) | 传入 `threadId` 和可选的 `sseUrl`，复用工作台的队列、A/B 分支与渲染器 |

网页示例在浏览器内模拟接口。复制到应用的两个 TSX 会请求所配置的服务。工作台完整的会话恢复、命令与业务扩展见 [ExtensionPocPage](../src/chat/demo/extension-poc/ExtensionPocPage.tsx)。

## 修改源码

- **正文和交互**　编辑 [英文 HTML](./site/index.html)、[中文 HTML](./site/zh.html)、[共享样式](./site/architecture/guide.css) 和 [交互脚本](./site/architecture/guide.js)。保存后刷新即可。英文图中节点说明见 [text.js](./site/en/architecture/text.js)。
- **图纸和索引**　中英文图纸分别位于 [architecture/](./site/architecture/) 和 [en/architecture/](./site/en/architecture/)。修改 draw.io 布局后，同步导出的 PDF、PNG 和相应 `components.js` 的组件坐标。源码链接对应仓库版本 `c7d609a`。
- **交互示例**　[Playground.tsx](./playground/Playground.tsx) 使用本地模拟的 SSE 事件，复用项目的客户端、运行时和视图。调整演示、Core 或依赖后，在项目根目录执行以下命令，更新 [runtime-demo.js](./site/architecture/example/runtime-demo.js) 和[依赖许可](./site/architecture/example/THIRD-PARTY-LICENSES.txt)。

```sh
pnpm exec tsc --noEmit -p core-guide/playground/tsconfig.json
node core-guide/playground/build.mjs
```

如需更新压缩包，将最新的 `site/` 以 `chat-runtime/` 为顶层文件夹重新压缩。
