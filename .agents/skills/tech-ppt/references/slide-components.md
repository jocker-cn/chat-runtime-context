# Slide Components & i18n Reference

This reference contains exact copy-pasteable HTML snippets for all 9 engineering slide layouts supported by `resources/base-template.html`, along with the 3 internationalization (i18n) modes.

---

## 1. Internationalization (i18n) Modes

Configure `<body ...>` attributes first:

### Mode A: Chinese Only (`zh`)
```html
<body data-lang="zh" data-bilingual="false" data-theme="light" data-mode="slide" data-fragments="off" data-scale="normal">
```
- All UI chrome (buttons, keyboard hints, overview modal, speaker notes header) renders in **Chinese** automatically.
- The `🌐` language toggle button hides automatically (`data-bilingual="false"`).
- Write plain Chinese text and standard slide attributes: `data-chapter="现状诊断" data-title="核心瓶颈分析" data-notes="..."`.

### Mode B: English Only (`en`)
```html
<body data-lang="en" data-bilingual="false" data-theme="light" data-mode="slide" data-fragments="off" data-scale="normal">
```
- All UI chrome renders in **English** automatically (`← Prev`, `Next →`, `☷ Overview`, `📝 Notes`, `🔠 Large Text`).
- Write plain English text and standard slide attributes: `data-chapter="Diagnosis" data-title="Core Bottlenecks" data-notes="..."`.
- Keep titles concise (≤ 10–12 words) so English words wrap cleanly without crowding.

### Mode C: Live Switchable Bilingual (`zh` + `en`)
```html
<body data-lang="zh" data-bilingual="true" data-theme="light" data-mode="slide" data-fragments="off" data-scale="normal">
```
- Activates the top-right `🌐 EN / 中文` button (and keyboard shortcut `L`).
- Use **three lightweight primitives** for bilingual content:
  1. **Slide attributes**:
     ```html
     <section class="slide"
       data-chapter-zh="现状诊断" data-chapter-en="Diagnosis"
       data-title-zh="核心痛点定位" data-title-en="Root-Cause Diagnosis"
       data-notes-zh="中文演讲提示" data-notes-en="English speaker notes">
     ```
  2. **Short plain-text labels** (`[data-zh][data-en]`):
     ```html
     <h2 class="slide-title" data-zh="目前项目核心痛点" data-en="Current Pain Points">目前项目核心痛点</h2>
     ```
  3. **Rich HTML blocks** containing `<strong>`, `<code>`, or `<ul>` lists (`.lang-zh` / `.lang-en` pair):
     ```html
     <p class="lang-zh">主事务内调用 <code class="mono">CreditRPC</code> 导致阻塞。</p>
     <p class="lang-en">Calling <code class="mono">CreditRPC</code> inside the DB transaction blocks threads.</p>
     ```
  4. **Architecture JSON nodes**: every translatable field (`badge`, `effort`, `title`, `desc`, `points`) accepts `{ "zh": ..., "en": ... }`.

---

## 2. Standard Slide Shell & Density Rules

Every slide lives inside `<main class="deck-viewport" id="deckViewport">`:

```html
<section class="slide" data-chapter="章节短名" data-title="本页标题" data-notes="给演讲者的口播要点">
  <div class="slide-header">
    <div class="slide-eyebrow">English Section Tag</div>
    <h2 class="slide-title">一句话点明本页核心结论的标题</h2>
    <p class="slide-subtitle">补充背景、数据来源或边界条件（控制在 1~2 行内）。</p>
  </div>

  <div class="slide-body">
    <!-- 放入下方任意组件积木 -->
  </div>
  <!-- 不要手写 .slide-footer！运行时会自动生成章节名 + 01 / N 页码 -->
</section>
```

**Density Limits (Prevent Vertical Overflow)**:
- Maximum **4** `.issue-row` items per slide (split into 2 slides if you have 5–8 issues).
- Maximum **5** rows in `.matrix-table`.
- Maximum **4** bullets per `.compare-panel` or `.phase-card`.
- Add `class="frag"` on cards/rows that benefit from step-by-step reveal when `✨ Step` mode is enabled.

---

## 3. The 9 Canonical Slide Patterns

### Pattern 1: Cover & Executive KPIs
Use for Slide 1. Lead with crisp scope + 3 or 4 measurable outcome metrics (`.grid-3` or `.grid-4`).

