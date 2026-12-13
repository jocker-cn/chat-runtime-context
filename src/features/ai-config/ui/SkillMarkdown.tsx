import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { SkillBundle } from "../adapters/skillPackage";
import styles from "./SkillEditor.module.css";

function packagePath(path: string, href: string) {
  try {
    const url = new URL(href, `https://package.invalid/${path}`);
    if (url.origin === "https://package.invalid") { return decodeURIComponent(url.pathname.slice(1)); }
  } catch { /* Unresolvable links render as text. */ }
}

function markdownComponents(path: string, bundle: SkillBundle, open: (path: string) => void): import("react-markdown").Components {
  return {
    a({ href, children }) {
      if (href && /^https?:\/\//i.test(href)) {
        return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
      }
      const file = href && packagePath(path, href);
      if (file && bundle.files.some((f) => f.path === file)) {
        return <button type="button" title={file} className={styles.link} onClick={() => open(file)}>{children}</button>;
      }
      return <span title="包内没有对应文件">{children}</span>;
    },
    img({ alt }) { return <span>{alt}</span>; },
  };
}

export function SkillMarkdown({ text, path, bundle, open }: {
  text: string; path: string; bundle: SkillBundle; open(path: string): void;
}) {
  return (
    <div className={styles.markdown}>
      <Markdown skipHtml remarkPlugins={[remarkGfm]} components={markdownComponents(path, bundle, open)}>{text || "还没有正文。"}</Markdown>
    </div>
  );
}
