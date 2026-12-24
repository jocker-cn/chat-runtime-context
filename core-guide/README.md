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
- **交互示例**　[Playground.tsx](./playground/Playground.tsx) 使用本地模拟的 SSE 事件，复用项目的客户端、运行时和视图。调整演示、Core 或依赖后，在项目根目录执行以下命令，更新 [runtime-demo.js](./site/architecture/example/runtime-demo.js) 和[依赖许可](./site/architecture/example/THIRD-PARTY-LICENSES.txt)。

```sh
pnpm exec tsc --noEmit -p core-guide/playground/tsconfig.json
node core-guide/playground/build.mjs
```

## 重新导出架构图

图源是可编辑的 [英文 draw.io](./site/en/architecture/core-architecture.drawio) 和 [中文 draw.io](./site/architecture/core-architecture.drawio)。两份独立维护。项目源码变动后，先在 draw.io 中更新相应的组件和连线，再运行 [export_diagrams.py](./export_diagrams.py)。脚本读取已保存的图纸，不分析 TypeScript，也不翻译文字。导出工具放在 `site/` 外，发布时不用复制。

| 页码 | 内容 | 对应文件 |
| --- | --- | --- |
| 1 | 架构总览 | `core-overview.png` 和 PDF |
| 2 | 组件全图 | `core-components.png`、PDF 和可选的组件索引 |
| 3 至 5 | 发送与分支、流式更新、视图与卡片 | PDF |
| 6 | 全程流转 | `core-flow.png` 和 PDF |

例如改键盘焦点行为时，核对第 1 页底部的键盘焦点、第 2 页右下角的焦点组件和第 5 页的 `RuntimeFocusController`、`InnerFocusManager`。若模块概述也有变化，修改 `index.html` 和 `zh.html` 中的 `react` 行。

在项目根目录运行以下命令。需要 Python 3.10+ 和 draw.io 桌面版。`--drawio` 可以指向程序文件或其目录，已加入 PATH 时可省略。默认导出中英文各三张 PNG，覆盖对应文件。加 `--lang en` 或 `--lang zh` 可只更新一种语言。

```sh
python core-guide/export_diagrams.py --drawio D:/apps/draw --sync-index
```

更新 PDF 和发布包时，首次在当前 Python 环境安装 `pypdf`。导出会沿用原 PDF 的书签和跳转位置。保留六页的顺序、画布尺寸和导航位置。若调整了页签或分区布局，需重新核对链接。

```sh
python -m pip install "pypdf>=6,<7"
python core-guide/export_diagrams.py --drawio D:/apps/draw --sync-index --pdf --zip
```

- `--sync-index` 按第 2 页的组件名同步已有节点的说明、坐标和高度到相应语言的 `components.js`。保留节点的两行文字、`sourceFile` 属性和 540 单位宽度。增删或重命名组件时，先同步修改索引、正文链接和数量。更改分区或画布时还需调整 `guide.js` 中的 `regions`、`mapWidth` 和 `mapHeight`。
- `--zip` 将标准站点文件打成同级的 `core-runtime-pages.zip`。新增的自定义资源需同步加入脚本的 `package` 文件清单。直接发布 `site/` 时可省略。
- 公司项目如果只复制了静态目录，可以把脚本放在任意位置，使用 `--site 路径` 指向包含 `index.html` 的目录。源码链接默认指向 `c7d609a`，迁移时另行更新 `guide.js` 中的仓库地址和索引中的文件路径。
