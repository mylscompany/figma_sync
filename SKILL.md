---
name: figma-sync
description: >-
  Unified bidirectional Figma <-> Code engineering skill: (A) build and audit atomic
  4-page design systems and clickable prototypes in Figma (Rulebook, Core, Icons,
  Interactive Prototype) with Light/Dark variables and AMO linter; (B) port approved
  Figma designs 1-to-1 to code with automated Playwright verification of CSS tokens,
  geometry, childOverflow, rowAlignment, SVG text distortion, semantic contentSlots,
  noDuplicateSlotText, and mandatory side-by-side PNG comparison.
  Triggers: "/figma-sync", "figma-sync", "port from figma", "check against figma",
  "figma prototype", "design system in figma", "перенеси из фигмы", "прототип в фигме",
  "сверь с фигмой", "дизайн-система в фигме", "синхронизация с фигмой".
---

# Figma Sync (`figma-sync`)

One portable skill for **bidirectional** work with Figma:
- **Direction A — Product / Code → Figma:** build clean 4-page design systems and clickable prototypes on a 100% atomic architecture.
- **Direction B — Figma → Code:** deterministic 1-to-1 port with automatic checks of geometry, styles, SVG text distortion, content meaning (`contentSlots`) and a "Figma | Live" side-by-side image.

Scripts and references live next to this file (`./scripts/`, `./references/`, `./docs/`, `./examples/`).

**Requirements:** the Figma MCP server (`use_figma`, `get_screenshot`) for everything that touches Figma; Node.js ≥ 22; Playwright installed in the *target project* for `compare_figma_css.mjs` (resolved via `--project-root`).

---

## Direction A · Design / Code → Figma

Before any mutating Figma MCP call, load `figma-use` (plus `figma-create-new-file`, `figma-generate-library`, `figma-generate-design` when relevant). Before the first `use_figma` call, read [references/figma-pitfalls-and-audit.md](./references/figma-pitfalls-and-audit.md).

### 5 hard rules for building in Figma
1. **One 4-page file structure:**
   - `00 · Rulebook` — `Primitives` palette, Light/Dark semantic tokens, `Inter` typography, spacing/shadows, UX rules.
   - `01 · Design System · Core` — master components (`Atoms`, `Molecules`, `Organisms`) and `Theme Preview (Light / Dark)`.
   - `02 · Icons` — one vector set, `20×20`, `strokeWeight = 1`, color bound to `color/icon/primary`.
   - `03 · Interactive Prototype` — all screens and overlays with starting flows (`flowStartingPoints`).
2. **Domain truth from the source, visual rules from the Rulebook** — no fake sections, no Lorem Ipsum.
3. **100% atomic** — one `DS / Badge` with a `Tone` axis, `strokeAlign = 'INSIDE'`, clone variants when extending a `COMPONENT_SET`, zero manual fills/borders on screen frames. Every design system **must** include a **`DS / Scrollbar`** atom (`orientation: vertical | horizontal`, `state: default | hover`, `6px` thickness, transparent track, thumb bound to `color/border` / `color/border-strong`, `radius/full`) in `01 · Design System · Core` plus a single-owner scrollbar law in `00 · Rulebook`.
4. **Light/Dark semantic variables** — 3 collections (`Primitives`, `Color [Light, Dark]`, `Spacing & Radius`), zero hard-coded hex.
5. **Deterministic 2D packing + audit + visual review (after EVERY batch of Figma changes):** before reporting completion or exporting `figma-spec/` — not only on initial build — run BOTH scripts via `use_figma`:
   - [references/pack-core-maxrects.js](./references/pack-core-maxrects.js) on `01 · Design System · Core` (2D MaxRects Best-Top-Left bin-packing across `areaDesc`, `heightDesc`, `maxSideDesc`, `gap = 12px`; target: `totalOverlaps === 0`, no shelf holes).
   - [references/amo-linter.js](./references/amo-linter.js) on both `01 · Design System · Core` (`IS_CORE_PAGE = true`) and `03 · Interactive Prototype` (`IS_CORE_PAGE = false`) (target: `gate.totalIssues === 0`).
   Then review key screens via `get_screenshot` → `read_file`.

---

## Direction B · Figma → Code (1-to-1 Pixel + Content Parity)

### 7 hard rules for porting
1. **Keep the Figma property tree — no CSS "by eye":**
   - `boundVariables` → CSS tokens (`var(--...)`) in `01-figma-tokens.css`.
   - `componentRef` (`INSTANCE`) → shared components in `02-figma-atoms.css`, `03-figma-molecules.css`, `04-figma-organisms.css`.
   - `DS / Scrollbar` → **one global** scrollbar rule in `02-figma-atoms.css` (`*` + `::-webkit-scrollbar*`, `scrollbar-width: thin`); local `scrollbar-*` overrides in `03-figma-molecules.css` and `04-figma-organisms.css` are forbidden.
