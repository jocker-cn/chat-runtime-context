import { createIndexedDB } from "../../../core/indexedDB";
import { AiConfigError, type BlobWrite, type DefinitionRecord } from "../domain/models";
import { checkCommit, validateBlobWrites, type AiDefinitionRepository } from "./repository";
import { validateDefinitionRecord } from "../domain/validation";

const storageError = (cause: unknown): never => {
  if (cause instanceof AiConfigError) { throw cause; }
  throw new AiConfigError("storage", "Local storage failed. Check browser permissions and available storage. Your edits are still in the editor.");
};
function domainRecord(stored: DefinitionRecord & { identity?: string }): DefinitionRecord {
  const { identity: _identity, ...domain } = stored;
  const issues = validateDefinitionRecord(domain);
  if (issues.length) { throw new AiConfigError("storage", "Unsupported local definition format or version.", issues); }
  return domain;
}
export const aiDatabaseName = "chat-runtime.ai-config.v1";
type AiStores = {
  definitions: { key: string; value: DefinitionRecord & { identity: string }; indexes: { identity: string } };
  blobs: { key: string; value: Uint8Array };
};

function openDatabase(name: string) {
  return createIndexedDB<AiStores>({
    name,
    version: 1,
    upgrade({ database, oldVersion }) {
      if (oldVersion >= 1) { return; }
      const records = database.createObjectStore("definitions", { keyPath: "meta.id" });
      records.createIndex("identity", "identity", { unique: true });
      database.createObjectStore("blobs");
    },
  });
}

type Database = ReturnType<typeof openDatabase>;

async function commit(database: Database, record: DefinitionRecord, expected: string | null, blobs: BlobWrite[]) {
  await validateBlobWrites(blobs);
  await database.transaction(["definitions", "blobs"], "readwrite", async (tx) => {
    const definitions = tx.store("definitions");
    const records = (await definitions.getAll()).map(domainRecord);
    checkCommit(records, record, expected);
    const { scope, kind, slug } = record.meta;
    const identity = JSON.stringify([scope.type, scope.id, kind, slug]);
    await definitions.put({ ...record, identity });
    for (const blob of blobs) {
      await tx.store("blobs").put(new Uint8Array(blob.bytes), blob.id);
    }
  });
}

async function getRecord(database: Database, id: string) {
  const record = await database.get("definitions", id);
  if (!record) { throw new AiConfigError("not_found", "Definition not found."); }
  return domainRecord(record);
}

async function getBlob(database: Database, id: string) {
  const bytes = await database.get("blobs", id);
  if (!(bytes instanceof Uint8Array)) { throw new AiConfigError("storage", "Skill file content not found."); }
  return bytes;
}

export function createIndexedDbAiRepository(name = aiDatabaseName): AiDefinitionRepository {
  const database = openDatabase(name);
  return {
    list: () => database.getAll("definitions")
      .then((records) => records.map((record) => domainRecord(record).meta))
      .catch(storageError),
    get: (id) => getRecord(database, id).catch(storageError),
    commit: (record, expected, blobs = []) => commit(database, record, expected, blobs).catch(storageError),
    getBlob: (id) => getBlob(database, id).catch(storageError),
    close: () => database.close(),
  };
}
