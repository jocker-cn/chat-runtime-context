import type { ComponentType, CSSProperties } from "react";
import { z } from "zod";
import type { FormattedPart, Insert, InsertPosition } from "./insertion/formats";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Trigger = "/" | "@";

const identifier = z.string().trim().min(1).max(160).regex(/^[\w.:-]+$/);
const title = z.string().trim().min(1).max(160);
const version = z.number().int().positive();
const summary = {
  id: identifier, name: title, description: z.string().trim().max(500).optional(),
  icon: z.string().trim().max(32).optional(),
};
const command = { ...summary, aliases: z.array(title).optional() };
const reference = {
  ...command, resource: identifier, exclusiveGroup: identifier.optional(),
  instanceMode: z.enum(["single", "multiple"]).optional(),
};

export const manifestSchema = z.strictObject({
  ...summary,
  revision: version,
  resources: z.record(identifier, z.strictObject({
    type: identifier, target: z.string().trim().min(1).max(256), revision: version.optional(),
  })).default({}),
  commands: z.array(z.discriminatedUnion("select", [
    z.strictObject({ ...reference, select: z.literal("reference"), submit: z.enum(["reference", "text", "prepare"]) }),
    z.strictObject({
      ...reference, select: z.literal("picker"), editable: z.boolean().optional(), submit: z.enum(["text", "prepare"]),
    }),
    z.strictObject({ ...command, select: z.literal("action"), resource: identifier.optional() }),
  ])),
});

export type PluginManifest = z.output<typeof manifestSchema>;
export type Resource = PluginManifest["resources"][string];
export type Command = PluginManifest["commands"][number];
export interface CommandKey {
  pluginId: string;
  revision: number;
  commandId: string;
}

export interface Choice<T = Json> {
  label: string;
  value: T;
}

/** Text is appended to the message. One or more choices become independent inline references. */
export type PickerResult<T = Json> = TextPart | Choice<T> | Choice<T>[];

interface PickerControls {
  /** Local to this command and composer. Declare status on the binding to enable it. */
  readonly status?: Readonly<PluginStatus>;
  setStatus(status: PluginStatus | null): boolean;
  clearStatus(): boolean;
  /** Explicitly dismiss this picker without reverting content already written. */
  close(): void;
  /** Insert without closing the picker. Defaults to the current editor caret. */
  insert: Insert;
  signal: AbortSignal;
  /** Mount nested dropdowns here so they stay interactive and outside the picker's scroll area. */
  getPopupContainer(): HTMLElement;
  /** Insert literal text at the bookmark and keep the picker open. Only for submit: "text".
   * Returns false for a stale picker or when replacing a reference in confirm mode. */
  insertText(text: string): boolean;
}

export interface PickerProps<T = Json> extends PickerControls {
  initial?: Readonly<T>;
  /** Close on success in auto mode, keep open in manual mode. Override for a single confirmation. */
  confirm(result: PickerResult<T>, options?: { close?: boolean }): boolean;
  /** Backward-compatible alias for close(). */
  cancel(): void;
}

/** A stable, plugin-owned key identifies an option within a single live selection. */
export interface LiveChoice<T = Json> extends Choice<T> {
  key: string;
}

export interface LiveSyncOptions {
  /** Omit to keep appending to the group. Only new items use the requested position. */
  at?: InsertPosition;
  /** Plain text after each newly inserted reference. Kept outside the reference's styling. */
  suffix?: string;
}

export interface LivePickerProps<T = Json> extends PickerControls {
  readonly choices: readonly LiveChoice<T>[];
  /** Submit the whole selection. An empty list clears just this picker group. */
  syncChoices(choices: readonly LiveChoice<T>[], options?: LiveSyncOptions): boolean;
}

export type CommandReference = CommandKey & Choice & {
  refId: string;
  /** Editor metadata only. Never part of the model request. */
  live?: { groupId: string; key: string };
};
export type TextPart = { kind: "text"; text: string };
/** suffixOf links generated text to its reference only in an editable draft. */
export type DraftPart = FormattedPart | (TextPart & { suffixOf?: string }) | ({ kind: "ref" } & CommandReference);
export type CommandDraft = readonly DraftPart[];
export type DraftView = readonly (TextPart | { kind: "ref"; refId: string; label: string })[];
export type Prepared =
  | { kind: "intent"; args: Record<string, Json> }
  | TextPart
  | { kind: "error"; message: string };

export interface PrepareInput<T = Json> {
  refId: string;
  value: Readonly<T>;
  /** Supplied only when the host grants access to the visible text and labels. */
  draft?: DraftView;
  signal: AbortSignal;
}

export type PickerSide = "above" | "below";

