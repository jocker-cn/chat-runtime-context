import ts from "typescript";
import type { Plugin } from "vite";
import translations from "./english.json";

const copy: Record<string, string> = translations;
const localized = /[\u3400-\u9fff，。；：、！？「」（）【】]|zh-CN|How AI Think/;

// Translate developer-authored copy at build time. Leave IDs, regular expressions,
// user input and runtime data alone. Templates keep their original expressions.
export function englishLabels(): Plugin {
  return {
    name: "offline-english",
    enforce: "pre",
    transformIndexHtml(html) {
      return html.replace('lang="zh-CN"', 'lang="en"')
        .replace("工作台 · Offline demo", "Workspace · Offline demo");
    },
    transform(source, id) {
      if (!/\.tsx?$/.test(id) || id.includes("/node_modules/") || !localized.test(source)) return;
      const file = ts.createSourceFile(id, source, ts.ScriptTarget.Latest, true);
      const edits: { start: number; end: number; text: string }[] = [];
      function visit(node: ts.Node) {
        if (ts.isTemplateExpression(node)) {
          const tokens = [node.head, ...node.templateSpans.map(span => span.literal)];
          const key = tokens.map((t, i) => (i ? "{" + (i - 1) + "}" : "") + t.text).join("");
          if (Object.hasOwn(copy, key)) {
            const parts = copy[key]!.split(/\{\d+\}/g);
            if (parts.length !== tokens.length) throw new Error("Invalid translation tokens in " + key);
            tokens.forEach((token, i) => {
              const text = JSON.stringify(parts[i]).slice(1, -1).replaceAll("`", "\\`").replaceAll("${", "\\${");
              const tail = i === tokens.length - 1;
              edits.push({ start: token.getStart(file) + 1, end: token.end - (tail ? 1 : 2), text });
            });
          }
        } else if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) {
          const key = node.text.trim();
          if (Object.hasOwn(copy, key)) {
            const value = node.text.replace(key, () => copy[key]!);
            const jsx = ts.isJsxText(node);
            const text = jsx ? value : JSON.stringify(value);
            edits.push({ start: jsx ? node.pos : node.getStart(file), end: node.end, text });
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(file);
      if (!edits.length) return;
      for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) {
        source = source.slice(0, start) + text + source.slice(end);
      }
      return source;
    },
  };
}
