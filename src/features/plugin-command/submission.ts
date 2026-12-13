import { CommandCatalog, createReference, isJson, type RegisteredCommand } from "./catalog";
import {
  commandKey, createId, type CommandDraft, type CommandSubmission, type DraftView, type Prepared, type SubmissionPart,
} from "./contract";

export class SubmissionError extends Error {
  constructor(message: string, readonly refId?: string) { super(message); }
}

export function validateDraft(catalog: CommandCatalog, draft: CommandDraft) {
  const entries = new Map<string, RegisteredCommand>();
  const groups = new Set<string>();
  for (const part of draft) {
    if (part.kind === "text") continue;
    try {
      if (!part.refId || entries.has(part.refId)) throw new Error("引用 ID 无效或重复，请移除后重新选择。");
      const entry = catalog.require(part);
      createReference(entry, part.refId, part);
      const group = entry.command.select !== "action" && entry.command.exclusiveGroup;
      if (group && groups.has(group)) throw new Error("同组命令只能保留一个，请移除其中一个。");
      if (group) groups.add(group);
      entries.set(part.refId, entry);
    } catch (error) {
      throw new SubmissionError(`「${part.label}」${error instanceof Error ? error.message : "引用无效。"}`, part.refId);
    }
  }
  return entries;
}

function checkResult(result: Prepared) {
  if (result?.kind === "error") throw new Error(result.message);
  if (result?.kind === "text" && typeof result.text === "string" && result.text.trim()) {
    return { kind: "text" as const, text: result.text };
  }
  if (result?.kind === "intent" && result.args && typeof result.args === "object"
    && !Array.isArray(result.args) && isJson(result.args)) {
    return { kind: "intent" as const, args: structuredClone(result.args) };
  }
  throw new Error("发送处理返回了无效参数。");
}

/** Validate the entire snapshot before calling even the first plugin. Only the host may commit it. */
export async function prepareSubmission(
  catalog: CommandCatalog, snapshot: CommandDraft, signal: AbortSignal, submissionId = createId(),
): Promise<CommandSubmission> {
  signal.throwIfAborted();
  const draft = structuredClone(snapshot);
  const entries = validateDraft(catalog, draft);
  if (!draft.some((part) => part.kind === "text" ? part.text.trim() : entries.get(part.refId)?.binding.formatText)) {
    throw new SubmissionError("请补充要发送的问题。");
  }
  const view: DraftView = Object.freeze(draft.map((part) => Object.freeze(part.kind === "text" ? part : {
    kind: "ref" as const, refId: part.refId, label: part.label,
  })));
  const parts: SubmissionPart[] = [];
  let text = "";
  const append = (value: string) => {
    text += value;
    const last = parts.at(-1);
    if (last?.kind === "text") last.text += value;
    else parts.push({ kind: "text", text: value });
  };
  for (const part of draft) {
    if (part.kind === "text") { append(part.text); continue; }
    const entry = entries.get(part.refId)!;
    const { command, binding } = entry;
    const target = { ...commandKey(entry), refId: part.refId };
    try {
      if (catalog.require(part) !== entry || command.select === "action") throw new Error("命令已变化，请重新选择。");
      if (command.submit === "text") { append(binding.formatText?.(part.value) ?? part.label); continue; }
      if (command.submit === "reference") {
        parts.push({ kind: "reference", ...target });
      } else {
        const result = checkResult(await binding.prepareSubmit!({
          refId: part.refId, value: structuredClone(part.value), signal,
          ...(catalog.canReadDraft(entry) ? { draft: view } : {}),
        }));
        signal.throwIfAborted();
        if (result.kind === "text") { append(result.text); continue; }
        parts.push({ ...target, ...result });
      }
      text += `[${part.label}]`;
    } catch (error) {
      signal.throwIfAborted();
      throw new SubmissionError(`「${part.label}」${error instanceof Error ? error.message : "发送准备失败。"}`, part.refId);
    }
  }
  signal.throwIfAborted();
  for (const [refId, entry] of entries) {
    if (catalog.find(entry) !== entry) throw new SubmissionError(`「${entry.command.name}」已变更，请重新选择。`, refId);
  }
  return { submissionId, text: text.trim(), parts };
}
