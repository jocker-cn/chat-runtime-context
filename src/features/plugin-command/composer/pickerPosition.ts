import type { PickerPresentation, PickerSide, PickerSpace } from "../contract";

type Placement = Extract<PickerPresentation, { mode: "popover" }>["placement"];
const gap = 8;
const edge = 12;

function viewport() {
  const view = window.visualViewport;
  return {
    top: view?.offsetTop ?? 0, left: view?.offsetLeft ?? 0,
    width: view?.width ?? window.innerWidth, height: view?.height ?? window.innerHeight,
  };
}

function chooseSide(placement: Placement, space: PickerSpace): PickerSide {
  const larger = space.above >= space.below ? "above" : "below";
  if (typeof placement !== "function") {
    return placement !== "auto" && space[placement] >= 180 ? placement : larger;
  }
  try {
    const side = placement(space);
    return side === "above" || side === "below" ? side : larger;
  } catch { return larger; }
}

function place(anchor: DOMRect, placement: Placement, view: ReturnType<typeof viewport>) {
  const topEdge = view.top + edge;
  const bottomEdge = view.top + view.height - edge;
  const above = Math.max(0, Math.min(anchor.top - gap, bottomEdge) - topEdge);
  const below = Math.max(0, bottomEdge - Math.max(anchor.bottom + gap, topEdge));
  const side = chooseSide(placement, { above, below });
  // If the keyboard covers the anchor, overlap it just enough to keep the popover scrollable.
  const height = Math.max(1, Math.min(bottomEdge - topEdge, Math.max(120, side === "above" ? above : below)));
  return { side, top: side === "above" ? topEdge + height : bottomEdge - height, height };
}

function showPicker(dialog: HTMLDialogElement, modal: boolean) {
  dialog.dataset.placement = modal ? "dialog" : "below";
  if (modal && dialog.showModal) { dialog.showModal(); }
  else if (dialog.show) { dialog.show(); }
  else { dialog.setAttribute("open", ""); }
}

function position(dialog: HTMLDialogElement, anchor: HTMLElement, presentation: Extract<PickerPresentation, { mode: "popover" }>) {
  const view = viewport();
  const rect = anchor.getBoundingClientRect();
  const box = place(rect, presentation.placement, view);
  dialog.dataset.placement = box.side;
  dialog.style.setProperty("--picker-anchor-width", `${rect.width}px`);
  if (presentation.style?.maxWidth == null) { dialog.style.maxWidth = `${Math.max(1, view.width - 2 * edge)}px`; }
  dialog.style.top = `${box.top}px`;
  if (presentation.style?.maxHeight == null) { dialog.style.maxHeight = `${box.height}px`; }
  const rightLimit = view.left + view.width - edge - dialog.getBoundingClientRect().width;
  dialog.style.left = `${Math.max(view.left + edge, Math.min(rect.left, rightLimit))}px`;
}

function followAnchor(anchor: HTMLElement, dialog: HTMLDialogElement, update: () => void, signal: AbortSignal) {
  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : undefined;
  observer?.observe(anchor);
  observer?.observe(dialog);
  window.addEventListener("resize", update, { signal });
  window.addEventListener("scroll", (event) => {
    if (!event.composedPath().includes(dialog)) { update(); }
  }, { capture: true, signal });
  window.visualViewport?.addEventListener("resize", update, { signal });
  window.visualViewport?.addEventListener("scroll", update, { signal });
  signal.addEventListener("abort", () => observer?.disconnect(), { once: true });
}

function watchInteraction(view: Window, capture: (event: Event) => void, signal: AbortSignal) {
  for (const type of ["pointerdown", "mousedown", "click", "keydown"]) {
    view.addEventListener(type, capture, { capture: true, signal });
  }
}

// A click on a title or blank space can blur a field after mousedown has finished.
// A host may then refocus the composer immediately or in its next animation frame.
function insidePointer(dialog: HTMLDialogElement, layer: HTMLElement, signal: AbortSignal) {
  const view = dialog.ownerDocument.defaultView!;
  const gesture: { origin?: Event; frame: number } = { frame: 0 };
  const clear = () => { gesture.origin = undefined; view.cancelAnimationFrame(gesture.frame); };
  const capture = (event: Event) => {
    clear();
    const path = event.composedPath();
    if (event.type === "keydown" || (!path.includes(dialog) && !path.includes(layer))) { return; }
    gesture.origin = event;
    gesture.frame = view.requestAnimationFrame(() => { gesture.frame = view.requestAnimationFrame(clear); });
  };
  watchInteraction(view, capture, signal);
  signal.addEventListener("abort", clear, { once: true });
  return (inComposer: boolean) => !!gesture.origin && (inComposer || !!gesture.origin.eventPhase);
}

function dismissOutside(dialog: HTMLDialogElement, layer: HTMLElement, dismiss: () => void,
  signal: AbortSignal, anchor: HTMLElement, allowEditor?: boolean) {
  const editor = allowEditor ? anchor.querySelector('[role="textbox"][contenteditable]') : null;
  const internalClick = insidePointer(dialog, layer, signal);
  const outside = (event: Event) => {
    const path = event.composedPath();
    if (event.type === "focusin" && internalClick(path.includes(anchor))) { return; }
    if (editor && path.includes(editor)) { return; }
    if (dialog.open && !path.includes(dialog) && !path.includes(layer)) { dismiss(); }
  };
  // React portals owned by the picker intercept these events before they reach the document.
  dialog.ownerDocument.addEventListener("pointerdown", outside, { signal });
  dialog.ownerDocument.addEventListener("focusin", outside, { signal });
}

export function openPicker(dialog: HTMLDialogElement, anchor: HTMLElement,
  presentation: PickerPresentation | undefined, dismiss: () => void, layer: HTMLElement) {
  const controller = new AbortController();
  if (presentation?.mode === "popover") {
    const update = () => position(dialog, anchor, presentation);
    showPicker(dialog, false);
    update();
    followAnchor(anchor, dialog, update, controller.signal);
    if (presentation.dismissMode !== "manual") { dismissOutside(dialog, layer, dismiss, controller.signal, anchor, presentation.allowEditorInteraction); }
    dialog.querySelector<HTMLElement>("input:not(:disabled), textarea:not(:disabled)")?.focus({ preventScroll: true });
  } else { showPicker(dialog, true); }
  layer.showPopover?.();
  return () => { controller.abort(); layer.hidePopover?.(); dialog.close?.(); };
}
