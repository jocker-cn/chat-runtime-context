import type { PluginBindings, PluginManifest } from "../../plugin-command";
import { stockList } from "./StockList";
import { StockScreener } from "./StockScreener";

/** Installed by the host. Both commands resolve entirely to message text before transport. */
export const stockCommands = {
  manifest: {
    id: "stocks", revision: 1, name: "股票工具", icon: "股",
    resources: {
      screener: { type: "local", target: "stock-screener" },
      list: { type: "local", target: "stock-list" },
    },
    commands: [
      {
        id: "screener", name: "Stock Screener", aliases: ["选股", "条件选股", "问财", "stock-screener", "stockscreener"],
        description: "按条件生成选股问句", select: "picker", submit: "text", resource: "screener", icon: "筛",
      },
      {
        id: "list", name: "Stock list", aliases: ["股票列表", "A股", "stock-list", "stocklist"],
        description: "搜索并插入股票引用", select: "picker", submit: "text", resource: "list", editable: true,
      },
    ],
  },
  bindings: {
    screener: { Picker: StockScreener, pickerSize: "wide" },
    list: stockList,
  },
} satisfies { manifest: PluginManifest; bindings: PluginBindings };
