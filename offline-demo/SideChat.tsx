import { useEffect, useMemo, useRef, useState } from "react";
import { ChatRuntimeView, createChatExtensionStore, type FrameCardProps } from "../src/core";
import { demoRenderer, type DemoChatExtensions } from "../src/chat/demo/demoRenderer";
import { getDemoMessageText, type DemoMessage } from "../src/chat/demo/demoMessage";
import { createExtensionPocRuntime, type ExtensionPocRuntimeController } from "../src/chat/demo/extension-poc/extensionPocRuntime";
import { FilePreview, useFilePreview, VoiceButton } from "../src/chat/demo/extension-poc/ComposerExtras";
import { ModelControls } from "../src/chat/demo/extension-poc/ModelControls";
import { compactMode } from "../src/chat/demo/extension-poc/plugins/compact";
import { pocResources } from "../src/chat/demo/extension-poc/plugins/resources";
import { getPluginWorkspace, usePluginCatalog } from "../src/features/plugin-management";
import { CommandComposer, CommandMessageContent, PluginStatusBar, toCommandRequest,
  type ComposerApi, type CommandComposerProps } from "../src/features/plugin-command";
import { stockCommands } from "../src/features/stocks/commands";
import { Icon } from "../src/features/workbench/Icon";
import type { WorkbenchStore, WorkbenchViewProps } from "../src/features/workbench";
import chat from "../src/chat/demo/extension-poc/ExtensionPocPage.module.css";
import styles from "./SideChat.module.css";

// A tab owns the runtime. Hiding the tab keeps its draft and stream, closing it disposes both.
export function registerSideChat(store: WorkbenchStore) {
  const target = { type: "side-chat", id: "conversation" };
  const entry = { title: "Side chat 侧聊", icon: "chat" as const, target };
  store.registerView("side-chat", SideChat);
  store.registerProvider({
    type: target.type, views: ["side-chat"], shortcuts: [entry], canOpen: item => item.id === target.id,
    resolve(_, signal) {
      const threadId = `side-${crypto.randomUUID()}`;
      const controller = createExtensionPocRuntime({ threadId, sseUrl: import.meta.env.VITE_COPILOT_SSE_URL });
      controller.setSecondaryAgentEnabled(false);
      signal.addEventListener("abort", () => { void controller.dispose(); }, { once: true });
      return { title: entry.title, icon: entry.icon, view: "side-chat", output: controller };
    },
  });
}

function renderInput(props: FrameCardProps<DemoMessage>) {
  const Card = demoRenderer.getCard(props.message, props.context);
  return <Card {...props}/>;
}

function SideChat({ output, active }: WorkbenchViewProps) {
  const controller = output as ExtensionPocRuntimeController;
  const composer = useRef<ComposerApi>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const files = useFilePreview();
  const internal = useMemo(() => [files.plugin, compactMode(setCompact), stockCommands], [files.plugin]);
  const catalog = usePluginCatalog(getPluginWorkspace(pocResources), internal);
  const extensions = useMemo<DemoChatExtensions>(() => Object.assign(createChatExtensionStore(), {
    showApiRequest: false, allowMessageEditing: true,
    readMessageText: controller.readText,
    renderUserContent: (message: DemoMessage) => <CommandMessageContent catalog={catalog}
      draft={message.commandDraft} text={getDemoMessageText(message)}/>,
    editCommandDraft: (message: DemoMessage) => {
      if (!message.commandDraft || !composer.current) { return; }
      if (composer.current.getDraft().length && !window.confirm("替换当前草稿？")) { return; }
      composer.current.restoreDraft(message.commandDraft);
    },
  }), [catalog, controller]);

  useEffect(() => {
    const area = viewport.current;
    if (!area || !active) { return; }
    const frame = requestAnimationFrame(() => composer.current?.focus());
    const observer = new ResizeObserver(() => { if (follow) { area.scrollTop = area.scrollHeight; } });
    let follow = true;
    const track = () => { follow = area.scrollHeight - area.clientHeight - area.scrollTop < 48; };
    area.addEventListener("scroll", track);
    if (area.firstElementChild) { observer.observe(area.firstElementChild); }
    return () => { cancelAnimationFrame(frame); area.removeEventListener("scroll", track); observer.disconnect(); };
  }, [active]);

  const send: CommandComposerProps["onSend"] = (submission, draft) => {
    controller.queue.enqueue({ text: submission.text, command: toCommandRequest(catalog, submission),
      commandDraft: draft.some(p => p.kind === "ref") ? draft : undefined });
    files.clear();
    if (viewport.current) { viewport.current.scrollTop = viewport.current.scrollHeight; }
  };

  return <section className={`${chat.chatColumn} ${styles.side}`} data-compact={compact} aria-label="Side conversation">
    <div className={styles.viewport} ref={viewport}>
      <ChatRuntimeView runtime={controller.runtime} renderer={demoRenderer} extensions={extensions}
        renderInput={renderInput} classNames={{ root: chat.runtime, branch: chat.branch }}
        empty={<div className={styles.intro}>
          <Icon name="chat" size={34}/><h2>Side chat</h2>
          <p>在这里继续追问，不会打断主对话。</p>
        </div>} loadingIndicator={<p role="status">正在生成回复…</p>}/>
    </div>
    <div className={styles.composer}>
      <input type="file" hidden multiple aria-label="Choose local files" {...files.inputProps}/>
      <CommandComposer ref={composer} catalog={catalog} onSend={send} slots={{
        editorTop: <><FilePreview items={files.items} onRemove={files.remove}/><PluginStatusBar/></>,
        toolbarEnd: <><ModelControls/><VoiceButton/></>,
      }}/>
    </div>
  </section>;
}
