# Figma Plugin API pitfalls and audit checklist

Critical gotchas found on real projects with the Figma MCP (`use_figma` + `get_screenshot`). Read before writing build scripts.

---

## 1. Fonts and text styles

- **Never use `SF Pro` / `SF Pro Text` / `SF Pro Display` in Figma scripts.**
  The font is missing on Figma's Linux render servers and on Windows: styles silently fall back to 12px, and overridden text inside button/badge instances renders **completely empty**.
- **Always use `Inter`** with exact style names:
  - `'Regular'`
  - `'Medium'`
  - `'Semi Bold'` *(with a space, not `'SemiBold'`!)*
  - `'Bold'`
- **Always apply styles asynchronously**:
  - `await textNode.setTextStyleIdAsync(style.id)`
  - `await frame.setEffectStyleIdAsync(effectStyle.id)`
  Synchronous assignments like `node.textStyleId = ...` silently fail in dynamic-page mode or do not remove the old style.
- **Detach the text style before setting a local size** (for example in `DS / Avatar`):
  ```js
  await t.setTextStyleIdAsync('');
  await figma.loadFontAsync({ family: 'Inter', style: 'Semi Bold' });
  t.fontName = { family: 'Inter', style: 'Semi Bold' };
  t.fontSize = 9;
  t.lineHeight = { value: 11, unit: 'PIXELS' };
  ```

---

## 2. Auto Layout, fills and Dark Mode

- **New frames are created with a white `#FFFFFF` fill.**
  For every structural wrapper (rows, columns, content containers, tracks without a background) **always** set `frame.fills = []` explicitly. Otherwise "white boxes" appear in Dark Mode.
- **A `{ r: 0.5, g: 0.5, b: 0.5 }` placeholder in `setBoundVariableForPaint` renders grey.**
  On master components Figma may display the raw RGB of the fill instead of the alias until the mode changes. When binding a variable, **always** pass the real resolved `Light`-mode color (for example `#FFFFFF` or `color/surface-hover`), not a grey placeholder.
- **`SPACE_BETWEEN` in a 3-zone sidebar tears the menu apart on tall screens.**
  At `840px` in `Core` it looks acceptable, but at `1540px` the "Projects" block detaches from navigation by 350px of empty space. For a sidebar always use `primaryAxisAlignItems = 'MIN'`, `itemSpacing = 20`, and **`middleZone.layoutGrow = 1`** (`middleZone.primaryAxisAlignItems = 'MIN'`) — the footer sticks to the bottom and projects stay right under navigation.
- **`counterAxisAlignItems` does not accept `'STRETCH'`.**
  Valid values are only `'MIN' | 'MAX' | 'CENTER' | 'BASELINE'`. To equalize card heights in a row, set `layoutAlign = 'STRETCH'` on the children (with a fixed row height) or set the same `FIXED` height explicitly.
- **`SPACE_BETWEEN` collapses `itemSpacing` to `0px`** on the tallest card in a row.
  Fix in the card master:
  1. Set `card.layoutSizingVertical = 'FILL'` on every card in a horizontal row.
  2. Set `footer.paddingTop = 12` on the `Footer` container inside the card master.
- **`resize()` resets `HUG` to `FIXED`.**
  If you call `node.resize(w, h)`, set `node.primaryAxisSizingMode = 'AUTO'` and `node.layoutSizingVertical = 'HUG'` **strictly after** `resize()` — especially critical for modal overlays, otherwise the bottom buttons are clipped.
- **Switching a screen to Dark Mode**:
  Bind colors to variables of the `Color` collection via `figma.variables.setBoundVariableForPaint(...)` and enable the dark theme on the screen root frame via `screen.setExplicitVariableModeForCollection(colorCollection, darkModeId)`.
- **Missing `DS / Scrollbar` atom causes inconsistent native scrollbars**:
  Always define `DS / Scrollbar` (`orientation: vertical | horizontal`, `state: default | hover`, `6px`, transparent track `fills = []`, thumb bound to real Light-mode RGB of `color/border` / `color/border-strong` (or fallback `color/text-tertiary`), `radius/full`) in `01 · Design System · Core` plus the single-owner rule in `00 · Rulebook`. Compile it to one global rule in `02-figma-atoms.css` with zero per-molecule/per-organism `scrollbar-*` overrides.
- **`figma.createFrame()` defaults to `clipsContent = true` — clips buttons on Windows Desktop.**
  Always set `clipsContent = false` on every inner Auto-Layout wrapper (`MainPane`, `ContentBody`, list rows, right-side action groups). In horizontal `SPACE_BETWEEN` rows, set the left text column to `layoutSizingHorizontal = 'FILL'` and the right action group to `HUG` + `clipsContent = false`. Enforce with `amo-linter.js` v4 (`childOverflow` using local `c.x + c.width <= parent.width + 1` and `clippedInnerHug`).
- **Dark-canvas slots (spectrograms, waveforms, dark media) must NEVER bind to `color/surface-inverse`.**
  `surface-inverse` flips to near-white in Dark Mode. Bind dark-canvas slots to `color/bg` (or a dedicated dark-canvas token like `--ss-spec-bg`).
