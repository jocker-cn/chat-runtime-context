import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../src/core/chat/styles/default.css";
import "../src/styles.css";
import { ExtensionPocLayout } from "../src/chat/demo/extension-poc/ExtensionPocLayout";
import { TaskChats } from "./taskChat";
import { TaskBook } from "./schedule";
import { ScheduleButton } from "./Tasks";
import { registerSideChat } from "./SideChat";
import { createDemoFetch } from "./transport";

// This entry is only loaded by the standalone presentation. The normal app never imports it.
const tasks = new TaskBook();
const chats = new TaskChats();
const weekly = tasks.add({ title: "AI 聊天 UI 架构周报", weekday: 5, time: "09:00" });
const friday = new Date(weekly.next);
friday.setDate(friday.getDate() - 7);
tasks.change(weekly.id, "run", friday.getTime());
window.fetch = createDemoFetch(window.fetch.bind(window), tasks, chats);
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ExtensionPocLayout defaultSecondaryEnabled={false} registerWorkbench={registerSideChat} allowChatFromHere={false} showApiRequest={false}
      sidebarTools={(collapsed, openSession) => <ScheduleButton book={tasks} collapsed={collapsed} openTask={async task => {
        const { id, reload } = await chats.open(task);
        openSession(id, reload);
      }}/>}/>
  </StrictMode>,
);
