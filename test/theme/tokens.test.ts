import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("neutral workbench theme tokens", () => {
  it("centralizes colors and resolves every semantic token used by workbench components", () => {
    const definitions = readFileSync("src/theme/tokens.css", "utf8");
    const tokens = new Map([...definitions.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2]]));
    // Portable modules can use the theme's exact default if the host omits tokens.css.
    const resolve = (key: string) => tokens.get(key)?.replace(/var\((--[\w-]+)\)/g, (_, name) => tokens.get(name)!);
    for (const path of [
      "src/chat/demo/extension-poc/ExtensionPocPage.module.css",
      "src/chat/demo/extension-poc/ModelControls.module.css",
      "src/features/workbench/Workbench.module.css",
      "src/features/workbench/WorkbenchSplit.module.css",
      "src/features/workbench/Web.module.css",
      "src/features/workbench/Files.module.css",
      "src/features/message-chart/Chart.module.css",
      "src/features/stocks/StockSelector.module.css",
      "src/chat/demo/extension-poc/workbench/SessionViews.module.css",
      "src/features/plugin-command/composer/Composer.module.css",
      "src/features/plugin-management/plugins/Pickers.module.css",
      "src/features/stocks/commands/Stocks.module.css",
      "src/features/plugin-management/settings/PluginSettings.module.css",
      "src/features/ai-config/ui/SkillEditor.module.css",
      "src/core/tools/ToolList.module.css",
      "src/core/tools/ToolMenu.module.css",
      "src/core/tools/ToolPresentation.module.css",
    ]) {
      const css = readFileSync(path, "utf8");
      const portable = path.includes("/plugin-command/") || path.startsWith("src/features/workbench/");
      if (path.startsWith("src/features/workbench/")) {
        expect(css, path).not.toMatch(/--ui-|:root|@import/);
      }
      const style = !portable ? css : css.replace(
        /var\((--(?:ui|workbench)-[\w-]+),\s*((?:[^();]|\([^()]*\))+)\)/g, (_, key, fallback) => {
          const token = key.replace(/^--workbench-/, "--ui-");
          expect(fallback, key).toBe(resolve(token));
          return "var(" + token + ")";
        },
      );
      expect(style, path).not.toMatch(/#[\da-f]{3,8}\b|rgba?\(/i);
      expect(style, path).not.toMatch(/font-(?:size|weight):\s*[.\d]+(?:px|em|\b)/);
      expect(style, path).not.toMatch(/(?:^|[;{}])\s*(?:gap|padding(?:-[a-z]+)?|margin(?:-[a-z]+)?):\s*-?\d+px/m);
      for (const [, name] of style.matchAll(/var\((--[\w-]+)/g)) {
        if (path.includes("/plugin-command/") && name.startsWith("--picker-")) {
          expect(readFileSync("src/features/plugin-command/composer/pickerPosition.ts", "utf8")).toContain(`setProperty("${name}"`);
        } else {
          expect(tokens.has(name), `${path}: ${name}`).toBe(true);
        }
      }
    }
  });
});
