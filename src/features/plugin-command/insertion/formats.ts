import { z } from "zod";
import type { Choice, CommandKey, Json } from "../contract";

const mark = z.object({ type: z.enum(["bold", "italic", "strike", "underline", "code"]) });
const contentSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string().min(1), marks: z.array(mark).optional() }),
  z.object({ type: z.literal("codeBlock"), text: z.string(), language: z.string().regex(/^[\w.+#-]{0,64}$/).optional() }),
]);

export type FormatContent = z.output<typeof contentSchema>;
export interface FormattedPart {
  kind: "formatted";
  format: string;
  version: number;
  content: FormatContent;
}

export interface FormatDefinition<T = Json> {
  id: string;
  version: number;
  toContent(value: T): FormatContent;
  toText(content: FormatContent): string;
}

export type InsertPosition = "cursor" | "trigger" | "start" | "end" | "selection";
export interface InsertRequest {
  at?: InsertPosition;
  format: string;
  value: Json | Choice;
  /** A plain separator outside a reference. */
  suffix?: string;
  /** Required for host-inserted references. Picker references use the active command. */
  key?: CommandKey;
}

export type Insert = (request: InsertRequest) => boolean;

export function defineFormat<T>(definition: FormatDefinition<T>) {
  return definition;
}

function fence(text: string) {
  const longest = text.match(/`+/g)?.reduce((size, run) => Math.max(size, run.length), 0) ?? 0;
  return "`".repeat(longest + 1);
}

const inlineCode = defineFormat<string>({
  id: "inlineCode", version: 1,
  toContent: text => ({ type: "text", text, marks: [{ type: "code" }] }),
  toText({ text }) {
    const delimiter = fence(text);
    const pad = /^`|`$/.test(text) ? " " : "";
    return delimiter + pad + text + pad + delimiter;
  },
});

const codeBlock = defineFormat<{ code: string; language?: string }>({
  id: "codeBlock", version: 1,
  toContent: ({ code, language }) => ({ type: "codeBlock", text: code, language }),
  toText(content) {
    const delimiter = fence(content.text).padEnd(3, "`");
    const language = content.type === "codeBlock" ? content.language : "";
    return [delimiter + (language ?? ""), content.text, delimiter].join("\n");
  },
});

function validateContent(value: FormatContent) {
  const result = contentSchema.safeParse(value);
  if (!result.success) { throw new Error("Invalid formatted content."); }
  const content = result.data;
  content.text = content.text.replace(/\r\n?/g, "\n");
  if (content.type === "text" && content.marks) {
    const types = new Set(content.marks.map(item => item.type));
    if (types.size !== content.marks.length || (types.has("code") && types.size > 1)) {
      throw new Error("Invalid inline formatting.");
    }
  }
  return content;
}

/** One namespace per catalog. Replacing a plugin also replaces its formats atomically. */
export class FormatRegistry {
  private readonly definitions = new Map<string, FormatDefinition>([["codeBlock", codeBlock], ["inlineCode", inlineCode]]);
  private readonly owners = new Map<string, string>();

  replace(owner: string, definitions: readonly FormatDefinition[]) {
    const ids = new Set<string>();
    for (const format of definitions) {
      const taken = this.definitions.has(format.id) && this.owners.get(format.id) !== owner;
      if (taken || ids.has(format.id) || ["reference", "text"].includes(format.id)) {
        throw new Error(`Format "${format.id}" is already registered.`);
      }
      if (typeof format.id !== "string" || !/^[\w.:-]{1,160}$/.test(format.id) || !Number.isSafeInteger(format.version) || format.version < 1
        || typeof format.toContent !== "function" || typeof format.toText !== "function") { throw new Error("Invalid format."); }
      ids.add(format.id);
    }
    this.remove(owner);
    for (const format of definitions) { this.owners.set(format.id, owner); this.definitions.set(format.id, format); }
  }

  remove(owner: string) {
    for (const [id, plugin] of this.owners) {
      if (owner === plugin) { this.owners.delete(id); this.definitions.delete(id); }
    }
  }

  accepts(part: FormattedPart) {
    return this.definitions.get(part.format)?.version === part.version && contentSchema.safeParse(part.content).success;
  }

  create(format: string, value: Json): FormattedPart {
    const definition = this.definitions.get(format);
    if (!definition) { throw new Error("The requested format is unavailable."); }
    const content = validateContent(definition.toContent(structuredClone(value)));
    return { kind: "formatted", format, version: definition.version, content };
  }

  text(part: FormattedPart) {
    const definition = this.definitions.get(part.format);
    if (!definition || part.version !== definition.version) { return part.content.text; }
    const text = definition.toText(validateContent(part.content));
    if (typeof text !== "string") { throw new Error("Expected a text representation."); }
    return text;
  }
}

export const builtinFormats = new FormatRegistry();
