# Changelog

## 1.1.1 — 2026-12-26

- `scripts/reconcile_figma_code.mjs`: recognize `create*` / `render*` component factory exports (e.g. `createButton` for `DS / Button`) and accept `--app-*` / `--color-*` semantic token aliases in `tokenParity`.

## 1.1.0 — 2026-12-26

- Visual **AMOT** (`Atom -> Molecule -> Organism -> Template -> Screen`) support across `components.json`, `validate_figma_spec.mjs` (with `--legacy-no-templates` opt-out), `generate_parity_checks.mjs`, `examples/figma-spec/`, and `docs/figma-spec-format.md`.
- Added `scripts/figma_export_spec_suite.js` — deterministic batch exporter for `use_figma` (`MODE = 'icons' | 'components' | 'screens'`, `MAX_DEPTH = Infinity`).
- Added `scripts/reconcile_figma_code.mjs` — strict 1-to-1 coverage gate (fails if any token, icon, AMOT component, or screen is missing).
- Added `--check-token-binding` runtime alien-color swap in `scripts/compare_figma_css.mjs` and `color` / `lineHeight` / `includeBorder` / `includeLayout` support in `scripts/generate_parity_checks.mjs`.
- Upgraded `references/amo-linter.js` to **v5** (21 checks): `coreImpurities` for `04 · Templates`, `DS / Scrollbar` + `04 · Templates` presence on Core, screen Template usage, BFS `unreachableScreens`, and `deadNavTabs`.
- Added `truncated` and depth-pruned layout container rejection in `scripts/validate_figma_spec.mjs` and unlimited recursion in `scripts/figma_extract_spec.js`.
- Removed duplicate code-side AMO/CSS scripts (`check_ui_amo_layers.mjs`, `check_css_tokens.mjs`, `audit_figma_amo_sync.mjs`), now owned exclusively by companion skill [`mylscompany/amo-architecture`](https://github.com/mylscompany/amo-architecture).

## 1.0.0 — 2026-12-22

First public release.

- Skill instructions (`SKILL.md`) and Figma pitfalls reference translated to English; Russian triggers kept.
- `figma_export_tokens.js` now returns an object keyed by collection name, i.e. the `tokens.json` format the
  validator expects (previously an array that had to be reshaped by hand).
- `install-skill.mjs`: the installed name comes from `SKILL.md` (a clone into `figma_sync/` installs as
  `figma-sync`); targets that don't end with the skill name or overlap the source folder are refused, because the
  target is deleted before copying. Removed the unused `--copy` flag.
- Added `docs/figma-spec-format.md`, a complete `examples/figma-spec/` (replaces
  `references/parity-map.example.json`), a demo page under `examples/demo/`, and tests that keep the example valid.
- Added MIT license, CI (Node 22 and 24 on Linux and Windows), contributing guide.
- Requires Node.js ≥ 22: Node 20 is end-of-life and does not expand the `tests/*.test.mjs` glob on Windows.