```html
<section class="slide" data-chapter="总览" data-title="封面：方案总览" data-notes="一句话说明为什么要做、预期拿到什么量化结果。">
  <div style="margin-top: 8px;">
    <div style="display: flex; gap: 8px; align-items: center; margin-bottom: 14px;">
      <span class="badge badge-info">Architecture RFC</span>
      <span class="badge badge-new">2026 Q4</span>
      <span style="font-size: 12px; color: var(--ppt-text-muted);">Author / Team</span>
    </div>
    <h1 style="font-size: calc(34px * var(--ppt-scale)); font-weight: 800; line-height: 1.22; max-width: 880px;">
      主标题：项目核心问题治理与演进方案
    </h1>
    <p style="font-size: calc(15px * var(--ppt-scale)); color: var(--ppt-text-secondary); margin-top: 12px; max-width: 780px; line-height: 1.62;">
      副标题：简述当前面临的核心瓶颈、拟新增的关键功能模块以及分阶段落地路径。
    </p>
  </div>

  <div>
    <div style="font-size: 11.5px; font-weight: 650; color: var(--ppt-text-muted); margin-bottom: 10px; text-transform: uppercase;">
      Target Outcomes
    </div>
    <div class="grid-4">
      <div class="metric-card frag">
        <div class="metric-label">核心指标名称</div>
        <div class="metric-value mono">
          95ms <span class="metric-trend" style="color: var(--ppt-success);">↓ 78%</span>
        </div>
      </div>
      <!-- Repeat up to 4 metric-cards -->
    </div>
  </div>
</section>
```

### Pattern 2: Severity Issue Diagnosis Matrix (`P0` / `P1` / `P2`)
Use to present current project bugs, tech debt, or bottlenecks with code-level root causes.

```html
<div class="issue-list">
  <!-- severity-high (red) | severity-med (amber) | severity-low (blue) -->
  <div class="issue-row severity-high frag">
    <div>
      <span class="badge badge-p0">P0 · 性能瓶颈</span>
      <div style="font-weight: 650; margin-top: 5px;">问题短标题</div>
    </div>
    <div>
      <div class="issue-col-label">Symptom</div>
      <div>线上观测到的具体现象与指标劣化数据</div>
    </div>
    <div>
      <div class="issue-col-label">Root Cause</div>
      <div>指向具体类/方法的架构或代码根因（如 <code class="mono">Service.ts</code>）</div>
    </div>
    <div>
      <div class="issue-col-label">Remediation</div>
      <div style="color: var(--ppt-primary); font-weight: 650;">对应的解决策略</div>
    </div>
  </div>
</div>
```

### Pattern 3: Interactive Incident / Request Sequence Flow
Use to walk through a multi-step bug reproduction, race condition, or end-to-end request lifecycle.

```html
<div class="seq-lanes">
  <!-- Add .danger-step on failure/bottleneck stages -->
  <div class="seq-step active-step" data-seq-detail="点击步骤 1 时在底部横幅展示的完整技术剖析说明。">
    <div style="display: flex; justify-content: space-between; align-items: center;">
      <span class="seq-num mono">1</span>
      <span class="seq-actor">Actor / Service</span>
    </div>
    <div style="font-weight: 700; font-size: 14px;">步骤标题</div>
    <div class="card-desc">简述该阶段发生的动作与耗时。</div>
  </div>
  <!-- Up to 4 steps in .seq-lanes -->
</div>
<div class="callout-bar">
  <span><strong>🔍 Stage Detail: </strong><span id="seqDetailText">默认展示第 1 步详情</span></span>
  <span class="badge badge-info">Click Cards</span>
</div>
```
*(For bilingual mode, put `data-seq-detail-zh="..." data-seq-detail-en="..."` on each `.seq-step`.)*

### Pattern 4: Multi-Option Trade-off Matrix
Use to justify architectural decisions against alternatives. Add `class="col-rec"` on the recommended `<th>` and `<td>` cells.

