// Deterministic 2D MaxRects (Best-Top-Left) bin-packing for `01 · Design System · Core` (`use_figma`).
//
// Usage:
//   1. Set `TARGET_PAGE_ID` to the `01 · Design System · Core` page ID.
//   2. Paste the script body into a `use_figma` call (exactly one `setCurrentPageAsync` per call).
//   3. Run after EVERY batch of Figma changes that adds, removes, or resizes Core components.
//   4. Gate: `totalOverlaps === 0`.

const TARGET_PAGE_ID = 'REPLACE_WITH_CORE_PAGE_ID';
const GAP = 12;

function maxRectsSolve(items, binW, gap, sortMode) {
  const sorted = [...items].sort((a, b) => {
    if (sortMode === 'areaDesc') return b.w * b.h - a.w * a.h || b.h - a.h;
    if (sortMode === 'heightDesc') return b.h - a.h || b.w - a.w;
    return Math.max(b.w, b.h) - Math.max(a.w, a.h);
  });

  let free = [{ x: 0, y: 0, w: binW + gap, h: 100000 }];
  const placed = [];

  for (const it of sorted) {
    const iw = it.w + gap;
    const ih = it.h + gap;
    let bestIdx = -1;
    let bestY = Infinity;
    let bestX = Infinity;

    for (let i = 0; i < free.length; i += 1) {
      const fr = free[i];
      if (iw <= fr.w && ih <= fr.h) {
        if (fr.y < bestY || (fr.y === bestY && fr.x < bestX)) {
          bestY = fr.y;
          bestX = fr.x;
          bestIdx = i;
        }
      }
    }

    if (bestIdx === -1) {
      throw new Error(`Item "${it.name}" (${it.w}x${it.h}) does not fit binW=${binW}`);
    }

    const px = bestX;
    const py = bestY;
    placed.push({ id: it.id, name: it.name, x: px, y: py, w: it.w, h: it.h });

    // Standard MaxRects split of overlapping free rectangles
    const nextFree = [];
    for (const fr of free) {
      const overlapX = px < fr.x + fr.w && px + iw > fr.x;
      const overlapY = py < fr.y + fr.h && py + ih > fr.y;
      if (!overlapX || !overlapY) {
        nextFree.push(fr);
        continue;
      }
      if (px > fr.x) nextFree.push({ x: fr.x, y: fr.y, w: px - fr.x, h: fr.h });
      if (px + iw < fr.x + fr.w) nextFree.push({ x: px + iw, y: fr.y, w: fr.x + fr.w - (px + iw), h: fr.h });
      if (py > fr.y) nextFree.push({ x: fr.x, y: fr.y, w: fr.w, h: py - fr.y });
      if (py + ih < fr.y + fr.h) nextFree.push({ x: fr.x, y: py + ih, w: fr.w, h: fr.y + fr.h - (py + ih) });
    }

    // Prune degenerate or fully contained free rectangles
    free = [];
    for (let i = 0; i < nextFree.length; i += 1) {
      const a = nextFree[i];
      if (a.w <= 0 || a.h <= 0) continue;
      let contained = false;
      for (let j = 0; j < nextFree.length; j += 1) {
        if (i === j) continue;
        const b = nextFree[j];
        if (a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h) {
          contained = true;
          break;
        }
      }
      if (!contained) free.push(a);
    }
  }

  let usedW = 0;
  let usedH = 0;
  let sumArea = 0;
  for (const p of placed) {
    usedW = Math.max(usedW, p.x + p.w);
    usedH = Math.max(usedH, p.y + p.h);
    sumArea += p.w * p.h;
  }

  const fillRatioPct = usedW > 0 && usedH > 0 ? Math.round((sumArea / (usedW * usedH)) * 1000) / 10 : 0;
  return { sortMode, placed, usedW, usedH, fillRatioPct };
}

function packContainer(sectionName, pack, gap) {
  const kids = pack.children.filter((c) => c.visible !== false);
  if (kids.length === 0) {
    return { section: sectionName, packId: pack.id, count: 0, overlaps: 0 };
  }

  const beforeW = Math.round(pack.width);
  const beforeH = Math.round(pack.height);
  const items = kids.map((c) => ({
    id: c.id,
    name: c.name,
    w: Math.ceil(c.width),
    h: Math.ceil(c.height),
  }));
  const effBinW = Math.max(beforeW, Math.max(...items.map((i) => i.w)));

  const candidates = ['areaDesc', 'heightDesc', 'maxSideDesc'].map((mode) =>
    maxRectsSolve(items, effBinW, gap, mode)
  );
  candidates.sort((a, b) => a.usedH - b.usedH || b.fillRatioPct - a.fillRatioPct);
  const best = candidates[0];

  const byId = new Map(kids.map((k) => [k.id, k]));
  for (const p of best.placed) {
    const node = byId.get(p.id);
    if (node) {
      node.x = p.x;
      node.y = p.y;
    }
  }
  pack.resize(Math.max(effBinW, best.usedW), best.usedH);

  // Mathematical pairwise AABB overlap check (0 tolerance)
  let overlaps = 0;
  for (let i = 0; i < kids.length; i += 1) {
    for (let j = i + 1; j < kids.length; j += 1) {
      const a = kids[i];
      const b = kids[j];
      if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) {
        overlaps += 1;
      }
    }
  }

  return {
    section: sectionName,
    packId: pack.id,
    count: kids.length,
    sortMode: best.sortMode,
    before: `${beforeW}x${beforeH}`,
    after: `${Math.round(pack.width)}x${Math.round(pack.height)}`,
    fillRatioPct: best.fillRatioPct,
    overlaps,
  };
}

const page = await figma.getNodeByIdAsync(TARGET_PAGE_ID);
if (!page || page.type !== 'PAGE') {
  throw new Error(`Page not found: ${TARGET_PAGE_ID}`);
}
await figma.setCurrentPageAsync(page);

const packed = [];
for (const sec of page.children) {
  if (sec.type !== 'FRAME' || !('findOne' in sec)) continue;
  const pack = sec.findOne((n) => n.name === 'Pack' && n.type === 'FRAME' && n.layoutMode === 'NONE');
  if (!pack) continue;
  packed.push(packContainer(sec.name, pack, GAP));
}

const totalOverlaps = packed.reduce((sum, r) => sum + (r.overlaps || 0), 0);
return { page: { id: page.id, name: page.name }, packed, totalOverlaps, pass: totalOverlaps === 0 };
