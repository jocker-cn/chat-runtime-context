import { AiConfigError, newEtag, newId, type AgentSpec, type BlobWrite, type PublishedRef, type DefinitionRecord, type DefinitionSpec, type Scope, type ValidationIssue } from "../domain/models";
import { validateDefinitionSpec } from "../domain/validation";
import type { AiDefinitionRepository } from "../data/repository";
import { encodeText, readSkillBundle, sha256, validateSkillBundle } from "../adapters/skillPackage";
import { machineNamePattern } from "../adapters/skillDocument";

export interface DefinitionDetails { displayName: string; slug: string; summary: string; tags: string[] }

function validateDetails(details: DefinitionDetails) {
  if (!details.displayName.trim() || details.displayName.length > 200) {
    throw new AiConfigError("validation", "Enter a display name of 1–200 characters.");
  }
  if (!machineNamePattern.test(details.slug) || Array.from(details.slug).length > 64) {
    throw new AiConfigError("validation", "Use 1–64 lowercase letters or digits separated by single hyphens.");
  }
}

export class DefinitionService {
  constructor(public readonly repository: AiDefinitionRepository, private readonly scope: Scope = { type: "user", id: "local-user" }) {}
  async save(details: DefinitionDetails, spec: DefinitionSpec, previous?: DefinitionRecord, blobs: BlobWrite[] = []) {
    if (previous?.meta.archivedAt) { throw new AiConfigError("validation", "Archived definitions cannot be edited."); }
    validateDetails(details);
    const issues = validateDefinitionSpec(spec.kind, spec);
    if (issues.length) { throw new AiConfigError("validation", "Invalid configuration structure.", issues); }
    const record = this.nextDraft(details, spec, previous);
    await this.repository.commit(record, previous?.meta.etag ?? null, blobs);
    return record;
  }

  private nextDraft(details: DefinitionDetails, spec: DefinitionSpec, previous?: DefinitionRecord): DefinitionRecord {
    const time = new Date().toISOString();
    const etag = newEtag();
    const fields = { ...details, displayName: details.displayName.trim(), updatedAt: time, etag };
    return {
      format: "chat-runtime.ai-definition", schemaVersion: 1,
      meta: previous ? { ...previous.meta, ...fields } : {
        id: newId(), kind: spec.kind, scope: this.scope, ownerId: this.scope.id, createdAt: time, ...fields,
      },
      availability: previous?.availability ?? { enabled: true },
      draft: { basedOnRevision: previous?.draft.basedOnRevision, spec, etag, updatedAt: time },
      revisions: previous?.revisions ?? [],
    };
  }

  async validate(record: DefinitionRecord): Promise<ValidationIssue[]> {
    const { spec } = record.draft;
    const issues = validateDefinitionSpec(record.meta.kind, spec);
    if (issues.length) { return issues; }
    if (spec.kind === "skill") {
      const bundle = await readSkillBundle(spec, this.repository.getBlob);
      issues.push(...validateSkillBundle(bundle));
      if (record.meta.slug !== bundle.rootDirectory) {
        issues.push({ severity: "error", code: "slug_directory", path: "/meta/slug", message: "The Skill name must match the package root directory." });
      }
    }
    if (spec.kind === "agent") { await this.validateDependencies(spec, issues); }
    return issues;
  }

  private async available(ref: PublishedRef, kind: string) {
    try {
      const target = await this.repository.get(ref.id);
      return target.meta.kind === kind && !target.meta.archivedAt && target.availability.enabled &&
        target.revisions.some((item) => item.revision === ref.revision);
    } catch {
      return false;
    }
  }

  private async validateDependencies(spec: AgentSpec, issues: ValidationIssue[]) {
    const bindings = [
      ...spec.skills.map(({ skill }) => ({ ref: skill, kind: "skill" })),
      ...spec.mcp.map(({ connection }) => ({ ref: connection, kind: "mcp" })),
    ];
    for (const { ref, kind } of bindings) {
      if (await this.available(ref, kind)) { continue; }
      issues.push({
        severity: "error", code: "dependency_unavailable", path: ref.id,
        message: "The dependency is missing, unpublished, disabled or archived.",
      });
    }
  }

  async publish(record: DefinitionRecord) {
    if (record.meta.archivedAt) { throw new AiConfigError("validation", "Archived definitions cannot be published."); }
    const issues = await this.validate(record);
    if (issues.some((issue) => issue.severity === "error")) { throw new AiConfigError("validation", "Fix validation errors before publishing.", issues); }
    const next = await publishedRecord(record);
    await this.repository.commit(next, record.meta.etag);
    return next;
  }

  async setEnabled(record: DefinitionRecord, enabled: boolean) {
    const next = { ...record, meta: { ...record.meta, etag: newEtag(), updatedAt: new Date().toISOString() }, availability: { enabled } };
    await this.repository.commit(next, record.meta.etag);
    return next;
  }
  async archive(record: DefinitionRecord) {
    const next = { ...record, meta: { ...record.meta, etag: newEtag(), archivedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, availability: { enabled: false } };
    await this.repository.commit(next, record.meta.etag);
    return next;
  }
}

async function publishedRecord(record: DefinitionRecord): Promise<DefinitionRecord> {
  const revision = (record.revisions.at(-1)?.revision ?? 0) + 1;
  const now = new Date().toISOString();
  const etag = newEtag();
  const contentDigest = `sha256:${await sha256(encodeText(canonicalJson(record.draft.spec)))}`;
  return {
    ...record,
    meta: { ...record.meta, publishedRevision: revision, updatedAt: now, etag },
    draft: { ...record.draft, basedOnRevision: revision, etag, updatedAt: now },
    revisions: [...record.revisions, {
      revision, schemaVersion: 1, spec: structuredClone(record.draft.spec), contentDigest,
      publishedAt: now, publishedBy: record.meta.ownerId,
    }],
  };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) { return `[${value.map(canonicalJson).join(",")}]`; }
  if (value !== null && typeof value === "object") {
    const fields = Object.entries(value)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
    return `{${fields.join(",")}}`;
  }
  return JSON.stringify(value);
}