```html
<div class="matrix-wrap">
  <table class="matrix-table">
    <thead>
      <tr>
        <th style="width: 18%;">评估维度</th>
        <th style="width: 26%;">方案 A：保守修补</th>
        <th class="col-rec" style="width: 30%;">★ 方案 B：推荐方案</th>
        <th style="width: 26%;">方案 C：激进重写</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>核心痛点解决度</strong></td>
        <td><span class="badge badge-p1">部分缓解</span> 说明原因</td>
        <td class="col-rec"><span class="badge badge-ok">彻底根治</span> 说明核心优势</td>
        <td><span class="badge badge-ok">彻底根治</span> 但代价过高</td>
      </tr>
    </tbody>
  </table>
</div>
```

### Pattern 5: Before vs. After Split + Rollback Callout
Use to contrast legacy behavior vs. proposed remediation and highlight rollout safety.

```html
<div class="grid-2">
  <div class="compare-panel compare-before frag">
    <div style="display: flex; justify-content: space-between; align-items: center;">
      <strong style="font-size: 15px; color: var(--ppt-danger);">✕ Before：现状痛点架构</strong>
      <span class="badge badge-p0 mono">现状指标</span>
    </div>
    <ul class="bullet-list">
      <li><span class="bullet-dot" style="color: var(--ppt-danger);"></span><span><strong>痛点 1：</strong>具体描述</span></li>
    </ul>
  </div>

  <div class="compare-panel compare-after frag">
    <div style="display: flex; justify-content: space-between; align-items: center;">
      <strong style="font-size: 15px; color: var(--ppt-success);">✓ After：改造后目标态</strong>
      <span class="badge badge-ok mono">目标指标</span>
    </div>
    <ul class="bullet-list">
      <li><span class="bullet-dot" style="color: var(--ppt-success);"></span><span><strong>改进 1：</strong>具体描述</span></li>
    </ul>
  </div>
</div>

<div class="callout-bar">
  <div><strong>🛡️ 灰度与回滚兜底：</strong>说明特性开关、双写验证与一键回切策略。</div>
  <span class="badge badge-ok">Zero Downtime</span>
</div>
```

### Pattern 6: Auto-Wired DOM Orthogonal Architecture Diagram
**Never hand-write SVG coordinates.** Declare 3 (or 2/4) `.arch-col` columns with `[data-node="<id>"]` boxes and a JSON `.arch-config` block; the runtime automatically calculates box bounds and renders rounded orthogonal arrows.

```html
<div class="arch-split">
  <div class="arch-diagram">
    <svg class="arch-wires"></svg>
    <div class="arch-columns">
      <div class="arch-col">
        <div class="arch-col-header">Layer 1</div>
        <div class="arch-box selected" data-node="ingress">
          <div class="arch-box-tag" style="color: var(--ppt-text-muted);">Existing</div>
          <div class="arch-box-name">API Gateway</div>
        </div>
      </div>
      <div class="arch-col">
        <div class="arch-col-header">Layer 2</div>
        <!-- Use .is-new (purple) for new features, .is-refactor (blue) for refactored modules -->
        <div class="arch-box is-new" data-node="engine">
          <div class="arch-box-tag" style="color: var(--ppt-purple);">★ NEW</div>
          <div class="arch-box-name">New Feature Module</div>
        </div>
      </div>
      <div class="arch-col">
        <div class="arch-col-header">Layer 3</div>
        <div class="arch-box is-refactor" data-node="store">
          <div class="arch-box-tag" style="color: var(--ppt-primary);">Refactored</div>
          <div class="arch-box-name">Core Storage</div>
        </div>
      </div>
    </div>

    <script type="application/json" class="arch-config">
      {
        "edges": [
          { "from": "ingress", "to": "engine" },
          { "from": "engine", "to": "store" }
        ],
        "nodes": {
          "ingress": {
            "badge": "Existing",
            "badgeClass": "badge-muted",
            "effort": "0d",
            "title": "API Gateway",
            "desc": "Module responsibility description.",
            "points": ["Key point 1", "Key point 2"]
          },
          "engine": {
            "badge": "★ New Module",
            "badgeClass": "badge-new",
            "effort": "Est: 5d",
            "title": "New Feature Module",
            "desc": "What this new module solves.",
            "points": ["Mechanism 1", "Mechanism 2"]
          },
          "store": {
            "badge": "Refactored",
            "badgeClass": "badge-info",
            "effort": "Est: 3d",
            "title": "Core Storage",
            "desc": "Schema or query changes.",
            "points": ["Change 1", "Change 2"]
          }
        }
      }
    </script>
  </div>

  <div class="arch-inspector">
    <div>
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
        <span class="badge badge-new arch-inspector-badge"></span>
        <span class="mono arch-inspector-effort" style="font-size: 11.5px; color: var(--ppt-text-muted);"></span>
      </div>
      <h3 class="arch-inspector-title" style="font-size: calc(17px * var(--ppt-scale)); font-weight: 750; margin-bottom: 8px;"></h3>
      <p class="card-desc arch-inspector-desc"></p>
    </div>
    <div style="border-top: 1px solid var(--ppt-border); padding-top: 12px;">
      <div style="font-size: 11.5px; font-weight: 650; color: var(--ppt-text-muted); margin-bottom: 8px;" data-zh="关键设计要点" data-en="Key Design Points">关键设计要点</div>
      <ul class="bullet-list arch-inspector-points"></ul>
    </div>
  </div>
</div>
```

