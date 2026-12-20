import { FormatRegistry, type FormatDefinition } from "./insertion/formats";
import {
  commandKey, manifestSchema, type Choice, type Command, type CommandBinding,
  type CommandKey, type CommandReference, type Json, type PluginBindings, type PluginManifest,
  type Resource, type Trigger,
} from "./contract";

export interface RegisteredCommand extends CommandKey {
  pluginName: string;
  pluginIcon?: string;
  internal: boolean;
  command: Command;
  resource?: Resource;
  binding: CommandBinding;
}

interface Registration {
  revision: number;
  internal: boolean;
  entries: Map<string, RegisteredCommand>;
}

export interface CatalogOptions {
  /** Only the host creates this initial namespace. register() always registers external commands. */
  internal?: { manifest: PluginManifest; bindings?: PluginBindings; formats?: readonly FormatDefinition[] }[];
  available?(entry: RegisteredCommand): boolean;
  allowDraft?(entry: RegisteredCommand): boolean;
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

export function validatePlugin(input: PluginManifest, bindings: PluginBindings = {}): PluginManifest {
  const result = manifestSchema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0]!;
    throw new Error(`Invalid plugin configuration. Check ${issue.path.join(".") || "the manifest"}.`);
  }
  const plugin = result.data;
  const ids = validateCommands(plugin, bindings);
  for (const id of Object.keys(bindings)) {
    if (!ids.has(id)) { throw new Error(`Binding refers to unknown command "${id}".`); }
  }
  return freeze(plugin);
}

function validateCommands(plugin: PluginManifest, bindings: PluginBindings) {
  const ids = new Set<string>();
  for (const item of plugin.commands) {
    const fail = (reason: string) => { throw new Error(`"${item.name}" (${item.id}) ${reason}`); };
    if (ids.has(item.id)) { fail("Duplicate command ID."); }
    ids.add(item.id);
    if (item.resource && !Object.hasOwn(plugin.resources, item.resource)) { fail("The referenced resource does not exist."); }
    const binding = Object.hasOwn(bindings, item.id) ? bindings[item.id] : undefined;
    validateStatus(binding?.status, fail);
    validatePicker(item, binding, fail);
    validateHandlers(item, binding, fail);
  }
  return ids;
}

type Fail = (reason: string) => never;

function validWidth(width: unknown) {
  if (typeof width === "number") { return Number.isFinite(width) && width > 0; }
  return typeof width === "string" && width.trim().length > 0;
}

function validateStatus(status: CommandBinding["status"], fail: Fail) {
  if (status === undefined) { return; }
  if (!status || typeof status !== "object" || Array.isArray(status)) { fail("Invalid status presentation."); }
  const { layout, width, onDismiss } = status;
  if (layout !== undefined && layout !== "row" && layout !== "inline") { fail("Invalid status layout."); }
  if (width !== undefined && !validWidth(width)) { fail("Invalid status width."); }
  if (onDismiss !== undefined && typeof onDismiss !== "function") { fail("Invalid status dismiss handler."); }
}

function validateFrame(presentation: NonNullable<CommandBinding["pickerPresentation"]>, fail: Fail) {
  const { width, style, className } = presentation;
  for (const flag of ["showHeader", "showCloseButton", "unstyled"] as const) {
    if (presentation[flag] !== undefined && typeof presentation[flag] !== "boolean") { fail(`Invalid picker ${flag} flag.`); }
  }
  if (className !== undefined && typeof className !== "string") { fail("Invalid picker className."); }
  if (style !== undefined && (!style || typeof style !== "object" || Array.isArray(style))) { fail("Invalid picker style."); }
  if (width !== undefined && !validWidth(width)) { fail("Invalid picker width."); }
}

function validatePresentation(presentation: CommandBinding["pickerPresentation"], fail: Fail) {
  if (!presentation) { return; }
  validateFrame(presentation, fail);
  const { dismissMode } = presentation;
  if (dismissMode !== undefined && dismissMode !== "auto" && dismissMode !== "manual") { fail("Invalid picker dismiss mode."); }
  if (presentation.mode === "dialog") { return; }
  const interaction = presentation.allowEditorInteraction;
  if (interaction !== undefined && typeof interaction !== "boolean") { fail("Invalid editor interaction option."); }
  if (presentation.mode !== "popover" || (typeof presentation.placement !== "function" &&
    !["above", "below", "auto"].includes(presentation.placement))) { fail("Invalid picker presentation."); }
}

function validatePicker(item: Command, binding: CommandBinding | undefined, fail: Fail) {
  const { pickerPresentation, pickerInteraction } = binding ?? {};
  validatePresentation(pickerPresentation, fail);
  if (pickerInteraction !== undefined && pickerInteraction !== "live" && pickerInteraction !== "confirm") {
    fail("Invalid picker interaction.");
  }
  if (item.select === "picker") {
    const needsValue = item.submit !== "text" || item.editable || binding?.formatText || pickerInteraction === "live";
    if (!binding?.Picker || (needsValue && typeof binding.validate !== "function")) { fail("A picker or validator is missing."); }
    if (binding?.formatText && item.submit !== "text") { fail("Only text submissions support custom formatting."); }
  } else if (binding?.Picker || binding?.validate || binding?.pickerSize || pickerPresentation || pickerInteraction || binding?.formatText) {
    fail("Only picker commands can provide a picker and validator.");
  }
}

