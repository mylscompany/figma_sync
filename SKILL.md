---
name: figma-sync
description: >-
  Unified bidirectional Figma <-> Code AMOT engineering skill: (A) build and audit atomic
  4-page design systems and clickable prototypes in Figma (Rulebook, Core with Atoms/Molecules/Organisms/Templates,
  Icons, Interactive Prototype) with Light/Dark variables, MaxRects packing, and AMOT linter v5;
  (B) export full figma-spec/, reconcile 1-to-1 with code (100% component/token/icon/screen coverage),
  and run automated Playwright verification (computedStyle, --check-token-binding, childOverflow,
  rowAlignment, SVG text distortion, contentSlots, noDuplicateSlotText, side-by-side PNG).
  Triggers: "/figma-sync", "figma-sync", "port from figma", "check against figma",
  "figma prototype", "design system in figma", "перенеси из фигмы", "прототип в фигме",
  "сверь с фигмой", "дизайн-система в фигме", "синхронизация с фигмой".
---

# Figma Sync (`figma-sync`)

One portable skill for **bidirectional** Figma ↔ Code work on the **AMOT** (`Atom → Molecule → Organism → Template`) architecture:
- **Direction A — Product / Code → Figma:** build clean 4-page design systems and clickable prototypes on 100% atomic components and Light/Dark variables.
- **Direction B — Figma → Code:** batch-export full `figma-spec/`, reconcile 1-to-1 with code (`reconcile_figma_code.mjs`), generate parity checks, and run Playwright computed-style, token-binding, and content-slot verification.

> Code-side AMOT layer & CSS hygiene guards (`check_ui_amo_layers.mjs`, `check_css_tokens.mjs`, `check_backend_amo_layers.mjs`, `check_python_amo_layers.py`, `audit_amo.mjs`) live in the companion skill **`amo-architecture`** (`~/.claude/skills/amo-architecture`).

Scripts and references live next to this file (`./scripts/`, `./references/`, `./docs/`, `./examples/`).

**Requirements:** Figma MCP server (`use_figma`, `get_screenshot`), Node.js ≥ 22, Playwright installed in the *target project* for `compare_figma_css.mjs` (resolved via `--project-root`).

---

## Direction A · Design / Code → Figma

Before any mutating Figma MCP call, load `figma-use` (plus `figma-create-new-file`, `figma-generate-library`, `figma-generate-design` when relevant). Before the first `use_figma` call, read [references/figma-pitfalls-and-audit.md](./references/figma-pitfalls-and-audit.md).

### Hard rules for building in Figma
0. **Reference Design System First (when a base DS is provided):** inspect the reference DS's page template (`AppSidebar` + `MainPane { Topbar + ContentBody }`), `layout/*` spacing variables, and existing `COMPONENT_SET` axes before creating any screen or component. Reuse variant axes instead of inventing parallel components or hardcoded offsets.
1. **One 4-page file structure (AMOT):**
   - `00 · Rulebook` — `Primitives` palette, Light/Dark semantic tokens, `Inter` typography, spacing/shadows, single-owner scrollbar law, UX rules.
   - `01 · Design System · Core` — master components in labeled showcase cards: `01 · Atoms` (`AtomCard`, MUST include **`DS / Scrollbar`**), `02 · Molecules` (`MolCard`), `03 · Organisms` (`OrgCard`), **`04 · Templates`** (`TemplateCard` — contentless screen skeletons with layout slots), plus `Theme Preview (Light / Dark)`.
   - `02 · Icons` — one vector set, `20×20`, `strokeWeight = 1`, color bound to `color/icon/primary`. **Zero font/Unicode/emoji glyphs anywhere** — every icon in masters, buttons, links, cards, and instance overrides MUST be a vector `INSTANCE` from `02 · Icons`.
   - `03 · Interactive Prototype` — all screens and overlays with starting flows (`flowStartingPoints`). Every non-overlay screen (`w >= 900`) MUST sit on a **`Template` instance** from `04 · Templates`.
2. **Domain truth from the source, visual rules from the Rulebook** — no fake sections, no Lorem Ipsum.
3. **100% atomic** — one `DS / Badge` with a `Tone` axis, `strokeAlign = 'INSIDE'`, clone variants when extending a `COMPONENT_SET`, zero manual fills/borders on screen frames. Every design system **must** include `DS / Scrollbar` (`orientation: vertical | horizontal`, `state: default | hover`, `6px`, transparent track, thumb bound to `color/border` / `color/border-strong`, `radius/full`).
   - **Unified lists:** entity lists use ONE `DS / EntityListRow` molecule inside an Inset Grouped `DS / SectionCard` separated by `DS / Divider`.
   - **Core showcase cards:** every master on `01 · Core` sits in its own labeled card (`AtomCard` / `MolCard` / `OrgCard` / `TemplateCard`) with `HUG` on both axes and `clipsContent = false`.
