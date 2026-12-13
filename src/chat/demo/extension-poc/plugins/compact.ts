import type { PluginBindings, PluginManifest } from "../../../../features/plugin-command";

const manifest: PluginManifest = {
  id: "chat", revision: 1, name: "聊天", resources: {}, icon: "≡",
  commands: [{ id: "compact", name: "紧凑模式", description: "切换当前对话的显示密度", select: "action" }],
};

export function compactMode(onChange: (compact: boolean) => void) {
  let compact = false;
  const bindings: PluginBindings = {
    compact: {
      run() {
        compact = !compact;
        onChange(compact);
        return compact ? "已开启紧凑模式" : "已关闭紧凑模式";
      },
    },
  };
  return { manifest, bindings };
}
