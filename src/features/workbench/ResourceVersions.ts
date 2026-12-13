import type { WorkbenchTarget } from "./contract";

export function targetKey({ type, id, revision }: WorkbenchTarget) {
  return JSON.stringify([type, id, revision]);
}

interface Version<T> {
  target: WorkbenchTarget;
  signature: string;
  data: T;
}

/** One adapter scope. The host chooses the logical identity and supplies immutable snapshots. */
export class ResourceVersions<T extends { type: string }> {
  private identities = new Map<string, string>();
  private records = new Map<string, Version<T>[]>();

  capture(identity: string, signature: string, data: T): WorkbenchTarget {
    const key = JSON.stringify([data.type, identity]);
    const id = this.identities.get(key) ?? String(this.identities.size + 1);
    const versions = this.records.get(id) ?? [];
    const previous = versions.find((item) => item.signature === signature);
    if (previous) { return previous.target; }
    const target = { type: data.type, id, revision: String(versions.length + 1) };
    versions.push({ target, signature, data });
    this.identities.set(key, id);
    this.records.set(id, versions);
    return target;
  }

  lookup(target: WorkbenchTarget) {
    const version = this.records.get(target.id)?.[Number(target.revision) - 1];
    if (version && version.target.revision === target.revision && version.target.type === target.type) {
      return version.data;
    }
  }

  *latest() {
    for (const versions of this.records.values()) {
      yield versions[versions.length - 1]!;
    }
  }
}
