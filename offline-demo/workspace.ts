import type { DemoMessage } from "../src/chat/demo/demoMessage";
import type { PluginManifest } from "../src/features/plugin-command";
import type { McpDraft } from "../src/features/plugin-management/plugins/mcp";
import type { Kind } from "../src/features/plugin-management/settings/pluginWorkspace";
import { seedHistory } from "./history";
import { seedResources, service, skillHead, tools, type SkillPackage } from "./resources";

type Directory = ReturnType<typeof seedResources>;
type Entry = Directory[Kind][number];
type Sessions = ReturnType<typeof seedHistory>;
const missing = () => Response.json({ message: "Demo item not found." }, { status: 404 });
const conflict = () => Response.json({ message: "The version has changed. Refresh and try again." }, { status: 409 });
const ok = () => new Response(null, { status: 204 });
const target = (entry: Entry) => "manifest" in entry ? entry.manifest : entry;
const summary = ({ id, title }: Sessions[number]) => ({ id, title });

async function updateSession(sessions: Sessions, index: number, field: string, request: Request) {
  const session = sessions[index];
  if (field === "title") {
    session.title = (await request.json()).title;
    return ok();
  }
  if (field !== "messages") { return missing(); }
  const body: { revision: number; messages: DemoMessage[] } = await request.json();
  if (body.revision !== session.revision) { return conflict(); }
  session.messages = body.messages;
  session.revision++;
  sessions.splice(sessions.indexOf(session), 1);
  sessions.unshift(session);
  return Response.json({ revision: session.revision });
}

function chat(sessions: Sessions, id: string, field: string, request: Request) {
  if (!id && request.method === "POST") {
    const session = { id: crypto.randomUUID(), title: "新对话", revision: 0, messages: [] };
    sessions.unshift(session);
    return Response.json(summary(session));
  }
  if (!id) { return Response.json(sessions.map(summary)); }
  const index = sessions.findIndex(item => item.id === id);
  if (index < 0) { return missing(); }
  if (request.method === "PUT") { return updateSession(sessions, index, field, request); }
  const { revision, messages } = sessions[index];
  return Response.json(field === "messages" ? { revision, messages } : summary(sessions[index]));
}

function publish(store: Directory, kind: Kind, draft: PluginManifest | SkillPackage | McpDraft) {
  const { id, revision } = draft;
  const entries: Entry[] = store[kind];
  const index = entries.findIndex(item => target(item).id === id);
  const current = entries[index];
  if ((current ? target(current).revision : 0) !== revision) { return conflict(); }
  const next = { ...draft, revision: revision + 1 };
  const head = "commands" in next ? { manifest: next, system: false, enabled: true }
    : "files" in next ? skillHead(next) : service({ ...next, revision });
  if ("files" in next) { store.versions.set(`${id}/${next.revision}`, next); }
  if (current) { entries.splice(index, 1); }
  entries.unshift(head);
  return Response.json(head);
}

async function resources(store: Directory, kind: Kind, id: string, request: Request, url: URL) {
  if (request.method === "POST") { return publish(store, kind, await request.json()); }
  const update: { revision: number; enabled: boolean } | undefined = request.method === "PUT" ? await request.json() : undefined;
  const entries = store[kind];
  const item = entries.find(entry => target(entry).id === id);
  if (!item) { return missing(); }
  if ((update?.revision ?? Number(url.searchParams.get("revision"))) !== target(item).revision) { return conflict(); }
  if (update) { item.enabled = update.enabled; return ok(); }
  if (request.method === "DELETE") {
    entries.splice(entries.findIndex(entry => entry === item), 1);
    return ok();
  }
  return "tools" in item && item.enabled ? Response.json(item.tools) : missing();
}

export function createWorkspace() {
  const store = seedResources();
  const sessions = seedHistory();
  const { plugins, skills, mcp, versions } = store;
  async function handle(request: Request, url: URL, path: string) {
    const [kind, id, field, revision] = path.split("/").map(decodeURIComponent);
    if (kind === "catalog") { return Response.json({ plugins, skills, mcp }); }
    if (kind === "sessions") { return chat(sessions, id, field, request); }
    if (kind === "mcp" && id === "test" && request.method === "POST") {
      const { url: endpoint } = await request.json();
      return Response.json(mcp.find(item => item.url === endpoint)?.tools ?? tools);
    }
    if (kind === "skills" && field === "versions") {
      const item = versions.get(`${id}/${revision}`);
      return item ? Response.json(item) : missing();
    }
    if (kind === "plugins" || kind === "skills" || kind === "mcp") { return resources(store, kind, id, request, url); }
    return missing();
  }
  return { handle, store };
}
