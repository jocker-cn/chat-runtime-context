import { createSkillSource, editSkillBody, editSkillFrontmatter, parseSkillDocument } from "../adapters/skillDocument";
import { decodeText, encodeText, mediaType, validPackagePath, validateSkillBundle, type SkillBundle } from "../adapters/skillPackage";
import { AiConfigError } from "../domain/models";

export interface SkillEditorModel { displayName: string; tags: string; bundle: SkillBundle }
export function newSkillEditor(): SkillEditorModel {
  return { displayName: "", tags: "", bundle: { rootDirectory: "my-skill", files: [{ path: "SKILL.md", bytes: encodeText(createSkillSource("my-skill", "", "")) }] } };
}
export function skillEditorView(model: SkillEditorModel, selectedPath: string) {
  const main = model.bundle.files.find((file) => file.path === "SKILL.md");
  const source = main ? decodeText(main.bytes) : "";
  const parsed = parseSkillDocument(source, model.bundle.rootDirectory);
  const selected = model.bundle.files.find((file) => file.path === selectedPath);
  let text: string | undefined;
  if (selected && /^(text\/|application\/(json|yaml))/.test(mediaType(selected.path))) {
    try { text = decodeText(selected.bytes); } catch { /* Invalid text remains an opaque attachment. */ }
  }
  return { source, metadata: parsed.metadata, body: parsed.body, selected, text,
    diagnostics: validateSkillBundle(model.bundle),
    details: { displayName: model.displayName, slug: model.bundle.rootDirectory, summary: parsed.metadata?.description ?? "",
      tags: [...new Set(model.tags.split(/[,，]/).map((value) => value.trim()).filter(Boolean))] } };
}
export function updateSkillFile(model: SkillEditorModel, path: string, text: string): SkillEditorModel {
  return { ...model, bundle: { ...model.bundle, files: model.bundle.files.map((file) => file.path === path ? { ...file, bytes: encodeText(text) } : file) } };
}
export function updateSkillField(model: SkillEditorModel, key: string, value: string): SkillEditorModel {
  const source = skillEditorView(model, "SKILL.md").source;
  const next = updateSkillFile(model, "SKILL.md", key === "body" ? editSkillBody(source, value) : editSkillFrontmatter(source, { [key]: value }));
  return key === "name" ? { ...next, bundle: { ...next.bundle, rootDirectory: value } } : next;
}
export function addSkillFile(model: SkillEditorModel, path: string, bytes: Uint8Array = encodeText("")): SkillEditorModel {
  if (!validPackagePath(path) || model.bundle.files.some((file) => file.path.normalize("NFC").toLowerCase() === path.normalize("NFC").toLowerCase())) { throw new AiConfigError("validation", "The file path is unsafe or already exists."); }
  return { ...model, bundle: { ...model.bundle, files: [...model.bundle.files, { path, bytes }] } };
}
export function removeSkillFile(model: SkillEditorModel, path: string): SkillEditorModel {
  if (path === "SKILL.md") { throw new AiConfigError("validation", "SKILL.md cannot be deleted."); }
  return { ...model, bundle: { ...model.bundle, files: model.bundle.files.filter((file) => file.path !== path) } };
}

/** Display names stay human-readable. A custom directory can still be set in advanced settings. */
export function skillSlug(name: string) {
  const normalized = name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  return Array.from(normalized).slice(0, 64).join("").replace(/-$/, "") || "my-skill";
}

export function referenceLink(path: string) {
  const label = path.split("/").at(-1)!.replace(/\.(md|txt)$/i, "").replace(/[\[\]]/g, "");
  const href = path.split("/").map((part) => encodeURIComponent(part).replace(/\(/g, "%28").replace(/\)/g, "%29")).join("/");
  return `[${label}](${href})`;
}

export function attachReference(model: SkillEditorModel, path: string, bytes: Uint8Array) {
  const next = addSkillFile(model, path, bytes);
  const body = skillEditorView(next, "SKILL.md").body;
  const link = referenceLink(path);
  return body.includes(link) ? next : updateSkillField(next, "body", [body.trimEnd(), link].filter(Boolean).join("\n\n"));
}
