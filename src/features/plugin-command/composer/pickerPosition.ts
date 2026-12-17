import type { PickerPresentation } from "../contract";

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

function place(anchor: DOMRect, preferred: Placement, wide: boolean) {
  const view = viewport();
  const topEdge = view.top + edge;
  const bottomEdge = view.top + view.height - edge;
  const above = Math.min(anchor.top - gap, bottomEdge) - topEdge;
  const below = bottomEdge - Math.max(anchor.bottom + gap, topEdge);
  const space = { above, below };
  const larger = above >= below ? "above" : "below";
  const side = preferred !== "auto" && space[preferred] >= 180 ? preferred : larger;
  const width = Math.min(wide ? 954 : 440, Math.max(320, anchor.width), Math.max(1, view.width - 2 * edge));
  const left = Math.max(view.left + edge, Math.min(anchor.left, view.left + view.width - edge - width));
  // If the keyboard covers the anchor, overlap it just enough to keep the popover scrollable.
  const height = Math.max(1, Math.min(bottomEdge - topEdge, Math.max(120, space[side])));
  return { side, width, left, top: side === "above" ? topEdge + height : bottomEdge - height, height };
}

function showPicker(dialog: HTMLDialogElement, modal: boolean) {
  if (modal) { dialog.dataset.placement = "dialog"; }
  if (modal && dialog.showModal) { dialog.showModal(); }
  else if (dialog.show) { dialog.show(); }
  else { dialog.setAttribute("open", ""); }
}

function position(dialog: HTMLDialogElement, anchor: HTMLElement, preferred: Placement) {
  const box = place(anchor.getBoundingClientRect(), preferred, dialog.dataset.size === "wide");
  dialog.dataset.placement = box.side;
  dialog.style.width = `${box.width}px`;
  dialog.style.left = `${box.left}px`;
  dialog.style.top = `${box.top}px`;
  dialog.style.maxHeight = `${box.height}px`;
}

function followAnchor(anchor: HTMLElement, update: () => void, signal: AbortSignal) {
  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : undefined;
  observer?.observe(anchor);
  window.addEventListener("resize", update, { signal });
  window.addEventListener("scroll", update, { capture: true, signal });
  window.visualViewport?.addEventListener("resize", update, { signal });
  window.visualViewport?.addEventListener("scroll", update, { signal });
  signal.addEventListener("abort", () => observer?.disconnect(), { once: true });
}

function dismissOutside(dialog: HTMLDialogElement, dismiss: () => void, signal: AbortSignal) {
  const outside = (event: Event) => {
    if (dialog.open && !event.composedPath().includes(dialog)) { dismiss(); }
  };
  // React portals owned by the picker intercept these events before they reach the document.
  dialog.ownerDocument.addEventListener("pointerdown", outside, { signal });
  dialog.ownerDocument.addEventListener("focusin", outside, { signal });
}

export function openPicker(dialog: HTMLDialogElement, anchor: HTMLElement,
  presentation: PickerPresentation | undefined, dismiss: () => void) {
  const controller = new AbortController();
  if (presentation?.mode === "popover") {
    const update = () => position(dialog, anchor, presentation.placement);
    update();
    showPicker(dialog, false);
    followAnchor(anchor, update, controller.signal);
    dismissOutside(dialog, dismiss, controller.signal);
    dialog.querySelector<HTMLElement>("input:not(:disabled), textarea:not(:disabled)")?.focus({ preventScroll: true });
  } else { showPicker(dialog, true); }
  return () => { controller.abort(); dialog.close?.(); };
}
