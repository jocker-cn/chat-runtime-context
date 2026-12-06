#!/usr/bin/env node
/**
 * Static Validation Gate for Technical Talk HTML Decks
 * Usage: node .agents/skills/technical-talk-design/scripts/validate-deck.mjs <path-to-deck.html>
 *
 * Checks:
 * 1. Required deck shell & body attributes (data-lang, data-bilingual, #deckViewport)
 * 2. Unreplaced template placeholders
 * 3. Slide metadata completeness & bilingual attribute symmetry (when data-bilingual="true")
 * 4. Auto-wired architecture JSON validity & DOM data-node <-> edges/nodes ID consistency
 * 5. Per-slide content density warnings (prevents vertical 16:9 stage overflow)
 */

import fs from 'node:fs';
import path from 'node:path';

const targetPath = process.argv[2];
if (!targetPath) {
  console.error('Usage: node validate-deck.mjs <path-to-deck.html>');
  process.exit(2);
}

const resolved = path.resolve(targetPath);
if (!fs.existsSync(resolved)) {
  console.error(`[FAIL] File not found: ${resolved}`);
  process.exit(1);
}

const html = fs.readFileSync(resolved, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const errors = [];
const warnings = [];

// 1. Check unreplaced placeholders
if (html.includes('Slide Title Placeholder') || html.includes('Replace with actual slides.')) {
  errors.push('Found unreplaced placeholder slide content ("Slide Title Placeholder"). Populate real slides before delivery.');
}

// 2. Check body configuration
const bodyMatch = html.match(/<body\b([^>]*)>/i);
if (!bodyMatch) {
  errors.push('Missing <body> tag.');
}
const bodyAttrs = bodyMatch ? bodyMatch[1] : '';
const langMatch = bodyAttrs.match(/data-lang=["'](zh|en)["']/);
const bilingualMatch = bodyAttrs.match(/data-bilingual=["'](true|false)["']/);

if (!langMatch) {
  errors.push('<body> must specify data-lang="zh" or data-lang="en".');
}
if (!bilingualMatch) {
  errors.push('<body> must specify data-bilingual="true" or data-bilingual="false".');
}
const isBilingual = bilingualMatch?.[1] === 'true';

if (!html.includes('id="deckViewport"')) {
  errors.push('Missing <main ... id="deckViewport"> container.');
}

// 3. Extract <section class="slide"...> blocks
const slideRegex = /<section\b([^>]*class=["'][^"']*\bslide\b[^"']*["'][^>]*)>([\s\S]*?)<\/section>/gi;
const slides = [];
let match;
while ((match = slideRegex.exec(html)) !== null) {
  slides.push({ attrs: match[1], inner: match[2] });
}

if (slides.length === 0) {
  errors.push('No <section class="slide"> elements found inside the deck.');
}

slides.forEach((slide, idx) => {
  const num = idx + 1;
  const hasAttr = (name) => new RegExp(`${name}=["'][^"']+["']`).test(slide.attrs);

  if (isBilingual) {
    if (!hasAttr('data-chapter-zh') || !hasAttr('data-chapter-en')) {
      errors.push(`Slide ${num}: data-bilingual="true" requires both data-chapter-zh and data-chapter-en on <section class="slide">.`);
    }
    if (!hasAttr('data-title-zh') || !hasAttr('data-title-en')) {
      errors.push(`Slide ${num}: data-bilingual="true" requires both data-title-zh and data-title-en on <section class="slide">.`);
    }
    const zhBlocks = (slide.inner.match(/\blang-zh\b/g) || []).length;
    const enBlocks = (slide.inner.match(/\blang-en\b/g) || []).length;
    if (zhBlocks !== enBlocks) {
      warnings.push(`Slide ${num}: Asymmetric .lang-zh (${zhBlocks}) vs .lang-en (${enBlocks}) element count — verify no translation block was missed.`);
    }
  } else {
    if (!hasAttr('data-chapter') && !hasAttr('data-chapter-zh') && !hasAttr('data-chapter-en')) {
      errors.push(`Slide ${num}: Missing data-chapter="..." attribute.`);
    }
    if (!hasAttr('data-title') && !hasAttr('data-title-zh') && !hasAttr('data-title-en')) {
      errors.push(`Slide ${num}: Missing data-title="..." attribute.`);
    }
  }

  // Density checks
  const issueRows = (slide.inner.match(/\bissue-row\b/g) || []).length;
  if (issueRows > 5) {
    warnings.push(`Slide ${num}: Contains ${issueRows} .issue-row items (recommended <= 4–5). Consider splitting into two slides to avoid vertical overflow.`);
  }

  const rawLiCount = (slide.inner.match(/<li\b/gi) || []).length;
  const effectiveLiCount = isBilingual ? Math.ceil(rawLiCount / 2) : rawLiCount;
  if (effectiveLiCount > 14) {
    warnings.push(`Slide ${num}: High bullet density (~${effectiveLiCount} <li> items). Consider trimming text or splitting slides.`);
  }

  // 4. Validate .arch-diagram & .arch-config JSON inside this slide
  if (slide.inner.includes('arch-diagram')) {
    const domNodes = new Set();
    const nodeAttrRegex = /data-node=["']([^"']+)["']/g;
    let nm;
    while ((nm = nodeAttrRegex.exec(slide.inner)) !== null) {
      domNodes.add(nm[1]);
    }

    const cfgMatch = slide.inner.match(/<script[^>]*class=["'][^"']*arch-config[^"']*["'][^>]*>([\s\S]*?)<\/script>/i);
    if (!cfgMatch) {
      errors.push(`Slide ${num}: Contains .arch-diagram but is missing <script type="application/json" class="arch-config">.`);
    } else {
      try {
        const cfg = JSON.parse(cfgMatch[1]);
        if (!Array.isArray(cfg.edges)) {
          errors.push(`Slide ${num}: arch-config "edges" must be an array.`);
        } else {
          cfg.edges.forEach((e, eIdx) => {
            if (!domNodes.has(e.from)) {
              errors.push(`Slide ${num}: arch-config edge[${eIdx}].from ("${e.from}") has no matching [data-node="${e.from}"] element in HTML.`);
            }
            if (!domNodes.has(e.to)) {
              errors.push(`Slide ${num}: arch-config edge[${eIdx}].to ("${e.to}") has no matching [data-node="${e.to}"] element in HTML.`);
            }
          });
        }

        if (!cfg.nodes || typeof cfg.nodes !== 'object') {
          errors.push(`Slide ${num}: arch-config "nodes" must be an object mapping node IDs to inspector details.`);
        } else {
          for (const nodeId of domNodes) {
            const meta = cfg.nodes[nodeId];
            if (!meta) {
              errors.push(`Slide ${num}: DOM node [data-node="${nodeId}"] is missing its metadata entry in arch-config.nodes["${nodeId}"].`);
            } else if (isBilingual && (typeof meta.title !== 'object' || !meta.title.zh || !meta.title.en)) {
              warnings.push(`Slide ${num}: Node "${nodeId}" title in arch-config should be a { zh, en } object when data-bilingual="true".`);
            }
          }
        }
      } catch (err) {
        errors.push(`Slide ${num}: Invalid JSON in .arch-config — ${err.message}`);
      }
    }
  }
});

// 5. Report results
if (warnings.length > 0) {
  console.log(`\n[WARN] ${warnings.length} layout/i18n advisory note(s):`);
  warnings.forEach((w) => console.log(`  - ${w}`));
}

if (errors.length > 0) {
  console.error(`\n[FAIL] Deck validation failed with ${errors.length} error(s):`);
  errors.forEach((e) => console.error(`  ✖ ${e}`));
  process.exit(1);
}

console.log(`\n[PASS] Validated ${slides.length} slide(s) in ${path.basename(resolved)} (mode: ${isBilingual ? 'bilingual zh+en' : `single-lang ${langMatch?.[1]}`}).`);
