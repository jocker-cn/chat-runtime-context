import { useEffect, useEffectEvent, useId, useState, type ReactNode } from "react";

export interface ThinkContentProps {
  title: string;
  children?: ReactNode;
  phase: string;
  autoExpand?: boolean;
  typing?: boolean;
}

function useThinkingPanel({ autoExpand, children }: ThinkContentProps) {
  const titleId = useId();
  const contentId = useId();
  const hasContent = children !== null && children !== undefined && children !== "";
  const [override, setOverride] = useState<{ autoExpand: boolean; open: boolean }>();
  const open = override && override.autoExpand === autoExpand ? override.open : autoExpand ?? true;
  const toggle = hasContent && autoExpand !== undefined ? () => setOverride({ autoExpand, open: !open }) : undefined;
  return { titleId, contentId, hasContent, open, toggle };
}

function ThinkingHeader({ title, panel }: { title: string; panel: ReturnType<typeof useThinkingPanel> }) {
  const { titleId, contentId, open, toggle } = panel;
  return (
    <header id={titleId} className="thinking-card-title" role="status" aria-live="polite" aria-atomic="true">
      <span className="thinking-card-indicator" aria-hidden="true" />
      {toggle ? (
        <button className="thinking-card-toggle" type="button" aria-expanded={open} aria-controls={contentId} onClick={toggle}>
          <span aria-hidden="true">{open ? "▾" : "▸"}</span> {title}
        </button>
      ) : title}
    </header>
  );
}

export function ThinkContent(props: ThinkContentProps) {
  const { phase, title, children, autoExpand, typing = false } = props;
  const panel = useThinkingPanel(props);
  const { titleId, contentId, open, hasContent } = panel;
  return <section className="message-card message-card-thinking" data-thinking-phase={phase} role="article"
    tabIndex={0} aria-labelledby={titleId} aria-describedby={hasContent && open ? contentId : undefined}
    aria-busy={phase !== "completed"}>
    <ThinkingHeader title={title} panel={panel}/>
    {hasContent && <div id={contentId} className="thinking-card-content" hidden={!open}>
      {typeof children === "string" && autoExpand !== undefined
        ? <TypewriterText text={children} active={typing && open} />
        : children}
    </div>}
  </section>;
}

function useTypingLength(total: number, animating: boolean) {
  const [length, setLength] = useState(() => animating ? 0 : total);
  const pending = animating && length < total;
  const step = useEffectEvent(() => {
    setLength((current) => Math.min(total, current + Math.max(1, Math.ceil((total - current) / 12))));
  });
  useEffect(() => { if (!animating) { setLength(total); } }, [animating, total]);
  useEffect(() => {
    if (!pending) { return; }
    const interval = window.setInterval(() => step(), 24);
    return () => window.clearInterval(interval);
  }, [pending]);
  return length;
}

export function TypewriterText({ text, active }: { text: string; active: boolean }) {
  const characters = Array.from(text);
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const animating = active && !reducedMotion;
  const length = useTypingLength(characters.length, animating);
  return <>{animating ? characters.slice(0, length).join("") : text}</>;
}
