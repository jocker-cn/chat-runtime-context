/** @vitest-environment jsdom */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThinkContent } from "../../../src/chat/demo/ThinkContent";

afterEach(cleanup);

describe("ThinkContent accessibility", () => {
  it("announces the processing title without making streamed content live", () => {
    render(<ThinkContent title="Processing" phase="processing" />);

    const card = screen.getByRole("article", { name: "Processing" });
    const status = screen.getByRole("status");

    expect(card.getAttribute("tabindex")).toBe("0");
    expect(card.getAttribute("aria-busy")).toBe("true");
    expect(card.hasAttribute("aria-describedby")).toBe(false);
    expect(card.hasAttribute("aria-live")).toBe(false);
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.getAttribute("aria-atomic")).toBe("true");
  });

  it("uses visible completed thinking as the card description", () => {
    render(
      <ThinkContent title="How AI Think" phase="completed">
        Compared rollback readiness and metrics.
      </ThinkContent>,
    );

    const card = screen.getByRole("article", { name: "How AI Think" });
    const descriptionId = card.getAttribute("aria-describedby");

    expect(card.getAttribute("aria-busy")).toBe("false");
    expect(descriptionId).not.toBeNull();
    expect(document.getElementById(descriptionId!)?.textContent).toBe(
      "Compared rollback readiness and metrics.",
    );
  });

  it("types into the expanded panel, collapses when a tool arrives, and keeps the text available", () => {
    vi.useFakeTimers();
    try {
      const text = "Checking the latest tool output.";
      const { rerender } = render(
        <ThinkContent title="Thinking" phase="thought" autoExpand typing>{text}</ThinkContent>,
      );
      const toggle = screen.getByRole("button", { name: "Thinking" });
      const content = document.getElementById(toggle.getAttribute("aria-controls")!)!;
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(content.textContent).toBe("");
      act(() => vi.advanceTimersByTime(24));
      expect(content.textContent).toMatch(/^Che/);

      rerender(<ThinkContent title="Thinking" phase="thought" autoExpand={false}>{text}</ThinkContent>);
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(content.hidden).toBe(true);
      fireEvent.click(toggle);
      expect(content.hidden).toBe(false);
      expect(content.textContent).toBe(text);
    } finally {
      vi.useRealTimers();
    }
  });
});
