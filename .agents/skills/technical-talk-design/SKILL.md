---
name: technical-talk-design
description: >-
  Designs the argument and storyboard for engineering talks, restructures existing drafts, and generates self-contained, interactive HTML slide decks (PPTs) for technical presentations,
  architecture reviews (RFCs), project bottleneck diagnosis, new feature proposals, and
  evolution roadmaps with full Chinese/English (i18n) support. Use this skill whenever the
  user asks to build an HTML PPT, presentation deck, technical proposal slides, architecture
  evolution walkthrough, or project issue & remediation report.
---

# Technical Talk Design (`technical-talk-design`)

Produces zero-dependency, single-file `.html` technical slide decks tailored for engineering reviews: diagnosing current codebase pain points, comparing trade-offs, showcasing planned features via auto-wired interactive architecture topologies, and presenting phased roadmaps.

## Resources in This Skill

- **Base Skeleton**: [resources/base-template.html](./resources/base-template.html) — Copy this skeleton and replace the `<!-- SLIDES_START --> ... <!-- SLIDES_END -->` block. Never strip the CSS tokens or bottom runtime `<script>`.
- **Component & i18n Reference**: [references/slide-components.md](./references/slide-components.md) — **Read this before writing slides** to get exact HTML patterns for all 9 slide types and the 3 i18n modes.
- **Complete Bilingual Example**: [examples/bilingual-rfc-demo.html](./examples/bilingual-rfc-demo.html) — Full 9-slide ZH/EN reference implementation.
- **Validation Script**: [scripts/validate-deck.mjs](./scripts/validate-deck.mjs) — Mandatory check to run on every generated `.html` file before finishing.

---

## Step-by-Step Workflow

### 1. Gather Codebase Evidence & Clarify Scope
- If the presentation is about an existing repository in the workspace, inspect real directory structures, key classes/services, LOC sizes, dependencies, and bottlenecks first. Cite real file paths (`<code class="mono">src/...</code>`) rather than generic placeholders.
- Determine the **Language / i18n Mode**:
  - **Chinese (`zh`)**: User prompts in Chinese and does not ask for bilingual switching → `<body data-lang="zh" data-bilingual="false" ...>`.
  - **English (`en`)**: User prompts in English or requests an English deck → `<body data-lang="en" data-bilingual="false" ...>`.
  - **Switchable Bilingual (`zh` + `en`)**: User asks for i18n, bilingual, or Chinese/English toggleable slides → `<body data-lang="zh" data-bilingual="true" ...>` (activates the topbar `🌐 EN / 中文` button and `L` shortcut).

### 2. Design the talk before selecting a layout

Read [Engineering talk design](references/talk-design.md). Identify the audience, their question, and the evidence that answers it. Draft assertion titles and speaker transitions before choosing components. For an existing HTML draft, map each slide to the new argument and retain its supported examples. For partial decks, outline the full arc privately and build through the first resolved question.

### Select layouts after the storyboard
Read [references/slide-components.md](./references/slide-components.md) for implementation patterns. The following are optional sequences. Use only patterns the evidence and speaking goal justify. A technical walkthrough can open with a concrete question and omit KPIs, severity ratings and roadmaps:

| Presentation Goal | Recommended Slide Sequence (from `slide-components.md`) |
| :--- | :--- |
| **Full Architecture Evolution / RFC** | 1. Cover & KPIs → 2. Issue Matrix → 3. Sequence Replay → 4. Trade-off Matrix → 5. Before/After → 6. Auto-Wired Architecture → 7. Repo Impact Tree → 8. Code Diff → 9. Phased Roadmap |
| **New Feature Proposal** | 1. Cover & Target KPIs → 2. Current Gap / Motivation → 4. Option Trade-offs → 6. Auto-Wired Target Architecture → 7. Repo Impact Tree → 8. API/Plugin Code Contract → 9. Delivery Milestones |
| **Incident / Tech-Debt Remediation** | 1. Cover & SLA Impact → 2. Severity Issue Matrix → 3. Incident Sequence Replay → 5. Before/After Split + Rollback Plan → 8. Key Fix Diff → 9. Stabilization Roadmap |

### 3. Authoring & i18n Rules
1. **Zero Manual Page Numbers or Nav Pills**: Never hardcode `.chapter-pill` buttons or `.slide-footer` elements. The runtime automatically scans `<section class="slide">` attributes and builds the top chapter bar, overview grid (`G`), and `01 / N` footers.
2. **Zero Hand-Calculated SVG Coordinates**: For architecture diagrams (Pattern 6), always use `.arch-columns` + `[data-node="<id>"]` DOM boxes paired with `<script type="application/json" class="arch-config">`. The built-in geometry engine routes rounded orthogonal arrows automatically across viewport and language changes.
3. **Typography & Technical Terms in i18n**:
   - Keep code identifiers, file paths, protocol names (`gRPC`, `Outbox`, `TraceID`), and SLA metrics (`P99`, `QPS`, `MTTR`) inside `<code class="mono">` without awkward literal translation.
   - Escape `<` and `>` as `&lt;` and `&gt;` inside `<pre><code>` blocks (e.g., `Promise&lt;Result&gt;`, `P99 &lt; 95ms`).
   - Respect per-slide density limits (≤ 4 `.issue-row`s, ≤ 5 table rows, ≤ 4 bullets per card); split dense content across two slides sharing the same `data-chapter` name.

### 4. Validate the Generated HTML (Mandatory Gate)
Run the validation script via `run_command`:

```powershell
node .agents/skills/technical-talk-design/scripts/validate-deck.mjs <path-to-generated-deck.html>
```

- Fix all `[FAIL]` errors (broken `.arch-config` JSON, mismatched `data-node` IDs, missing bilingual attributes) and address `[WARN]` overflow advisories before delivering.

### 5. Deliver & Preview
- Save the final `.html` file to the user's requested workspace path (e.g., `docs/slides/<topic>-deck.html`).
- In Antigravity, also write a copy to the conversation's Artifact Directory with `ArtifactMetadata` (`UserFacing: true`, `RequestFeedback: false`) and include `<agent-embed src="file:///<artifact_path>/<filename>.html"></agent-embed>` in your reply so the user can preview and click through the deck immediately in chat.
