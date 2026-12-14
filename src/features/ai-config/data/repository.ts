import { AiConfigError, type BlobWrite, type DefinitionMeta, type DefinitionRecord } from "../domain/models";
import { validateDefinitionRecord } from "../domain/validation";

export interface AiDefinitionRepository {
  list(): Promise<DefinitionMeta[]>;
  get(id: string): Promise<DefinitionRecord>;
  commit(record: DefinitionRecord, expectedEtag: string | null, blobs?: BlobWrite[]): Promise<void>;
  getBlob(id: string): Promise<Uint8Array>;
  close(): void;
}

function checkIdentity(previous: DefinitionRecord, next: DefinitionRecord) {
  if (previous.meta.kind !== next.meta.kind) { throw new AiConfigError("validation", "The definition type cannot be changed."); }
  if (JSON.stringify(previous.meta.scope) !== JSON.stringify(next.meta.scope) || previous.meta.ownerId !== next.meta.ownerId) {
    throw new AiConfigError("validation", "The scope and owner cannot be changed.");
  }
  if (previous.meta.etag === next.meta.etag) { throw new AiConfigError("conflict", "A new ETag is required for every write."); }
}

export function checkCommit(records: DefinitionRecord[], next: DefinitionRecord, expected: string | null) {
  const issues = validateDefinitionRecord(next);
  if (issues.length) { throw new AiConfigError("validation", "Invalid definition record.", issues); }
  const previous = records.find((record) => record.meta.id === next.meta.id);
  if ((previous?.meta.etag ?? null) !== expected) { throw new AiConfigError("conflict", "Another page changed this configuration. Reload before saving."); }
  if (previous) { checkIdentity(previous, next); }
  if (records.some((record) => record.meta.id !== next.meta.id && record.meta.kind === next.meta.kind &&
    record.meta.scope.type === next.meta.scope.type && record.meta.scope.id === next.meta.scope.id && record.meta.slug === next.meta.slug)) {
    throw new AiConfigError("conflict", "A definition with this type and name already exists in this scope.");
  }
  if (previous) { checkRevisions(previous, next); }
}

function checkRevisions(previous: DefinitionRecord, next: DefinitionRecord) {
  const revisions = new Map(next.revisions.map((item) => [item.revision, item]));
  for (const revision of previous.revisions) {
    if (JSON.stringify(revisions.get(revision.revision)) !== JSON.stringify(revision)) {
      throw new AiConfigError("conflict", "Published versions cannot be changed or removed.");
    }
  }
}

export async function validateBlobWrites(writes: BlobWrite[]) {
  for (const write of writes) {
    const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(write.bytes));
    const id = `sha256:${Array.from(new Uint8Array(hash), (value) => value.toString(16).padStart(2, "0")).join("")}`;
    if (write.id !== id) { throw new AiConfigError("validation", "The file content does not match its hash."); }
  }
}

interface MemoryData {
  records: Map<string, DefinitionRecord>;
  blobs: Map<string, Uint8Array>;
}

function readRecord({ records }: MemoryData, id: string) {
  const record = records.get(id);
  if (!record) { throw new AiConfigError("not_found", "Definition not found."); }
  return structuredClone(record);
}

function readBytes({ blobs }: MemoryData, id: string) {
  const bytes = blobs.get(id);
  if (!bytes) { throw new AiConfigError("storage", "File content is missing."); }
  return new Uint8Array(bytes);
}

async function commitMemory({ records, blobs }: MemoryData, record: DefinitionRecord, expected: string | null, writes: BlobWrite[]) {
  await validateBlobWrites(writes);
  checkCommit([...records.values()], record, expected);
  const copy = structuredClone(record);
  for (const file of writes) { blobs.set(file.id, new Uint8Array(file.bytes)); }
  records.set(record.meta.id, copy);
}

export function createMemoryAiRepository(): AiDefinitionRepository {
  const data: MemoryData = { records: new Map(), blobs: new Map() };
  return {
    list: async () => [...data.records.values()].map((record) => structuredClone(record.meta)),
    get: async (id) => readRecord(data, id),
    getBlob: async (id) => readBytes(data, id),
    commit: (record, expected, writes = []) => commitMemory(data, record, expected, writes),
    close() {},
  };
}