2. **Spec first:** extract the spec with `./scripts/figma_export_tokens.js` and `./scripts/figma_extract_spec.js` (including `fontFamily`, `fontSize`, `fontWeight`, `lineHeight`, `letterSpacing`, `effects`, `boundVars`, `componentRef`). Assemble `figma-spec/` as described in [docs/figma-spec-format.md](./docs/figma-spec-format.md).
3. **Explicit absence is a requirement:** `effects: []` → `box-shadow: none`; a visible `1px` divider → `border` on `var(--color-border-subtle)`.
4. **Validate `figma-spec/` and `parity-map.json` BEFORE writing code:**
   ```powershell
   node ./scripts/validate_figma_spec.mjs --spec-dir "./figma-spec" --require-parity-map
   ```
   Do not start the layout if the export is an empty stub or `parity-map.json` references components that do not exist.
5. **Automatic gate with no "silently empty" checks:**
   Generate checks for **all** screens from `parity-map.json` and `components.json` (complete example: [examples/figma-spec/](./examples/figma-spec/)):
   ```powershell
   node ./scripts/generate_parity_checks.mjs --spec-dir "./figma-spec" --out-dir "./tmp/parity-checks"
   ```
   Then run `./scripts/compare_figma_css.mjs` on every route from `manifest.json`:
   ```powershell
   node ./scripts/compare_figma_css.mjs `
     --url "http://127.0.0.1:4173/#board" `
     --viewport "1440x900" `
     --wait-for ".org-card" `
     --checks "./tmp/parity-checks/parity-checks-board.json" `
     --screenshot "./tmp/live-board.png" `
     --figma-ref "./tmp/figma-board.png" `
     --side-by-side "./tmp/sbs-board.png" `
     --project-root "."
   ```
   Checked automatically:
   - `EMPTY_CHECK` — a check without `expect`/`expected`, `contentSlots` or `rowSelector` fails.
   - `computedStyle` (supports `expect`/`expected`, `approx`, `not`, `0.05px` tolerance for px values).
   - `childOverflow: 0` and `rowAlignment: 0` / `rowTypographyParity`.
   - `SVG_DISTORTED_TEXT` — fails when an `<svg>` containing `<text>` has `preserveAspectRatio="none"`.
   - `contentSlots` — `SLOT_MISSING`, `SLOT_EMPTY`, `SLOT_EXACT_MISMATCH`, `SLOT_PATTERN_MISMATCH`, `SLOT_FORBIDDEN_TEXT`.
   - `noDuplicateSlotText` — catches duplicated placeholders such as `P100` + `P100`.
   - `scrollIntoView: true` — scrolls off-screen elements into view before measuring and `crop`.
   - `--figma-ref` + `--side-by-side` — composes the Figma reference and the live screenshot side by side via Playwright (no extra libraries).
6. **Mandatory visual review of the "Figma | Live" image:** never report "done" without viewing the `side-by-side` image and close-up `crop`s of **populated** elements via `read_file`.
7. **Information & content slot parity (never replace slot meaning):** if a Figma slot shows the latest model, a token sum `Σ ...M · ...m` or a `score`, the code must show exactly that data (or restore it from logs/DB), not a placeholder.

---

## Frontend code audit (AMO layers and CSS tokens)

Besides the Figma side (`./references/amo-linter.js`) and Playwright parity (`./scripts/compare_figma_css.mjs`), three portable scripts audit frontend code:

```powershell
# 1. AMO layers (atoms -> molecules -> organisms -> screens) and no raw controls in screens/
node ./scripts/check_ui_amo_layers.mjs --ui-dir "./ui"

# 2. CSS token hygiene (undeclared var(--*), raw hex outside the tokens file, --check-dead-classes)
node ./scripts/check_css_tokens.mjs --css-dir "./styles"

# 3. Combined Figma <-> Frontend AMO audit (spec + parity-map + AMO layers + CSS + export coverage)
node ./scripts/audit_figma_amo_sync.mjs --spec-dir "./figma-spec" --ui-dir "./ui" --css-dir "./styles" --require-parity-map
```

## Install and test

```powershell
# Test all skill scripts
npm test

# Install into ~/.agents/skills/figma-sync and ~/.claude/skills/figma-sync
npm run install-skill
```