- **Absolute `(Surface)` background instances drift by 1–2px after card edits.**
  After mutating children or padding inside any card that uses an absolute `DS / SectionCard (Surface)` instance, re-sync `surf.x = 0; surf.y = 0; surf.resize(card.width, card.height); surf.constraints = { horizontal: 'STRETCH', vertical: 'STRETCH' }`.
- **Recursive `HUG` before `pack-core-maxrects.js`.**
  Before packing `01 · Design System · Core`, ensure every `AtomCard`/`MolCard`/`OrgCard` and `COMPONENT_SET` has `HUG` (`AUTO`) sizing and `clipsContent = false` so no variant or label is clipped inside its card.

---

## 3. Instances, badges, avatars and overlays

- **Changing a `DS / Badge` value = `swapComponent` first, then the text.**
  If you only change `characters` of an "Urgent" (red) badge to "Medium", the badge stays red. Always:
  ```js
  badgeInst.swapComponent(badgeVariants.warning);
  badgeInst.findOne(n => n.type === 'TEXT').characters = 'Medium';
  ```
- **Overlays (`overlayPositionType`, `overlayBackground`)**:
  In the Figma Plugin API, `overlayPositionType`, `overlayBackground` and `overlayBackgroundInteraction` on a `FRAME` are read-only (`TypeError: read-only property`). Do not assign them in a script — use `navigation: 'OVERLAY'` in `setReactionsAsync`; Figma applies a centered overlay by default.
- **Zero font/Unicode/emoji glyphs — vector icons only**:
  Never use text/Unicode/emoji glyphs (`+`, `−`, `→`, `↑`, `↳`, `⏱`, `▾`, `×`, `✓`, `⚠`, `⚙`, etc.) as icons inside masters, buttons, links, cards, or instance text overrides. Always use a vector `INSTANCE` from `02 · Icons` (toggle via `Has Icon` / `Has Trailing Icon` boolean properties). `references/amo-linter.js` enforces `unicodeGlyphs === 0` recursively, including inside `INSTANCE`s.
- **Finding nodes inside a screen during edits**:
  `screen.findOne(n => n.type === 'TEXT' && n.characters === 'Name')` often finds the item **in the sidebar** before the intended row in the main area! For targeted edits in content, use `findAll` and check the parent/width/coordinate (for example `track.width > 200`) so you do not recolor the sidebar or the outer track instead of the inner bar.

---

## 4. MCP call discipline

- **Never run mutating `use_figma` calls in parallel** — strictly sequentially.
- **At most one page switch (`setCurrentPageAsync`) per `use_figma` script.**
- **Run `get_screenshot` in batches of 3–4 screens** — larger bursts hit `Too Many Requests` from the Figma MCP.
- **In Windows PowerShell 5.1** do not use `&&` or POSIX utilities; download PNGs with `curl.exe -s -L -o ...` separated by `;`.
- **Mandatory post-change gate (after every batch of Figma edits):** run `references/pack-core-maxrects.js` on `01 · Design System · Core` (`totalOverlaps === 0`) and `references/amo-linter.js` on `01 · Design System · Core` (`IS_CORE_PAGE = true`) and `03 · Interactive Prototype` (`IS_CORE_PAGE = false`) (`gate.totalIssues === 0`) before reporting done or exporting `figma-spec/`.
- **Windows Python workers & 100% route parity:** when live `compare_figma_css.mjs` hits endpoints backed by Python CLI workers on Windows, spawn Python with `['-X', 'utf8', ...]` + `PYTHONUTF8=1` (Windows `uv` shims ignore env-only encoding on `cp1251` consoles) and run Playwright across 100% of routes in `parity-map.json`.

---

## 5. Structural audit script template for a prototype page

Run after wiring transitions and before final acceptance:

```js
const page = figma.currentPage;
const allInstances = page.findAll(n => n.type === 'INSTANCE');
const allAvatars = page.findAll(n => n.type === 'INSTANCE' && n.name.includes('Avatar'));
const avatarErrors = [];

for (const av of allAvatars) {
  const w = Math.round(av.width);
  const t = av.findOne(n => n.type === 'TEXT');
  const expected = w === 20 ? 9 : w === 28 ? 11 : -1;
  if (expected === -1 || (t && t.fontSize !== expected)) {
    avatarErrors.push({ id: av.id, w, fontSize: t ? t.fontSize : null });
  }
}

const totalWithReactions = page.findAll(
  n => 'reactions' in n && n.reactions && n.reactions.length > 0
).length;

return {
  frames: page.children.length,
  totalDSInstances: allInstances.length,
  totalAvatars: allAvatars.length,
  avatarErrors,
  totalWithReactions,
  flows: page.flowStartingPoints.length,
};
```

**Gate pass criteria**:
- `avatarErrors.length === 0`
- **BFS reachability from the first starting flow = 100%** (`unreachable.length === 0`)
- **`deadNavTabs.length === 0`**: every inactive navigation tab (`DS / Chip` / `Tab · *`, except local filter toggles) on every screen must have `reactions.length > 0`
- `flows >= 1`
- All key screens, Dark Mode and overlays reviewed visually via server PNGs (`get_screenshot` + `read_file`).

> The BFS-reachability and dead-tab checks are criteria, not part of the template above: compute them from `reactions[].action.destinationId` starting at `page.flowStartingPoints[0].nodeId`.
