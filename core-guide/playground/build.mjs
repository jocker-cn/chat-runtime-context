// From the repository root: node core-guide/playground/build.mjs
// GitHub Pages serves the checked-in bundle directly. Rebuild only after code changes.
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";

const dir = fileURLToPath(new URL(".", import.meta.url));
const output = join(dir, "../site/architecture/example");
const result = await build({
  root: join(dir, "../.."),
  // The downloadable examples use the same relative import as a file in src/.
  plugins: [{
    name: "guide-example-core",
    resolveId(id, importer) {
      if (id === "./core" && importer?.endsWith("/CoreChatExample.tsx")) {
        return join(dir, "core.ts");
      }
    },
  }],
  configFile: false,
  envDir: false,
  publicDir: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    write: false,
    target: "es2022",
    license: { fileName: "THIRD-PARTY-LICENSES.txt" },
    lib: {
      entry: join(dir, "Playground.tsx"),
      name: "CorePlay",
      formats: ["iife"],
      fileName: () => "runtime-demo.js",
    },
  },
});

// The guide has its own scoped styles. Exclude the application's global CSS tokens.
const outputs = [result].flat().flatMap(run => run.output);
for (const name of ["runtime-demo.js", "THIRD-PARTY-LICENSES.txt"]) {
  const file = outputs.find(item => item.fileName === name);
  if (!file) throw new Error("Missing " + name);
  await writeFile(join(output, name), file.type === "chunk" ? file.code : file.source);
}
