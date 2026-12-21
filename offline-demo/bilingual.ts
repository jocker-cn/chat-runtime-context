import ts from "typescript";
import type { Plugin } from "vite";
// Only navigation and the main hand-off actions need English labels for this presentation.
const labels: Record<string, string> = {
  "聊天记录由工作区保存。": "本地演示 · 刷新后重置",
  "你的工作台": "工作台 Workspace",
  "新建对话": "新对话 New chat",
  "插件管理": "插件 Plugins",
  "图表示例": "图表示例 Charts",
  "聊天历史": "聊天历史 History",
  "打开工作台": "打开工作台 Open Workbench",
  "新标签页": "新标签页 New tab",
  "工作台": "工作台 Workbench",
  "在工作台打开": "在工作台打开 · Open",
  "在工作台绘图": "在工作台绘图 · Chart",
  "在工作台阅读": "在工作台阅读 · Read",
  "加入输入框": "加入输入框 · Add to chat",
  "股票列表": "股票 Stocks",
  "会话回复": "回复 Replies",
  "运行日志": "运行日志 Logs",
  "本地文件": "文件 Files",
  "搜索资源或输入网址": "搜索资源或输入网址 · Search or enter a URL",
  "重新编辑": "重新编辑 · Edit",
  "测试连接": "测试连接 · Test",
  "新增": "新增 Add",
  "发布": "发布 Publish",
  "试用": "试用 Try",
};
const han = /[\u3400-\u9fff]/;

// Translate only static UI copy. Do not rewrite identifiers, user input or generated HTML.
export function bilingualLabels(): Plugin {
  return {
    name: "demo-bilingual-labels",
    enforce: "pre",
    transform(source, id) {
      if (!id.includes("/src/") || !/(?:extension-poc|workbench|message-chart|plugin-management|demoRenderer)/.test(id) || !/\.tsx?$/.test(id) || !han.test(source)) { return; }
      const file = ts.createSourceFile(id, source, ts.ScriptTarget.Latest);
      const edits: { start: number; end: number; text: string }[] = [];
      function visit(node: ts.Node) {
        if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
          const key = node.text.trim();
          if (han.test(key) && Object.hasOwn(labels, key)) {
            const start = source.indexOf(key, node.pos);
            if (start >= node.pos && start + key.length <= node.end) {
              edits.push({ start, end: start + key.length, text: labels[key] });
            }
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(file);
      for (const { start, end, text } of edits.reverse()) { source = source.slice(0, start) + text + source.slice(end); }
      return source;
    },
  };
}
