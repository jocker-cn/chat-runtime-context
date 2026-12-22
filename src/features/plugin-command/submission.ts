import { CommandCatalog, createReference, isJson, type RegisteredCommand } from "./catalog";
import {
  commandKey, createId, type CommandDraft, type CommandReference, type CommandSubmission, type DraftView, type Prepared, type SubmissionPart,
} from "./contract";

export class SubmissionError extends Error {
  constructor(message: string, readonly refId?: string) { super(message); }
}

function checkInstance(entry: RegisteredCommand, part: CommandReference, instances: Map<RegisteredCommand, string>) {
  if (entry.command.select === "action" || entry.command.instanceMode !== "single") { return; }
  const groupId = entry.binding.pickerInteraction === "live" ? part.live?.groupId : undefined;
  if (instances.has(entry) && (!groupId || instances.get(entry) !== groupId)) {
    throw new Error("Only one instance of this command is allowed. Remove the duplicate.");
  }
  instances.set(entry, groupId ?? "");
}

function resolveReference(catalog: CommandCatalog, part: CommandReference, entries: Map<string, RegisteredCommand>,
  groups: Set<string>, instances: Map<RegisteredCommand, string>) {
  if (!part.refId || entries.has(part.refId)) { throw new Error("Invalid or duplicate reference ID. Remove the reference and select it again."); }
  const entry = catalog.require(part);
  createReference(entry, part.refId, part);
  const group = entry.command.select !== "action" && entry.command.exclusiveGroup;
  if (group && groups.has(group)) { throw new Error("Only one command per group is allowed. Remove the extra command."); }
  if (group) { groups.add(group); }
  checkInstance(entry, part, instances);
  entries.set(part.refId, entry);
}

function referenceError(part: CommandReference, error: unknown, fallback: string) {
  return new SubmissionError(`"${part.label}" ${error instanceof Error ? error.message : fallback}`, part.refId);
}

export function validateDraft(catalog: CommandCatalog, draft: CommandDraft) {
  const entries = new Map<string, RegisteredCommand>();
  const groups = new Set<string>();
  const instances = new Map<RegisteredCommand, string>();
  for (const part of draft) {
    if (part.kind !== "ref") { continue; }
    try {
      resolveReference(catalog, part, entries, groups, instances);
    } catch (error) {
      throw referenceError(part, error, "Invalid reference.");
    }
  }
  return entries;
}

function checkResult(result: Prepared) {
  if (result?.kind === "error") { throw new Error(result.message); }
  if (result?.kind === "text" && typeof result.text === "string" && result.text.trim()) {
    return { kind: "text" as const, text: result.text };
  }
  if (result?.kind === "intent" && result.args && typeof result.args === "object"
    && !Array.isArray(result.args) && isJson(result.args)) {
    return { kind: "intent" as const, args: structuredClone(result.args) };
  }
  throw new Error("The submission handler returned invalid arguments.");
}

type SendDraft = readonly Exclude<CommandDraft[number], { kind: "formatted" }>[];

function draftView(draft: SendDraft): DraftView {
  return Object.freeze(draft.map((part) => Object.freeze(part.kind === "text" ? { kind: "text" as const, text: part.text } : {
    kind: "ref" as const, refId: part.refId, label: part.label,
  })));
}

function assertUnchanged(catalog: CommandCatalog, entries: Map<string, RegisteredCommand>) {
  for (const [refId, entry] of entries) {
    if (catalog.find(entry) !== entry) { throw new SubmissionError(`"${entry.command.name}" has changed. Select it again.`, refId); }
  }
}

class Submission {
  private readonly parts: SubmissionPart[] = [];
  private text = "";

  constructor(private readonly catalog: CommandCatalog, private readonly view: DraftView, private readonly signal: AbortSignal) {}

  private append(value: string) {
    this.text += value;
    const last = this.parts.at(-1);
    if (last?.kind === "text") { last.text += value; }
    else { this.parts.push({ kind: "text", text: value }); }
  }

  private reference(entry: RegisteredCommand, part: CommandReference) {
    const { command, binding } = entry;
    if (this.catalog.require(part) !== entry || command.select === "action") { throw new Error("The command has changed. Select it again."); }
    if (command.submit === "text") { return this.append(binding.formatText?.(part.value) ?? part.label); }
    if (command.submit === "prepare") { return this.prepare(entry, part); }
    this.parts.push({ kind: "reference", ...commandKey(entry), refId: part.refId });
    this.text += `[${part.label}]`;
  }

  private async prepare(entry: RegisteredCommand, part: CommandReference) {
    const result = checkResult(await entry.binding.prepareSubmit!({
      refId: part.refId, value: structuredClone(part.value), signal: this.signal,
      ...(this.catalog.canReadDraft(entry) ? { draft: this.view } : {}),
    }));
    this.signal.throwIfAborted();
    if (result.kind === "text") { return this.append(result.text); }
    this.parts.push({ ...commandKey(entry), refId: part.refId, ...result });
    this.text += `[${part.label}]`;
  }

  async build(draft: SendDraft, entries: Map<string, RegisteredCommand>, submissionId: string) {
    for (const part of draft) {
      if (part.kind === "text") { this.append(part.text); continue; }
      try {
        const pending = this.reference(entries.get(part.refId)!, part);
        if (pending) { await pending; }
      } catch (error) {
        this.signal.throwIfAborted();
        throw referenceError(part, error, "Could not prepare the message.");
      }
    }
    this.signal.throwIfAborted();
    assertUnchanged(this.catalog, entries);
    return { submissionId, text: this.text.trim(), parts: this.parts };
  }
}

/** Validate the entire snapshot before calling even the first plugin. Only the host may commit it. */
export async function prepareSubmission(
  catalog: CommandCatalog, snapshot: CommandDraft, signal: AbortSignal, submissionId = createId(),
): Promise<CommandSubmission> {
  signal.throwIfAborted();
  const draft: SendDraft = structuredClone(snapshot).map(part => part.kind === "formatted"
    ? { kind: "text", text: catalog.formats.text(part) } : part);
  const entries = validateDraft(catalog, draft);
  if (!draft.some((part) => part.kind === "text" ? part.text.trim() : entries.get(part.refId)?.binding.formatText)) {
    throw new SubmissionError("Enter a question before sending.");
  }
  return new Submission(catalog, draftView(draft), signal).build(draft, entries, submissionId);
}

/** Keep the exact identity validated by the server, including user-published plugins. */
export function toCommandRequest(catalog: CommandCatalog, submission: CommandSubmission) {
  if (!submission.parts.some((part) => part.kind !== "text")) { return undefined; }
  for (const part of submission.parts) {
    if (part.kind !== "text") { catalog.require(part); }
  }
  return { submissionId: submission.submissionId, parts: submission.parts };
}
