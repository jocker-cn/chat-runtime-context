import type { PluginBindings, PluginManifest } from "../../plugin-command";
import { stockList } from "./StockList";
import { StockScreener, StockScreenerIcon } from "./StockScreener";

/** Installed by the host. Both commands resolve entirely to message text before transport. */
export const stockCommands = {
  manifest: {
    id: "stocks", revision: 1, name: "Stocks", icon: "↗",
    resources: {
      screener: { type: "local", target: "stock-screener" },
      list: { type: "local", target: "stock-list" },
    },
    commands: [
      {
        id: "screener", name: "Stock Screener", aliases: ["股票工具", "选股", "条件选股", "问财", "stock-screener", "stockscreener"],
        description: "Build a stock screening prompt", select: "picker", submit: "text", resource: "screener", icon: "≡",
      },
      {
        id: "list", name: "Stock list", aliases: ["股票工具", "股票列表", "A股", "stock-list", "stocklist"],
        description: "Find and insert stocks", select: "picker", submit: "text", resource: "list", editable: true,
      },
    ],
  },
  bindings: {
    screener: {
      MenuIcon: StockScreenerIcon,
      Picker: StockScreener,
      pickerPresentation: { mode: "dialog", width: "min(90vw, 72rem)" },
    },
    list: stockList,
  },
} satisfies { manifest: PluginManifest; bindings: PluginBindings };
