import Ajv from "ajv/dist/2020";
import type { AgentSpec, DefinitionKind, DefinitionRecord, McpSpec, ValidationIssue } from "./models";

const text = { type: "string", minLength: 1, maxLength: 2048 };
const strings = { type: "array", items: text, uniqueItems: true, maxItems: 500 };
const positive = { type: "integer", minimum: 1, maximum: 1_000_000_000 };
const ref = { type: "object", required: ["id", "revision"], additionalProperties: false,
  properties: { id: text, revision: positive } };
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: "object", properties, required, additionalProperties: false });
const dictionary = { type: "object", additionalProperties: { type: "string", maxLength: 4096 }, maxProperties: 100 };
const schema = { type: "object" };
/** Explicit local schema version, not a purported universal Agent/MCP config standard. */
export const definitionSpecSchemas = {
  skill: object({ kind: { const: "skill" }, format: { const: "agent-skills" }, rootDirectory: text,
    entry: { const: "SKILL.md" }, files: { type: "array", maxItems: 200, minItems: 1,
      items: object({ path: text, mediaType: text, sizeBytes: { type: "integer", minimum: 0, maximum: 2 * 1024 * 1024 },
        sha256: { type: "string", pattern: "^[a-f0-9]{64}$" }, blobId: text }) } }),
  agent: object({ kind: { const: "agent" }, instructions: { type: "string", minLength: 1, maxLength: 100_000 }, inputSchema: schema,
    model: object({ profileId: text, temperature: { type: "number", minimum: 0, maximum: 2 }, maxOutputTokens: positive }, ["profileId"]),
    skills: { type: "array", maxItems: 100, items: object({ skill: ref, mode: { enum: ["available", "activate"] }, required: { type: "boolean" } }) },
    mcp: { type: "array", maxItems: 100, items: object({ connection: ref, toolNames: strings, promptNames: strings, resourceUris: strings, required: { type: "boolean" } }) },
    builtInCapabilityIds: strings,
    output: { oneOf: [object({ type: { const: "text" } }), object({ type: { const: "json-schema" }, schema })] },
    execution: object({ maxSteps: positive, maxConcurrentToolCalls: positive, runTimeoutMs: positive }), policyProfileId: text,
  }, ["kind", "instructions", "model", "skills", "mcp", "builtInCapabilityIds", "output", "execution", "policyProfileId"]),
  mcp: object({ kind: { const: "mcp" }, transport: { oneOf: [
    object({ type: { const: "streamable-http" }, url: text, publicHeaders: dictionary }),
    object({ type: { const: "stdio" }, runnerProfileId: text, command: text, args: { ...strings, uniqueItems: false }, publicEnv: dictionary }),
  ] }, auth: { oneOf: [object({ type: { const: "none" } }), object({ type: { const: "oauth" }, requestedScopes: strings }),
    object({ type: { const: "static-secret" }, delivery: { oneOf: [object({ type: { const: "bearer" } }), object({ type: { enum: ["header", "env"] }, name: text })] } })] },
    protocol: { oneOf: [object({ mode: { const: "auto" } }), object({ mode: { const: "require" }, version: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } })] },
    limits: object({ requestTimeoutMs: positive, maxResponseBytes: positive }),
  }),
} as const;

const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });
const validators = Object.fromEntries(Object.entries(definitionSpecSchemas).map(([kind, value]) => [kind, ajv.compile(value)]));
export function validateDefinitionSpec(kind: DefinitionKind, value: unknown): ValidationIssue[] {
  const validate = validators[kind];
  if (!validate(value)) { return (validate.errors ?? []).map((error) => ({ severity: "error", code: "spec_schema",
    path: error.instancePath || "/", message: `${error.instancePath || "/"} ${error.message}` })); }
  const issues: ValidationIssue[] = [];
  const issue = (path: string, message: string) => issues.push({ severity: "error", code: "spec_semantic", path, message });
  if (kind === "mcp") { validateTransport(value as unknown as McpSpec, issue); }
  if (kind === "agent") { validateAgent(value as unknown as AgentSpec, issue); }
  return issues;
}

type Report = (path: string, message: string) => void;

function validateHttpUrl(value: string, issue: Report) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.hash) {
      issue("/transport/url", "Use an HTTPS MCP URL without credentials or a fragment.");
    }
  } catch {
    issue("/transport/url", "Invalid MCP URL.");
  }
}

function validateTransport({ transport, auth }: McpSpec, issue: Report) {
  if (transport.type === "streamable-http") {
    validateHttpUrl(transport.url, issue);
    for (const key of Object.keys(transport.publicHeaders)) {
      if (/authorization|cookie|token|secret|api[-_]?key/i.test(key)) {
        issue("/transport/publicHeaders", "Provide private headers through an authentication binding.");
      }
    }
    if (auth.type === "static-secret" && auth.delivery.type === "env") {
      issue("/auth", "HTTP credentials cannot be supplied through environment variables.");
    }
    return;
  }
  validateStdio(transport, auth, issue);
}

