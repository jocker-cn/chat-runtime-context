import { Component, createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { createReference, type CommandCatalog } from "../catalog";
import type { CommandReference, DraftView } from "../contract";

type Label = Extract<DraftView[number], { kind: "ref" }> | CommandReference;
interface EditorState {
  catalog: CommandCatalog;
  errorId?: string;
  edit?(id: string): void;
}

export const ReferenceContext = createContext<EditorState | null>(null);

class ReferenceBoundary extends Component<{ children: ReactNode; label: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.label : this.props.children; }
}

// A historical DraftView may have only the original label. Never infer a binding from that label.
function resolveReference(item: Label, catalog?: CommandCatalog) {
  if (!catalog || !("pluginId" in item)) { return; }
  try {
    const entry = catalog.find(item);
    if (!entry) { return; }
    const { value } = createReference(entry, item.refId, item);
    return { entry, value };
  } catch {
    return undefined;
  }
}

const noSubscription = () => () => {};
const emptyVersion = () => 0;

interface ReferenceProps extends Partial<EditorState> {
  item: Label;
  surface: "editor" | "message";
  selected?: boolean;
}

export function ReferenceView({ item, catalog, surface, selected = false, edit, errorId }: ReferenceProps) {
  const snapshot = catalog?.getSnapshot ?? emptyVersion;
  const version = useSyncExternalStore(catalog?.subscribe ?? noSubscription, snapshot, snapshot);
  const resolved = useMemo(() => resolveReference(item, catalog), [catalog, item, version]);
  const { refId, label } = item;
  const invalid = surface === "editor" && (!resolved || errorId === refId);
  const command = resolved?.entry.command;
  const editable = surface === "editor" && edit && command?.select === "picker" && command.editable;
  const { ReferenceContent, referenceClassName } = resolved?.entry.binding ?? {};
  const content = resolved && ReferenceContent ? (
    <ReferenceBoundary label={label}>
      <ReferenceContent label={label} value={resolved.value} surface={surface} selected={selected} invalid={invalid}/>
    </ReferenceBoundary>
  ) : label;

  return (
    <span className={referenceClassName} data-command-ref={refId} data-invalid={invalid || undefined}
      data-selected={selected || undefined} title={invalid ? `${label} · Remove or reselect this reference` : label}>
      {editable ? (
        <button type="button" data-edit-ref={refId} aria-label={`Edit ${label}`} onClick={() => edit(refId)}>
          {content}
        </button>
      ) : <span>{content}</span>}
    </span>
  );
}

export function EditorReference({ node, selected }: ReactNodeViewProps) {
  const state = useContext(ReferenceContext);
  return (
    <NodeViewWrapper as="span" contentEditable={false}>
      <ReferenceView {...state} item={node.attrs as CommandReference} surface="editor" selected={selected}/>
    </NodeViewWrapper>
  );
}
