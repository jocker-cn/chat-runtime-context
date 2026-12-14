import type { AiDefinitionRepository } from "../data/repository";
import { AiConfigError, type DefinitionMeta, type DefinitionRecord, type PublishedRef, type SkillSummary } from "../domain/models";
import { parseSkillDocument } from "../adapters/skillDocument";
import { decodeText, prepareSkillBundle, readSkillBundle, sha256, type SkillBundle } from "../adapters/skillPackage";
import { DefinitionService, type DefinitionDetails } from "./definitionService";

export interface SkillWorkspaceSnapshot {
  status: "loading" | "ready" | "error"; definitions: DefinitionMeta[]; published: SkillSummary[]; error?: string;
}

export class SkillWorkspace {
  private snapshot: SkillWorkspaceSnapshot = { status: "loading", definitions: [], published: [] };
  private listeners = new Set<() => void>();
  private starting?: Promise<void>;
  readonly service: DefinitionService;
  constructor(public readonly repository: AiDefinitionRepository) { this.service = new DefinitionService(repository); }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private emit(snapshot: SkillWorkspaceSnapshot) {
    this.snapshot = snapshot;
    for (const listener of this.listeners) { listener(); }
  }

  start() {
    if (this.snapshot.status === "error") { this.starting = undefined; }
    return this.starting ??= this.initialize();
  }
  private async initialize() {
    this.emit({ ...this.snapshot, status: "loading", error: undefined });
    try {
      await this.refresh();
    } catch (error) {
      this.emit({ ...this.snapshot, status: "error", error: error instanceof Error ? error.message : "Could not load Skills." });
    }
  }

  async refresh() {
    const definitions = (await this.repository.list()).filter((item) => item.kind === "skill" && !item.archivedAt);
    const records = await Promise.all(definitions.map((item) => this.repository.get(item.id)));
    const published = records.filter((item) => item.meta.publishedRevision && item.availability.enabled).map((item) => {
      const revision = item.revisions.find((entry) => entry.revision === item.meta.publishedRevision)!;
      // Display labels are separate from immutable execution content; the revision is the actual key.
      return { id: item.meta.id, name: item.meta.displayName, description: item.meta.summary, revision: revision.revision, enabled: true };
    });
    this.emit({ status: "ready", definitions, published });
  }
  async open(id: string) {
    const record = await this.repository.get(id);
    if (record.draft.spec.kind !== "skill") { throw new AiConfigError("validation", "This definition is not a Skill."); }
    return { record, bundle: await readSkillBundle(record.draft.spec, this.repository.getBlob) };
  }
  async save(details: DefinitionDetails, bundle: SkillBundle, previous?: DefinitionRecord) {
    const prepared = await prepareSkillBundle(bundle);
    const record = await this.service.save(details, prepared.spec, previous, prepared.blobs);
    await this.refresh();
    return record;
  }

  async publish(record: DefinitionRecord) {
    const next = await this.service.publish(record);
    await this.refresh();
    return next;
  }

  async publishedSource(ref: PublishedRef) {
    const record = await this.repository.get(ref.id);
    if (!record.availability.enabled || record.meta.archivedAt) { throw new AiConfigError("dependency", "This Skill is disabled or archived."); }
    const revision = record.revisions.find((item) => item.revision === ref.revision);
    if (!revision || revision.spec.kind !== "skill") { throw new AiConfigError("not_found", "Published Skill version not found."); }
    const main = revision.spec.files.find((item) => item.path === "SKILL.md");
    if (!main) { throw new AiConfigError("storage", "The published package is missing SKILL.md."); }
    const bytes = await this.repository.getBlob(main.blobId);
    if (bytes.byteLength !== main.sizeBytes || await sha256(bytes) !== main.sha256) { throw new AiConfigError("storage", "SKILL.md failed the integrity check."); }
    const source = decodeText(bytes);
    return parseSkillDocument(source, revision.spec.rootDirectory).body;
  }
}