function validateStdio(transport: Extract<McpSpec["transport"], { type: "stdio" }>, auth: McpSpec["auth"], issue: Report) {
  if (/[\r\n]/.test(transport.command)) { issue("/transport/command", "Commands cannot contain line breaks."); }
  for (const key of Object.keys(transport.publicEnv)) {
    if (/token|secret|password|api.?key/i.test(key)) { issue("/transport/publicEnv", "Provide private environment variables through an authentication binding."); }
  }
  if (auth.type === "oauth" || (auth.type === "static-secret" && auth.delivery.type !== "env")) {
    issue("/auth", "Use environment bindings for stdio credentials.");
  }
}

function validateAgent(spec: AgentSpec, issue: Report) {
  if (!spec.instructions.trim()) { issue("/instructions", "Agent instructions cannot be empty."); }
  if (spec.inputSchema) { validateSchema("/inputSchema", spec.inputSchema, issue); }
  if (spec.output.type === "json-schema") { validateSchema("/output/schema", spec.output.schema, issue); }
  const skills = spec.skills.map((item) => item.skill.id);
  const mcp = spec.mcp.map((item) => item.connection.id);
  if (new Set(skills).size !== skills.length) { issue("/skills", "Duplicate capability binding."); }
  if (new Set(mcp).size !== mcp.length) { issue("/mcp", "Duplicate capability binding."); }
}

function validateSchema(path: string, candidate: Record<string, unknown>, issue: Report) {
  if (!boundedJson(candidate)) {
    issue(path, "JSON Schema exceeds 64 KiB, 32 levels or 5,000 nodes.");
    return;
  }
  try {
    new Ajv({ strict: false, validateFormats: false }).compile(candidate);
  } catch {
    issue(path, "Invalid JSON Schema or unresolved external reference.");
  }
}

function boundedJson(value: unknown): boolean {
  let nodes = 0;
  const walk = (item: unknown, depth: number): boolean => {
    if (++nodes > 5000 || depth > 32) { return false; }
    return item === null || typeof item !== "object" || Object.values(item).every((child) => walk(child, depth + 1));
  };
  try { return walk(value, 0) && new TextEncoder().encode(JSON.stringify(value)).length <= 65536; }
  catch { return false; }
}

const specs = { oneOf: Object.values(definitionSpecSchemas) };
const recordValidator = ajv.compile(object({
  format: { const: "chat-runtime.ai-definition" }, schemaVersion: { const: 1 },
  meta: object({
    id: text, kind: { enum: ["agent", "skill", "mcp"] },
    scope: object({ type: { enum: ["user", "workspace", "organization"] }, id: text }),
    slug: { type: "string", minLength: 1, maxLength: 64 }, displayName: { type: "string", minLength: 1, maxLength: 200 },
    summary: { type: "string", maxLength: 4096 }, tags: { ...strings, maxItems: 50 }, ownerId: text,
    publishedRevision: positive, archivedAt: text, createdAt: text, updatedAt: text, etag: text,
  }, ["id", "kind", "scope", "slug", "displayName", "summary", "tags", "ownerId", "createdAt", "updatedAt", "etag"]),
  availability: object({ enabled: { type: "boolean" } }),
  draft: object({ basedOnRevision: positive, spec: specs, etag: text, updatedAt: text }, ["spec", "etag", "updatedAt"]),
  revisions: { type: "array", items: object({ revision: positive, schemaVersion: { const: 1 }, spec: specs,
    contentDigest: { type: "string", pattern: "^sha256:[a-f0-9]{64}$" }, publishedAt: text, publishedBy: text }) },
}));
/** Validate persisted/transported POJOs before treating them as domain records. */
export function validateDefinitionRecord(value: unknown): ValidationIssue[] {
  if (!recordValidator(value)) { return (recordValidator.errors ?? []).map((error) => ({
    severity: "error", code: "record_schema", path: error.instancePath || "/", message: error.message ?? "Invalid definition structure.",
  })); }
  return validateRevisions(value as unknown as DefinitionRecord);
}

function validateRevisions(record: DefinitionRecord): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const error = (path: string, message: string) => issues.push({ severity: "error", code: "record_semantic", path, message });
  if (record.draft.spec.kind !== record.meta.kind || record.revisions.some((item) => item.spec.kind !== record.meta.kind)) { error("/meta/kind", "The definition type does not match its content."); }
  if (record.revisions.some((item, index) => item.revision !== index + 1)) { error("/revisions", "Published versions must be consecutive, starting at 1."); }
  if (record.meta.publishedRevision !== record.revisions.at(-1)?.revision) { error("/meta/publishedRevision", "The published version does not match the revision history."); }
  if (record.draft.basedOnRevision && !record.revisions.some((item) => item.revision === record.draft.basedOnRevision)) { error("/draft/basedOnRevision", "The base revision of this draft does not exist."); }
  for (const item of [record.draft.spec, ...record.revisions.map((revision) => revision.spec)]) {
    if (item.kind === "skill" && item.files.some((file) => file.blobId !== `sha256:${file.sha256}`)) { error("/files", "File references must use content hashes."); }
  }
  return issues;
}