/** Usable CSS pixels on each side of the composer, excluding the gap and viewport margin. */
export interface PickerSpace {
  readonly above: number;
  readonly below: number;
}

export type PickerPresentation = {
  /** Manual leaves dismissal to the plugin. Lifecycle invalidation still ends the session. */
  dismissMode?: "auto" | "manual";
  /** Omit the default frame and control styling. Header visibility is configured separately. */
  unstyled?: boolean;
  /** Applied to the outer dialog in both presentation modes. */
  className?: string;
  style?: CSSProperties;
  /** Outer width in CSS units or pixels. Omit to size the picker from its content. */
  width?: CSSProperties["width"];
  /** Show the built-in header. Setting false also hides its close button. Defaults to true. */
  showHeader?: boolean;
  /** Show the built-in close button when the header is visible. Defaults to true in auto mode only. */
  showCloseButton?: boolean;
} & (
  | { mode: "dialog" }
  | { mode: "popover"; allowEditorInteraction?: boolean; placement: PickerSide | "auto" | ((space: PickerSpace) => PickerSide) }
);

export interface ReferenceContentProps {
  label: string;
  value: Readonly<Json>;
  surface: "editor" | "message";
  selected: boolean;
  invalid: boolean;
}

/** Display state owned by one composer. Never part of a draft or message. */
export interface PluginStatus {
  label: string;
  value?: Json;
}

export interface StatusContentProps {
  label: string;
  value?: Readonly<Json>;
  dismiss(): void;
}

export interface StatusPresentation {
  /** Inline items wrap on narrow screens. A row takes the entire available width. */
  layout?: "inline" | "row";
  width?: CSSProperties["width"];
  Content?: ComponentType<StatusContentProps>;
  /** Called only when the user dismisses this status. */
  onDismiss?(status: Readonly<PluginStatus>): void;
}

export type ActionResult = string | void | PluginStatus | null;

interface BindingOptions {
  /** Decorative component in the tool menu only. The manifest keeps its text icon as a fallback. */
  MenuIcon?: ComponentType;
  /** Opt in to persistent status instead of a one-off action notice. */
  status?: StatusPresentation;
  /** Host-owned presentation, never serialized into a manifest, draft or model request. */
  pickerPresentation?: PickerPresentation;
  referenceClassName?: string;
  ReferenceContent?: ComponentType<ReferenceContentProps>;
  /** Legacy full width preset. Explicit pickerPresentation.width takes precedence. */
  pickerSize?: "wide";
  /** Required for pickers that insert references. Text-only pickers need no stored value. */
  validate?(value: Json, label: string): boolean;
  /** Stable plain text for copy and send, independent of the visible label. */
  formatText?(value: Json): string;
  prepareSubmit?(input: PrepareInput): Prepared | Promise<Prepared>;
  run?(input: { signal: AbortSignal; insert: Insert; status?: Readonly<PluginStatus> }): ActionResult | Promise<ActionResult>;
}

export type CommandBinding = BindingOptions & (
  | { pickerInteraction?: "confirm"; Picker?: ComponentType<PickerProps> }
  | { pickerInteraction: "live"; Picker: ComponentType<LivePickerProps>; validate(value: Json, label: string): boolean }
);

export type PluginBindings = Record<string, CommandBinding>;
export type SubmissionPart =
  | TextPart
  | (CommandKey & { refId: string } & ({ kind: "reference" } | { kind: "intent"; args: Record<string, Json> }));

export interface CommandSubmission {
  /** Human-readable message. Only parts carry execution identity. */
  text: string;
  submissionId: string;
  parts: SubmissionPart[];
}

/** The host may grant individual methods to trusted integrations. No editor or DOM access. */
export interface ComposerApi {
  insert: Insert;
  focus(): void;
  /** Start a registered command at the selection end. True means accepted, not completed. */
  invokeCommand(key: CommandKey): boolean;
  /** Reopen the editable picker for this draft reference, including its live group. */
  editReference(refId: string): boolean;
  /** Show or replace the registered status. Pass null to clear it without calling onDismiss. */
  setStatus(key: CommandKey, status: PluginStatus | null): boolean;
  insertText(text: string): void;
  insertReference(key: CommandKey, choice?: Choice): string;
  insertReferences(key: CommandKey, choices: readonly Choice[]): readonly string[];
  updateReference(refId: string, choice: Choice): void;
  removeReference(refId: string): void;
  getDraft(): CommandDraft;
  restoreDraft(draft: CommandDraft): void;
}

export function createId(): string {
  return crypto.randomUUID();
}

export function commandKey({ pluginId, revision, commandId }: CommandKey): CommandKey {
  return { pluginId, revision, commandId };
}

export function keyOf(key: CommandKey): string {
  return JSON.stringify([key.pluginId, key.revision, key.commandId]);
}
