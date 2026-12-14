import { LineCounter, isAlias, parseDocument, visit } from "yaml";
import type { ValidationIssue } from "../domain/models";

export interface SkillMetadata {
  name: string; description: string; license?: string; compatibility?: string;
  metadata?: Record<string, string>; allowedTools?: string;
}
export interface ParsedSkill { metadata?: SkillMetadata; body: string; issues: ValidationIssue[] }
export const machineNamePattern = /^(?!.*[\p{Lu}\p{Lt}])[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u;
function split(source: string) {
  const match = source.match(/^(?:\uFEFF)?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  return match ? { yaml: match[1], body: source.slice(match[0].length), prefix: match[0] } : undefined;
}

type Report = (code: string, message: string, line?: number, severity?: "error" | "warning") => void;

function parseYaml(yaml: string, add: Report) {
  const counter = new LineCounter();
  const doc = parseDocument(yaml, { lineCounter: counter, uniqueKeys: true, stringKeys: true, strict: true, logLevel: "silent" });
  for (const error of doc.errors) add("yaml_invalid", error.message, counter.linePos(error.pos[0]).line + 1);
  visit(doc, (_key, node) => {
    if (isAlias(node)) { add("yaml_alias", "YAML aliases are unsupported. Replace each alias with its value.", node.range ? counter.linePos(node.range[0]).line + 1 : undefined); }
    if (node && typeof node === "object" && "tag" in node && typeof node.tag === "string" && !["tag:yaml.org,2002:str", "tag:yaml.org,2002:map", "tag:yaml.org,2002:seq"].includes(node.tag)) { add("yaml_tag", "Custom and non-text YAML tags are unsupported."); }
  });
  for (const warning of doc.warnings) add("yaml_warning", warning.message, undefined, "warning");
  return doc;
}

function validateMetadata(data: Record<string, unknown>, rootDirectory: string | undefined, add: Report) {
  if (typeof data.name !== "string" || !machineNamePattern.test(data.name) || Array.from(data.name).length > 64) { add("name_invalid", "Use 1–64 lowercase letters or digits separated by single hyphens.", 2); }
  if (rootDirectory && data.name !== rootDirectory) { add("name_directory", "The name must match the Skill root directory.", 2); }
  if (typeof data.description !== "string" || !data.description.trim() || Array.from(data.description).length > 1024) { add("description_invalid", "Enter a description of 1–1,024 characters."); }
  for (const key of ["license", "compatibility", "allowed-tools"]) if (data[key] !== undefined && (typeof data[key] !== "string" || !(data[key] as string).trim())) { add("field_type", `${key} must be a non-empty string.`); }
  if (typeof data.compatibility === "string" && Array.from(data.compatibility).length > 500) { add("compatibility_length", "Compatibility cannot exceed 500 characters."); }
  if (data.metadata !== undefined && (!data.metadata || typeof data.metadata !== "object" || Array.isArray(data.metadata) || Object.values(data.metadata).some((item) => typeof item !== "string"))) { add("metadata_type", "Metadata must be an object with string keys and values."); }
  const known = ["name", "description", "license", "compatibility", "metadata", "allowed-tools"];
  for (const key of Object.keys(data)) if (!known.includes(key)) { add("unsupported_field", `Unsupported field "${key}" was preserved. Remove it before publishing.`); }
  if (data["allowed-tools"] !== undefined) { add("experimental_tools", "The allowed-tools field is preserved. It neither grants access nor runs tools.", undefined, "warning"); }
}

function metadata(data: Record<string, unknown>): SkillMetadata | undefined {
  return typeof data.name === "string" && typeof data.description === "string" ? {
    name: data.name, description: data.description, license: data.license as string | undefined,
    compatibility: data.compatibility as string | undefined, metadata: data.metadata as Record<string, string> | undefined,
    allowedTools: data["allowed-tools"] as string | undefined,
  } : undefined;
}

function readYaml(doc: ReturnType<typeof parseYaml>, add: Report) {
  let raw: unknown;
  try { raw = doc.toJS({ maxAliasCount: 0 }); } catch { add("yaml_invalid", "Could not parse YAML."); }
  return raw;
}

export function parseSkillDocument(source: string, rootDirectory?: string): ParsedSkill {
  const issues: ValidationIssue[] = [];
  const add = (code: string, message: string, line?: number, severity: "error" | "warning" = "error") =>
    issues.push({ severity, code, message, path: "SKILL.md", line });
  const parts = split(source);
  if (!parts) { return { body: source, issues: [{ severity: "error", code: "frontmatter_missing", path: "SKILL.md", line: 1, message: "SKILL.md must start with YAML frontmatter enclosed by --- delimiters." }] }; }
  const doc = parseYaml(parts.yaml, add);
  if (issues.some((issue) => issue.severity === "error")) { return { body: parts.body, issues }; }
  const raw = readYaml(doc, add);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) { add("frontmatter_object", "Frontmatter must be a mapping."); return { body: parts.body, issues }; }
  const data = raw as Record<string, unknown>;
  validateMetadata(data, rootDirectory, add);
  if (!parts.body.trim()) { add("instructions_empty", "The document contains no workflow instructions.", undefined, "warning"); }
  return { body: parts.body, issues, metadata: metadata(data) };
}

/** Edits the one source file, preserving comments and fields that the UI does not understand. */
export function editSkillFrontmatter(source: string, patch: Record<string, string | undefined>): string {
  const parts = split(source);
  if (!parts) { throw new Error("Fix the frontmatter before editing the form."); }
  const doc = parseDocument(parts.yaml, { uniqueKeys: true, stringKeys: true, logLevel: "silent" });
  if (doc.errors.length) { throw new Error("Fix the YAML errors before editing the form."); }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === "") { doc.delete(key); } else { doc.set(key, value); }
  }
  return `---\n${doc.toString()}---\n${parts.body}`;
}
export function editSkillBody(source: string, body: string): string {
  const parts = split(source);
  if (!parts) { throw new Error("Fix the frontmatter first."); }
  return parts.prefix + body;
}
export function createSkillSource(name = "my-skill", description = "描述这个 Skill 的用途，以及何时使用。", body = "# 工作流\n\n描述处理步骤、输出要求与注意事项。\n") {
  return editSkillFrontmatter(`---\nname: my-skill\ndescription: skill\n---\n${body}`, { name, description });
}
