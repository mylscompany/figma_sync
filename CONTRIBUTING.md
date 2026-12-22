# Contributing

Issues and pull requests are welcome.

- Run `npm test` before opening a PR; it needs only Node.js ≥ 22.
- Keep the scripts dependency-free (Node standard library only). Playwright stays in the project under test.
- A new check needs a test that fails without it.
- If you change the `figma-spec/` contract, update `docs/figma-spec-format.md` and `examples/figma-spec/` in the
  same PR — `tests/example_spec.test.mjs` keeps them honest.
- New Figma Plugin API pitfalls go to `references/figma-pitfalls-and-audit.md` with the symptom and the fix.
