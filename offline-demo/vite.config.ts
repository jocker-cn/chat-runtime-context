import { englishLabels } from "./english.ts";
import { bilingualLabels } from "./bilingual.ts";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import type { Plugin } from "vite";

// Inline the separate chart worker as well so Workbench runs from a file URL.
const portableWorker: Plugin = {
  name: "offline-chart-worker",
  apply: "build",
  enforce: "post",
  generateBundle(_, bundle) {
    const worker = Object.values(bundle).find(item => /^chart\.worker-.*\.js$/.test(item.fileName));
    const entry = Object.values(bundle).find(item => item.type === "chunk" && item.isEntry);
    if (!worker || entry?.type !== "chunk" || !entry.code.includes(worker.fileName)) {
      this.error("The chart worker could not be included in the offline demo.");
    }
    const script = worker.type === "chunk" ? worker.code : worker.source;
    const url = "data:text/javascript;base64," + Buffer.from(script).toString("base64");
    entry.code = entry.code.replaceAll(worker.fileName, url);
    delete bundle[worker.fileName];
  },
  transformIndexHtml: () => [{ tag: "meta", injectTo: "head-prepend",
    attrs: { "http-equiv": "Content-Security-Policy", content: "connect-src 'none'; worker-src data: blob:; script-src 'unsafe-inline'" } }],
};

export default defineConfig(({ mode }) => ({
  base: "./",
  build: { outDir: mode === "english" ? "dist-en" : "dist" },
  plugins: [mode === "english" ? englishLabels() : bilingualLabels(), react(), portableWorker, viteSingleFile()],
  resolve: { alias: { "./ApiRequestAction": fileURLToPath(new URL("./noRemoteAction.ts", import.meta.url)) } },
  server: { host: "127.0.0.1", port: 5175 },
  preview: { host: "127.0.0.1", port: 4175 },
  define: {
    "import.meta.env.VITE_APP_BASE_API": JSON.stringify("/__demo"),
    "import.meta.env.VITE_COPILOT_SSE_URL": JSON.stringify("/__demo/chat"),
    "import.meta.env.VITE_PENDO_PUBLIC_APP_ID": JSON.stringify(""),
    "import.meta.env.VITE_PENDO_ENABLED": JSON.stringify("false"),
  },
}));
