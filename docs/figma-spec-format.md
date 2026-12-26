# `figma-spec/` format

`figma-spec/` is the contract between Figma and code. The validator
(`scripts/validate_figma_spec.mjs`) enforces it; the generator
(`scripts/generate_parity_checks.mjs`) reads it. A complete, passing example lives in
[`examples/figma-spec/`](../examples/figma-spec/).

```text
figma-spec/
├── tokens.json        # variable collections (required)
├── icons.json         # icon set with SVG markup (required)
├── components.json    # atoms / molecules / organisms with node specs (required)
├── screens.json       # screens with full child trees (required)
└── parity-map.json    # which DOM element implements which component (required with --require-parity-map)
```

## Node spec

Components, variants and screen children use the shape produced by
[`scripts/figma_extract_spec.js`](../scripts/figma_extract_spec.js) (run it in `use_figma` with
the node id of a master component or a screen frame):

| Field | Required | Meaning |
|---|---|---|
| `w`, `h` | yes (components) | Rounded size in px. |
| `fills`, `strokes` | yes (components) | Arrays of `{ hex, var?, opacity? }`. `[]` means "no fill". |
| `effects` | yes (components) | Array of shadows. **`[]` means `box-shadow: none`.** |
| `radius` | no | Number or `[tl, tr, br, bl]`. |
| `boundVars` | no | Figma property → variable name (`paddingLeft: "space/8"`). |
| `componentRef` | no | `{ component, variant }` for `INSTANCE` nodes. |
| `text` | no | `{ chars, fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, decoration }`. |
| `children` | no | Nested node specs. |

## `tokens.json`

Object keyed by collection name; the output of
[`scripts/figma_export_tokens.js`](../scripts/figma_export_tokens.js) can be saved as-is.
The collections `Primitives`, `Color` and `Spacing & Radius` must exist and be non-empty;
`Color.modes` must contain a Light and a Dark mode.

```json
{ "Color": { "modes": ["Light", "Dark"], "variables": [{ "name": "color/surface", "values": { "Light": "alias(gray/0)", "Dark": "alias(gray/900)" } }] } }
```

## `icons.json`

`{ "count": N, "icons": [{ "id", "name", "w", "h", "svg" }] }`. `svg` must contain `<svg`,
`viewBox=` and at least one vector primitive. Export SVG markup with
`node.exportAsync({ format: 'SVG_STRING' })` in `use_figma`. Icon names are valid
`componentRef` targets.

## `components.json`

`{ "atoms": [...], "molecules": [...], "organisms": [...], "templates": [...] }` — each AMOT bucket
non-empty (legacy repos without templates may pass `--legacy-no-templates`).
Each item has `id`, `name`, `type`:

- `type: "COMPONENT"` → a `spec` node.
- `type: "COMPONENT_SET"` → `variants: [{ id, name, spec }]`. A variant is addressable as
  `"<component> [<variant>]"`, e.g. `"DS / Button [Tone=Primary]"`; the bare component name
  resolves to the first variant.

## `screens.json`

`{ "count": N, "screens": [{ "id", "name", "w", "h", "children": [...] }] }`. Every screen
needs a non-empty `children` tree with at least one `componentRef` or `boundVars` node, and
every `componentRef.component` must exist in `components.json` or `icons.json`. This is what
rejects "stub" exports that list screen names without their content.

## `parity-map.json`

```json
{
  "routes": [{
    "id": "board", "url": "http://127.0.0.1:4173/#board", "viewport": "1440x900", "waitFor": ".org-card",
    "items": [{ "name": "card", "component": "DS / Card", "selector": ".org-card", "contentSlots": [] }]
  }]
}
```

Item options:

| Option | Effect on the generated check |
|---|---|
| `skipBg`, `skipShadow`, `skipRadius`, `skipHeight` | Do not derive `backgroundColor` / `boxShadow` / `borderRadius` / `height` from the spec. Height is derived only for `h ≤ 48`, radius only for `0 < r < 100`. |
| `includeTypography` | Add `fontSize` / `fontWeight` of the first text node. |
| `extraExpected` | Extra computed-style expectations, e.g. `{ "width": "220px" }`, `{ "gap": { "approx": 8, "tol": 1 } }`, `{ "display": { "not": "none" } }`. |
| `contentSlots` | `[{ name, selector, nonEmpty, exact?, pattern?, forbiddenPattern?, allowDuplicate? }]` — selectors are relative to the item. |
| `noDuplicateSlotText` | `false` disables the duplicate-text check (on by default with ≥ 2 slots). |
| `rowSelector` | Children that must share one baseline (±1px) and the same font size / decoration. |
| `noOverflow` | `false` disables the child-overflow check (on by default). |
| `scrollIntoView`, `crop` | Scroll before measuring; save a PNG crop of the element. |

An item that disables every CSS check and defines no slots, `extraExpected` or `rowSelector`
is rejected — a check that cannot fail is not a check.
