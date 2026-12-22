# Changelog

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