function validateHandlers(item: Command, binding: CommandBinding | undefined, fail: Fail) {
  if (item.select === "action") {
    if (binding?.ReferenceContent || binding?.referenceClassName) { fail("Actions do not insert references."); }
    if (typeof binding?.run !== "function") { fail("Missing action handler."); }
  } else if (binding?.run) { fail("Only action commands can provide a run handler."); }
  if (item.select !== "action" && item.submit === "prepare") {
    if (typeof binding?.prepareSubmit !== "function") { fail("Missing submission handler."); }
  } else if (binding?.prepareSubmit) { fail("This command does not accept a submission handler."); }
}

function commandEntries(plugin: PluginManifest, bindings: PluginBindings, internal: boolean) {
  const entries = new Map<string, RegisteredCommand>();
  for (const command of plugin.commands) {
    entries.set(command.id, Object.freeze({
      pluginId: plugin.id, pluginName: plugin.name, revision: plugin.revision, pluginIcon: plugin.icon,
      commandId: command.id, internal, command,
      resource: command.resource ? plugin.resources[command.resource] : undefined,
      binding: Object.freeze(Object.hasOwn(bindings, command.id) ? { ...bindings[command.id] } : {}),
    }));
  }
  return entries;
}

/** One installed catalog per host scope. Lookup and search share the same access check. */
export class CommandCatalog {
  readonly formats = new FormatRegistry();
  private readonly plugins = new Map<string, Registration>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(private readonly options: CatalogOptions = {}) {
    for (const item of options.internal ?? []) { this.install(item.manifest, item.bindings ?? {}, true, item.formats); }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = () => this.version;

  refresh = () => {
    this.version++;
    this.listeners.forEach((notify) => notify());
  };

  register(manifest: PluginManifest, bindings: PluginBindings = {}, formats?: readonly FormatDefinition[]) {
    return this.install(manifest, bindings, false, formats);
  }

  private install(input: PluginManifest, bindings: PluginBindings, internal: boolean, formats: readonly FormatDefinition[] = []) {
    const plugin = validatePlugin(input, bindings);
    const old = this.plugins.get(plugin.id);
    if (old && (old.internal || old.revision >= plugin.revision)) {
      throw new Error(`Plugin ID "${plugin.id}" is reserved or this version is already registered.`);
    }
    const installed = { entries: commandEntries(plugin, bindings, internal), internal, revision: plugin.revision };
    this.formats.replace(plugin.id, formats);
    this.plugins.set(plugin.id, installed);
    this.refresh();
    return () => this.uninstall(plugin.id, installed);
  }

  private uninstall(id: string, installed: Registration) {
    if (this.plugins.get(id) !== installed) { return; }
    this.formats.remove(id);
    this.plugins.delete(id);
    this.refresh();
  }

  search({ trigger, query = "" }: { trigger: Trigger; query?: string }) {
    const keyword = query.trim().toLocaleLowerCase();
    const entries: RegisteredCommand[] = [];
    for (const plugin of this.plugins.values()) {
      if (trigger === "/" && !plugin.internal) { continue; }
      for (const item of plugin.entries.values()) {
        if (this.options.available && !this.options.available(item)) { continue; }
        const { name, description, aliases } = item.command;
        if (!keyword || [name, item.pluginName, description, item.commandId, ...(aliases ?? [])]
          .some((value) => value?.toLocaleLowerCase().includes(keyword))) { entries.push(item); }
      }
    }
    return trigger === "@" ? entries.sort((a, b) => Number(a.internal) - Number(b.internal)) : entries;
  }

  find(key: CommandKey) {
    const entry = this.plugins.get(key.pluginId)?.entries.get(key.commandId);
    if (entry?.revision !== key.revision || (this.options.available && !this.options.available(entry))) { return undefined; }
    return entry;
  }

  require(key: CommandKey) {
    const entry = this.find(key);
    if (!entry) { throw new Error("This command is disabled, has changed or is no longer accessible. Remove it and select it again."); }
    return entry;
  }

  canReadDraft(entry: RegisteredCommand) {
    return this.options.allowDraft?.(entry) === true;
  }
}

/** Never let JSON.stringify silently drop data, coerce NaN, or run a custom toJSON. */
export function isJson(value: unknown, depth = 0): value is Json {
  if (depth > 24) { return false; }
  if (value === null || typeof value === "boolean" || typeof value === "string") { return true; }
  if (typeof value === "number") { return Number.isFinite(value); }
  if (typeof value !== "object") { return false; }
  if (Array.isArray(value)) {
    return Object.keys(value).length === value.length && value.every((part) => isJson(part, depth + 1));
  }
  return Object.prototype.toString.call(value) === "[object Object]"
    && (Object.getPrototypeOf(value) === null || Object.getPrototypeOf(value)?.constructor?.name === "Object")
    && Reflect.ownKeys(value).every((field) => typeof field === "string"
      && isJson(Object.getOwnPropertyDescriptor(value, field)?.value, depth + 1));
}

export function createReference(entry: RegisteredCommand, refId: string, choice?: Choice): CommandReference {
  const { command, binding } = entry;
  if (command.select === "action") { throw new Error("Action commands cannot create references."); }
  if (command.select === "reference") {
    if (choice && (choice.value !== null || choice.label !== command.name)) { throw new Error("The reference does not match the published command."); }
    return { ...commandKey(entry), refId, label: command.name, value: null };
  }
  if (typeof choice?.label !== "string" || !choice.label.trim() || !isJson(choice.value)
    || !binding.validate?.(structuredClone(choice.value), choice.label.trim())) { throw new Error("Invalid selection. Select again."); }
  return { ...commandKey(entry), refId, label: choice.label.trim(), value: structuredClone(choice.value) };
}
