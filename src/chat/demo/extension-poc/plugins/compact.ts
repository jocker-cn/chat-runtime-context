import type { PluginBindings, PluginManifest } from "../../../../features/plugin-command";

const manifest: PluginManifest = {
  id: "chat", revision: 1, name: "Chat", resources: {}, icon: "≡",
  commands: [{ id: "compact", name: "Compact mode", aliases: ["紧凑模式", "聊天"],
    description: "Toggle compact spacing in this chat", select: "action" }],
};

export function compactMode(onChange: (compact: boolean) => void) {
  let compact = false;
  const bindings: PluginBindings = {
    compact: {
      run() {
        compact = !compact;
        onChange(compact);
        return compact ? "Compact mode on" : "Compact mode off";
      },
    },
  };
  return { manifest, bindings };
}
