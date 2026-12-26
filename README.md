# figma-sync

**Make AI coding agents prove that the UI matches Figma — with numbers, not "looks good to me".**

`figma-sync` is an agent skill (Claude Code, Codex, Antigravity, any `SKILL.md`-compatible agent) plus a small
zero-dependency Node.js toolkit for working with Figma in both directions:

- **Figma → Code.** Export the Figma property tree (bound variables, component instances, typography, effects),
  validate it, generate computed-style checks for every screen, and run them in Playwright. The gate fails on CSS
  drift, child overflow, misaligned rows, distorted SVG text, and — unusually — on *wrong content*: empty slots,
  placeholder text, duplicated fallback values.
- **Code / Product → Figma.** A rulebook for building atomic, Light/Dark-tokenized design systems and clickable
  prototypes through the Figma MCP, a read-only 14-check linter that runs inside Figma, and a list of hard-won
  Figma Plugin API pitfalls.

## Why

Agents porting a design tend to write CSS "by eye", invent local overrides, and replace real data with
placeholders. Screenshot diffs catch some of it, late and noisily. `figma-sync` turns the Figma spec into
deterministic assertions on `getComputedStyle()` and on the text inside each content slot, and refuses checks that
cannot fail (`EMPTY_CHECK`), so "all green" actually means something.

## What's inside

| Path | What it does |
|---|---|
| [`SKILL.md`](SKILL.md) | Agent instructions: 5 rules for building in Figma, 7 rules for porting to code. |
| [`scripts/figma_export_tokens.js`](scripts/figma_export_tokens.js) | `use_figma` snippet: variable collections → `tokens.json`. |
| [`scripts/figma_export_spec_suite.js`](scripts/figma_export_spec_suite.js) | `use_figma` batch exporter: `02 · Icons` → `icons.json`, `01 · Core` → `components.json` (AMOT), `03 · Prototype` → full `screens.json`. |
| [`scripts/figma_extract_spec.js`](scripts/figma_extract_spec.js) | `use_figma` snippet: single node tree with `boundVars`, `componentRef`, typography, effects (`MAX_DEPTH = Infinity`). |
| [`scripts/validate_figma_spec.mjs`](scripts/validate_figma_spec.mjs) | Rejects stub exports, truncated trees, missing `templates` bucket, and broken references. |
| [`scripts/reconcile_figma_code.mjs`](scripts/reconcile_figma_code.mjs) | Strict 1-to-1 gate: 100% coverage of tokens, icons, AMOT components, and screens between Figma and code. |
| [`scripts/generate_parity_checks.mjs`](scripts/generate_parity_checks.mjs) | Builds `parity-checks-<route>.json` + `manifest.json` from the spec (including `templates`). |
| [`scripts/compare_figma_css.mjs`](scripts/compare_figma_css.mjs) | Playwright gate: computed styles, `--check-token-binding`, overflow, row alignment, content slots, SVG text, side-by-side PNG. |
| [`references/amo-linter.js`](references/amo-linter.js) | Read-only Figma AMOT linter v5 (21 checks) to run via `use_figma`. |
| [`references/pack-core-maxrects.js`](references/pack-core-maxrects.js) | Deterministic 2D MaxRects bin-packing for `01 · Design System · Core`. |
| [`references/figma-pitfalls-and-audit.md`](references/figma-pitfalls-and-audit.md) | Figma Plugin API gotchas and a prototype audit checklist. |
| [`docs/figma-spec-format.md`](docs/figma-spec-format.md) | The `figma-spec/` contract. |
| [`examples/`](examples/) | A complete valid `figma-spec/` and a demo page that passes the gate. |

## Requirements

- Node.js ≥ 22. The scripts use only the Node standard library.
- [Playwright](https://playwright.dev) installed in the **project under test** (`compare_figma_css.mjs` resolves
  `@playwright/test` or `playwright` from `--project-root`).
- For anything that touches Figma: the official Figma MCP server (`use_figma`, `get_screenshot`). The skill also
  expects Figma's companion skills such as `figma-use` to be available to the agent.

## Install the skill

```bash
git clone https://github.com/mylscompany/figma_sync.git
cd figma_sync
npm test                 # unit tests, no network, no browser
npm run install-skill    # copies to ~/.agents/skills/figma-sync and ~/.claude/skills/figma-sync
# or: node scripts/install-skill.mjs --target /path/to/skills/figma-sync
```

The installed folder is named after `name:` in `SKILL.md`, regardless of the clone folder name. The installer
replaces the target folder, so it refuses targets that don't end with `figma-sync` or that overlap the source.

## Try the gate in two minutes

```bash
# 1. Validate the example spec and generate checks
node scripts/validate_figma_spec.mjs --spec-dir examples/figma-spec --require-parity-map
node scripts/generate_parity_checks.mjs --spec-dir examples/figma-spec --out-dir tmp/checks

# 2. Serve the demo page (any static server)
npx serve examples/demo -l 4173

# 3. Run the gate (needs Playwright in --project-root)
node scripts/compare_figma_css.mjs --url "http://127.0.0.1:4173/#board" --wait-for ".org-card" \
  --checks tmp/checks/parity-checks-board.json --screenshot tmp/live.png --project-root /path/with/playwright
```

Expected: `"failed": 0`. Now edit `examples/demo/index.html` — change `--color-accent` or replace the owner name
with `TBD` — and run step 3 again: the gate exits with code `2` and reports `backgroundColor` and
`SLOT_FORBIDDEN_TEXT`.

## Use in CI

1. `validate_figma_spec.mjs --spec-dir ./figma-spec --require-parity-map` — exit `1` on stubs or missing components.
2. `generate_parity_checks.mjs`, then `compare_figma_css.mjs` for every route in `manifest.json` — exit `2` on any
   CSS, content-slot, duplicate-text, `EMPTY_CHECK` or `SVG_DISTORTED_TEXT` failure.

## Opinions baked in

This is an opinionated toolkit extracted from production work, not a neutral framework:

- **AMO (Atom → Molecule → Organism)** layering in both Figma and code (`atoms/`, `molecules/`, `organisms/`,
  `screens/` folders).
- A **4-page Figma file** (`00 · Rulebook`, `01 · Design System · Core`, `02 · Icons`, `03 · Interactive Prototype`)
  and three variable collections (`Primitives`, `Color` with Light/Dark, `Spacing & Radius`).
- **Inter** as the default typeface; the Figma linter's allowed fonts and placeholder patterns are constants at the
  top of `references/amo-linter.js`.

If your system differs, the scripts are small and readable — adjust the constants rather than fighting them.

## Limitations

- Producing `figma-spec/` is agent-driven: the snippets export tokens and individual node trees; assembling
  `components.json` / `screens.json` / `icons.json` is done by the agent following
  [the format](docs/figma-spec-format.md). There is no one-shot exporter yet.
- Height is auto-derived only for components up to 48px tall and radius only below 100px; larger values must be
  stated in `extraExpected`.
- The checks compare computed styles of the first element matching each selector.

## License

[MIT](LICENSE)

---

Документация на русском: [README.ru.md](README.ru.md).
