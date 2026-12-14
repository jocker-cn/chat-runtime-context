import { createContext, useContext } from "react";
import type { LibraryItem } from "./library";
import styles from "./PluginSettings.module.css";

const paths = {
  panel: "M3 4h18v16H3zM14 4v16",
  plus: "M12 5v14M5 12h14",
  check: "m5 12 4 4 10-10",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  refresh: "M3 11a9 9 0 0 1 15.5-5.5l2 2M21 3v5h-5m5 5a9 9 0 0 1-15.5 5.5l-2-2M3 21v-5h5",
  close: "M6 6l12 12M6 18 18 6",
  edit: "m4 16 12-12 4 4L8 20H4v-4ZM14 6l4 4",
  skill: "M12 3 2.5 8l9.5 5 9.5-5L12 3ZM3 12l9 5 9-5M3 16l9 5 9-5",
  plugin: "M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0V8Zm7 10v3",
  service: "M3 5h18v5H3zm0 9h18v5H3zM6 7.5h.2M6 16.5h.2",
  chart: "M4 5v15h16M7 14l4-5 4 3 5-7",
  chat: "M21 11a9 9 0 0 1-13 8l-5 2 1.5-5A9 9 0 1 1 21 11Z",
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor"
    fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}

export type PluginIcons = Readonly<Record<string, "plugin" | "chart" | "service" | "skill">>;
export const SystemPluginIcons = createContext<PluginIcons | undefined>(undefined);

export function ResourceIcon({ item }: { item: LibraryItem }) {
  const icons = useContext(SystemPluginIcons);
  const custom = item.kind === "plugins" && item.system && icons && Object.hasOwn(icons, item.id) ? icons[item.id] : undefined;
  const name = custom ?? (item.kind === "mcp" ? "service" : item.kind === "skills" ? "skill" : "plugin");
  return <span aria-hidden="true" data-icon={name} className={styles.icon}>
    {item.icon && !item.system ? item.icon : <Icon name={name}/>}
  </span>;
}
