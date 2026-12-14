import type { WorkbenchStore } from "./WorkbenchStore";
import type { ResourceProvider } from "./contract";
import { Icon } from "./Icon";
import styles from "./Web.module.css";

function address(value: string, origins: ReadonlySet<string>) {
  if (!/^https?:\/\//i.test(value) || value.length > 2048 || /[\s\\]/.test(value)) { return; }
  try {
    const url = new URL(value);
    if (url.username || url.password) { return; }
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(loopback && origins.has(url.origin))) { return; }
    return url;
  } catch {
    return;
  }
}

function Website({ url, preview }: { url: URL; preview: boolean }) {
  return <div className={styles.web}>
    <div className={styles.bar}>
      <Icon name="globe" />
      <span title={url.href}>{url.href}</span>
      <a href={url.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        外部打开 <Icon name="open" size={14}/>
      </a>
    </div>
    <WebContent url={url} preview={preview}/>
  </div>;
}

function WebContent({ url, preview }: { url: URL; preview: boolean }) {
  return preview ? <>
    <p>只读预览 · 若网站禁止嵌入或需要脚本，请在外部打开。</p>
    <iframe sandbox="" title={`网页预览：${url.host}`} referrerPolicy="no-referrer" src={url.href}/>
  </> : <div className={styles.external}>
    <Icon name="globe" size={28} />
    <strong>{url.host}</strong>
    <p>This website cannot be embedded. Open it in a new browser tab.</p>
  </div>;
}

function webProvider(origins: ReadonlySet<string>): ResourceProvider {
  return {
    type: "web", views: ["web.preview"], execution: { mode: "sandbox" }, inputHint: "搜索资源或输入网址",
    canOpen: (target) => !!address(target.id, origins),
    matchInput(input) {
      const url = address(input, origins);
      if (!url) { return; }
      return { target: { type: "web", id: url.href }, icon: "globe", title: url.host, detail: url.href };
    },
    resolve(target) { return { title: new URL(target.id).host, view: "web.preview", icon: "globe" }; },
  };
}

/** An ordinary website never gets a host bridge. Only explicitly configured origins can embed. */
export function registerWebPages(workbench: WorkbenchStore, allowedOrigins: readonly string[] = []) {
  const origins = new Set(allowedOrigins.map((origin) => origin.trim()).filter(Boolean));
  const removeView = workbench.registerSandboxView("web.preview", ({ target }) => {
    const url = address(target.id, origins);
    if (!url) { throw new Error("Invalid web address."); }
    return <Website url={url} preview={origins.has(url.origin) && url.origin !== window.location.origin}/>;
  });
  const removeProvider = workbench.registerProvider(webProvider(origins));
  return () => { removeProvider(); removeView(); };
}