### Pattern 7: Repository Impact Tree
Use to ground the proposal in actual project directories (`+ NEW`, `~ MOD`, `- DEL`, `[KEEP]`).

```html
<div class="grid-2" style="align-items: stretch;">
  <div class="repo-tree mono">
    <div class="tree-row"><span>📁 src/</span><span style="color:#64748b;">Project Root</span></div>
    <div class="tree-row"><span>├── 📁 api/</span><span style="color:#94a3b8; font-size:11px;">[KEEP]</span></div>
    <div class="tree-row"><span>├── 📁 plugins/</span><span class="tree-tag-new">+ NEW 新增扩展层</span></div>
    <div class="tree-row"><span>├── 📄 core/Processor.ts</span><span class="tree-tag-mod">~ MOD 精简重构</span></div>
    <div class="tree-row"><span>└── 📄 legacy/OldHelper.ts</span><span class="tree-tag-del">- DEL 废弃下线</span></div>
  </div>
  <div style="display: flex; flex-direction: column; gap: 12px;">
    <div class="card">
      <div class="card-title"><span>模块边界与依赖规则</span><span class="badge badge-info">Boundary</span></div>
      <p class="card-desc">解释目录拆分后的单向依赖约束与团队协作收益。</p>
    </div>
  </div>
</div>
```

### Pattern 8: Code Diff & Contract Viewer
Use `.diff-del` / `.diff-add` for red/green Git-style diffs and `[data-copy-target]` for copyable code contracts. Remember to HTML-escape `<` as `&lt;` and `>` as `&gt;` inside `<code>`.

```html
<div class="grid-2" style="align-items: stretch;">
  <div class="code-panel">
    <div class="code-topbar"><span class="mono">src/core/Service.ts (Diff)</span></div>
    <pre class="code-pre"><code><span class="diff-del">- await legacySyncCall();</span>
<span class="diff-add">+ await pluginBus.dispatch(ctx);</span></code></pre>
  </div>
  <div class="code-panel">
    <div class="code-topbar">
      <span class="mono">src/plugins/new-feature.ts</span>
      <button class="copy-code-btn" data-copy-target="codeBlock1">Copy</button>
    </div>
    <pre class="code-pre" id="codeBlock1"><code>export const NewFeaturePlugin = { /* ... */ };</code></pre>
  </div>
</div>
```

### Pattern 9: Phased Evolution Roadmap & DoD
Use `.grid-3` (or `.grid-2`) with `.phase-card`, `.phase-card.phase-2`, `.phase-card.phase-3` and explicit **Definition of Done (DoD)** exit criteria.

```html
<div class="grid-3">
  <div class="phase-card frag">
    <div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
        <span class="badge badge-info mono">Phase 1 · W1–W2</span>
        <span style="font-size: 11.5px; color: var(--ppt-text-muted);">阶段定位</span>
      </div>
      <h3 style="font-size: calc(16px * var(--ppt-scale)); font-weight: 750; margin-bottom: 10px;">阶段一核心目标</h3>
      <ul class="bullet-list">
        <li><span class="bullet-dot" style="color: var(--ppt-primary);"></span><span>关键交付动作 1</span></li>
      </ul>
    </div>
    <div style="padding-top: 10px; border-top: 1px dashed var(--ppt-border); font-size: 12px;">
      <strong>🎯 DoD：</strong>
      <div style="color: var(--ppt-text-secondary); margin-top: 3px;">可量化的验收标准</div>
    </div>
  </div>
</div>
```