4. **Light/Dark semantic variables** — 3 collections (`Primitives`, `Color [Light, Dark]`, `Spacing & Radius`), zero hard-coded hex.
5. **Mandatory post-change gate (after EVERY batch of Figma edits):** run BOTH scripts via `use_figma`:
   - [references/pack-core-maxrects.js](./references/pack-core-maxrects.js) on `01 · Design System · Core` (`totalOverlaps === 0`, `gap = 12px`).
   - [references/amo-linter.js](./references/amo-linter.js) **v5 (AMOT, 21 checks)** on `01 · Design System · Core` (`IS_CORE_PAGE = true`) and `03 · Interactive Prototype` (`IS_CORE_PAGE = false`) until **`gate.totalIssues === 0`** (checks `DS / Scrollbar`, `04 · Templates`, `coreImpurities` across Molecules/Organisms/Templates, `missingScreenTemplate`, BFS `unreachableScreens`, `deadNavTabs`, `childOverflow`, `clippedInnerHug`, `unicodeGlyphs`, `bareFieldLabels`).
   - **UX/UI gate before coding:** run independent UX (`ux-heuristics`) and UI (`emil-design-eng`) reviews on the prototype and review key screens via `get_screenshot` → `read_file`.

---

## Direction B · Figma → Code (1-to-1 Pixel + Token + Content Parity)

### 7 hard rules for porting
1. **Keep the Figma property tree — no CSS "by eye":**
   - `boundVariables` → CSS tokens (`var(--...)`) in `01-figma-tokens.css`.
   - `componentRef` (`INSTANCE`) → shared components in `02-figma-atoms.css`, `03-figma-molecules.css`, `04-figma-organisms.css`, `05-figma-templates.css`.
   - `DS / Scrollbar` → **one global** scrollbar rule in `02-figma-atoms.css`.
2. **Spec first — batch export FULL `figma-spec/` on EVERY sync (no depth cap):**
   - `tokens.json`: `./scripts/figma_export_tokens.js`
   - `icons.json`, `components.json` (`atoms`, `molecules`, `organisms`, `templates`), `screens.json` (`MAX_DEPTH = Infinity`): **`./scripts/figma_export_spec_suite.js`** (set `MODE = 'icons' | 'components' | 'screens'`).
   - Single-node inspection: `./scripts/figma_extract_spec.js`.
3. **Explicit absence is a requirement:** `effects: []` → `box-shadow: none`; visible `1px` divider → `border` on `var(--color-border-subtle)`.
4. **Validate `figma-spec/` and `parity-map.json` BEFORE coding:**
   ```powershell
   node ./scripts/validate_figma_spec.mjs --spec-dir "./figma-spec" --require-parity-map
   ```
   (Use `--legacy-no-templates` only for pre-AMOT legacy projects.)
5. **Reconcile 1-to-1 with code (STRICT — fails if coverage < 100%):**
   ```powershell
   node ./scripts/reconcile_figma_code.mjs --spec-dir "./figma-spec" --ui-dir "./ui" --css-dir "./styles"
   ```
   Enforces:
   - 100% of `tokens.json` (non-Primitives) declared in `01-figma-tokens.css`.
   - 100% of `icons.json` present in the code icon file with uniform `stroke-width`.
   - 100% of `components.json` (`atoms`, `molecules`, `organisms`, `templates`) exported in `ui/` (or `--atomic-registry`).
   - Every non-overlay screen in `screens.json` mapped in `parity-map.json`.
6. **Generate & run the Playwright gate (with runtime `--check-token-binding`):**
   ```powershell
   node ./scripts/generate_parity_checks.mjs --spec-dir "./figma-spec" --out-dir "./tmp/parity-checks"
   node ./scripts/compare_figma_css.mjs `
     --url "http://127.0.0.1:4173/#board" `
     --viewport "1440x900" `
     --wait-for ".org-card" `
     --checks "./tmp/parity-checks/parity-checks-board.json" `
     --screenshot "./tmp/live-board.png" `
     --figma-ref "./tmp/figma-board.png" `
     --side-by-side "./tmp/sbs-board.png" `
     --check-token-binding `
     --project-root "."
   ```
   Checks `EMPTY_CHECK`, `computedStyle`, `childOverflow`, `rowAlignment`, `SVG_DISTORTED_TEXT`, `contentSlots`, `noDuplicateSlotText`, `UNTOKENIZED_COLOR` (swaps CSS color tokens to `#7f00fe` after screenshots to catch any hardcoded colors), and composes the side-by-side PNG.
7. **Mandatory visual review + Content Slot Parity:** inspect `side-by-side` and `crop` PNGs of **populated** elements via `read_file`. Never replace slot meaning with placeholders.

## Install and test

```powershell
npm test
npm run install-skill
```
