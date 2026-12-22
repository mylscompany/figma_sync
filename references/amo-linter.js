// Deterministic READ-ONLY AMO (Atom -> Molecule -> Organism) linter v3 for the Figma Plugin API (`use_figma`).
// 14 checks in a single pass:
//   Base 6: rawStyledFrames, unboundColors, badStrokeAlign, instanceDistortions, unicodeGlyphs, coreImpurities
//   Geometry & quality 8: rowHeightMismatch, doubleBorder, textOverflowOrClip (deep INSTANCE traversal),
//                         placeholderText, unboundRadius, fontDrift, splitPaneFillDrift, duplicateIdsInList
//
// Usage:
//   1. Set `TARGET_PAGE_ID` (and `IS_CORE_PAGE = true` when auditing the component library page).
//   2. Paste the script body into a `use_figma` call (exactly one `setCurrentPageAsync` per call).
//   3. Check the output gate `gate.totalIssues === 0` (except explicitly documented dataviz exemptions).
//
// Opinionated defaults — edit the constants below for your design system:
//   ALLOWED_FONT_FAMILIES (Inter, JetBrains Mono), PLACEHOLDER_RE (includes the Russian "Кнопка" = "Button"),
//   ROLE_FRAME_RE / *_MASTER_RE (component naming like "DS / Badge"), DATAVIZ_EXEMPT_NAME_RE.

const TARGET_PAGE_ID = 'REPLACE_WITH_PAGE_ID';
const IS_CORE_PAGE = false;
const SAMPLE_LIMIT = 40;

const ROLE_FRAME_RE = /\b(Toolbar|Header|Bar|Card|Row|Footer|Banner|Panel|Tabs|Seg|Strip|Pill|Chip|Badge)\b/i;
const UNICODE_GLYPH_RE = /[▾▴▸→←↔↗★☆✕✖≡●•🕒]/;
const MONITORED_MASTER_RE = /(?:^|\/\s*)(Avatar|Monogram|Badge|ActionButton|Select|Input|IconButton)(?:\s|$)/i;
const SQUARE_MASTER_RE = /(?:^|\/\s*)(Avatar|Monogram|IconButton|RoleTag)(?:\s|$)/i;
const TOOLBAR_CTRL_RE = /(?:^|\/\s*)(ActionButton|IconButton|Select|Input|SearchField|Segmented Control|ColumnFilter Trigger)(?:\s|$)/i;
const META_CTRL_RE = /(?:^|\/\s*)(Badge|Chip|RoleTag|Monogram|Avatar|Project|Person)(?:\s|$)/i;
const PLACEHOLDER_RE = /^(\+\s*)?(Кнопка|Lorem ipsum.*|Placeholder|Label|Title|Subtitle|Text)$/i;
const TASK_KEY_RE = /\b[A-Z]{2,4}-\d{1,5}\b/;
const SMALL_FONT_EXEMPT_RE = /(Avatar|Monogram|CounterDot|AvatarStack)/i;
const STROKE_EXEMPT_TYPES = new Set(['LINE', 'VECTOR', 'BOOLEAN_OPERATION']);
const FIGMA_SET_PURPLE_HEX = new Set(['#9647ff', '#9747ff']);
const RADIUS_EXEMPT_TYPES = new Set(['ELLIPSE', 'LINE', 'VECTOR', 'BOOLEAN_OPERATION', 'COMPONENT_SET', 'INSTANCE']);
const ALLOWED_FONT_FAMILIES = new Set(['Inter', 'JetBrains Mono']);
const CORE_SHOWCASE_CARD_RE = /^(AtomCard|MolCard|OrgCard|TemplateCard|ThemeMatrix)\b/i;
const DATAVIZ_EXEMPT_NAME_RE = /(NonWorkSegment|PlayedProgressFill|WaveBar|Bar\s*\d+)/i;

function toHex(color) {
  if (!color) return '#000000';
  const ch = (v) => Math.round((v || 0) * 255).toString(16).padStart(2, '0');
  return `#${ch(color.r)}${ch(color.g)}${ch(color.b)}`;
}

function hasVisiblePaint(paints) {
  return Array.isArray(paints) && paints.some((p) => p && p.visible !== false);
}

function hasNonZeroRadius(node) {
  if (typeof node.cornerRadius === 'number') return node.cornerRadius > 0;
  return (
    (node.topLeftRadius || 0) > 0 ||
    (node.topRightRadius || 0) > 0 ||
    (node.bottomLeftRadius || 0) > 0 ||
    (node.bottomRightRadius || 0) > 0
  );
}

function getStrokeSides(node) {
  const top = typeof node.strokeTopWeight === 'number' ? node.strokeTopWeight : node.strokeWeight || 0;
  const right = typeof node.strokeRightWeight === 'number' ? node.strokeRightWeight : node.strokeWeight || 0;
  const bottom = typeof node.strokeBottomWeight === 'number' ? node.strokeBottomWeight : node.strokeWeight || 0;
  const left = typeof node.strokeLeftWeight === 'number' ? node.strokeLeftWeight : node.strokeWeight || 0;
  return { top, right, bottom, left };
}

function pushSample(bucket, limit, item) {
  if (bucket.length < limit) bucket.push(item);
}

const page = await figma.getNodeByIdAsync(TARGET_PAGE_ID);
if (!page || page.type !== 'PAGE') {
  throw new Error(`Page not found: ${TARGET_PAGE_ID}`);
}
await figma.setCurrentPageAsync(page);

const counts = {
  rawStyledFrames: 0,
  unboundColors: 0,
  badStrokeAlign: 0,
  instanceDistortions: 0,
  unicodeGlyphs: 0,
  coreImpurities: 0,
  rowHeightMismatch: 0,
  doubleBorder: 0,
  textOverflowOrClip: 0,
  placeholderText: 0,
  unboundRadius: 0,
  fontDrift: 0,
  splitPaneFillDrift: 0,
  duplicateIdsInList: 0,
};

const samples = {
  rawStyledFrames: [],
  unboundColors: [],
  badStrokeAlign: [],
  instanceDistortions: [],
  unicodeGlyphs: [],
  coreImpurities: [],
  rowHeightMismatch: [],
  doubleBorder: [],
  textOverflowOrClip: [],
  placeholderText: [],
  unboundRadius: [],
  fontDrift: [],
  splitPaneFillDrift: [],
  duplicateIdsInList: [],
};

let screensChecked = 0;
const varNameCache = new Map();

async function getVarName(varId) {
  if (!varId) return '';
  if (varNameCache.has(varId)) return varNameCache.get(varId);
  try {
    const v = await figma.variables.getVariableByIdAsync(varId);
    const name = v ? v.name : '';
    varNameCache.set(varId, name);
    return name;
  } catch {
    varNameCache.set(varId, '');
    return '';
  }
}

function checkUnboundPaints(node, screenName) {
  for (const prop of ['fills', 'strokes']) {
    const paints = node[prop];
    if (!Array.isArray(paints)) continue;
    for (const paint of paints) {
      if (!paint || paint.visible === false || paint.type !== 'SOLID') continue;
      const bound = paint.boundVariables && paint.boundVariables.color;
      if (!bound) {
        const hex = toHex(paint.color);
        if (node.type === 'COMPONENT_SET' && prop === 'strokes' && FIGMA_SET_PURPLE_HEX.has(hex)) {
          continue;
        }
        counts.unboundColors += 1;
        pushSample(samples.unboundColors, SAMPLE_LIMIT, {
          screen: screenName,
          id: node.id,
          name: node.name,
          prop,
          hex,
        });
      }
    }
  }
}

function checkStrokeAlign(node, screenName, insideAvatarStack) {
  if (!Array.isArray(node.strokes) || node.strokes.length === 0) return;
  if (!hasVisiblePaint(node.strokes)) return;
  if (STROKE_EXEMPT_TYPES.has(node.type)) return;
  if (insideAvatarStack && node.strokeAlign === 'OUTSIDE') return;
  if (node.strokeAlign !== 'INSIDE') {
    counts.badStrokeAlign += 1;
    pushSample(samples.badStrokeAlign, SAMPLE_LIMIT, {
      screen: screenName,
      id: node.id,
      name: node.name,
      type: node.type,
      strokeAlign: node.strokeAlign,
    });
  }
}

function checkDoubleBorder(parent, screenName, insideAvatarStack) {
  if (insideAvatarStack) return;
  if (parent.type !== 'FRAME' && parent.type !== 'COMPONENT' && parent.type !== 'INSTANCE') return;
  if (!hasVisiblePaint(parent.strokes)) return;
  if (!Array.isArray(parent.children) || parent.children.length === 0) return;
  const pSides = getStrokeSides(parent);
  const padT = parent.paddingTop || 0;
  const padR = parent.paddingRight || 0;
  const padB = parent.paddingBottom || 0;
  const padL = parent.paddingLeft || 0;

  const visibleChildren = parent.children.filter((c) => c && c.visible !== false);
  const lastIdx = visibleChildren.length - 1;
  const isVert = parent.layoutMode === 'VERTICAL';
  const isHoriz = parent.layoutMode === 'HORIZONTAL';

  for (let i = 0; i < visibleChildren.length; i += 1) {
    const child = visibleChildren[i];
    if (child.type !== 'FRAME' && child.type !== 'INSTANCE') continue;
    if (/Divider/i.test(child.name || '') || /AvatarStack/i.test(child.name || '')) continue;
    if (!hasVisiblePaint(child.strokes)) continue;
    const cSides = getStrokeSides(child);
    const checkTop = !isVert || i === 0;
    const checkBottom = !isVert || i === lastIdx;
    const checkLeft = !isHoriz || i === 0;
    const checkRight = !isHoriz || i === lastIdx;
    const sameSide =
      (checkTop && padT <= 1 && pSides.top > 0 && cSides.top > 0) ||
      (checkRight && padR <= 1 && pSides.right > 0 && cSides.right > 0) ||
      (checkBottom && padB <= 1 && pSides.bottom > 0 && cSides.bottom > 0) ||
      (checkLeft && padL <= 1 && pSides.left > 0 && cSides.left > 0);
    if (sameSide) {
      counts.doubleBorder += 1;
      pushSample(samples.doubleBorder, SAMPLE_LIMIT, {
        screen: screenName,
        parentId: parent.id,
        parentName: parent.name,
        childId: child.id,
        childName: child.name,
      });
    }
  }
}

function checkUnboundRadius(node, screenName) {
  if (RADIUS_EXEMPT_TYPES.has(node.type)) return;
  if (!hasNonZeroRadius(node)) return;
  const maxR =
    typeof node.cornerRadius === 'number'
      ? node.cornerRadius
      : Math.max(
          node.topLeftRadius || 0,
          node.topRightRadius || 0,
          node.bottomLeftRadius || 0,
          node.bottomRightRadius || 0
        );
  if (maxR >= 999) return;
  const bv = node.boundVariables || {};
  if (!bv.topLeftRadius && !bv.bottomLeftRadius && !bv.topRightRadius && !bv.bottomRightRadius) {
    counts.unboundRadius += 1;
    pushSample(samples.unboundRadius, SAMPLE_LIMIT, {
      screen: screenName,
      id: node.id,
      name: node.name,
      radius: maxR,
    });
  }
}

function checkFontDrift(node, screenName, inSmallExempt) {
  if (node.type !== 'TEXT') return;
  const fn = node.fontName;
  if (fn && typeof fn === 'object' && fn.family && !ALLOWED_FONT_FAMILIES.has(fn.family)) {
    counts.fontDrift += 1;
    pushSample(samples.fontDrift, SAMPLE_LIMIT, {
      screen: screenName,
      id: node.id,
      issue: 'fontFamily',
      actual: fn.family,
      text: (node.characters || '').slice(0, 30),
    });
  }
  if (!inSmallExempt && typeof node.fontSize === 'number' && node.fontSize < 11) {
    counts.fontDrift += 1;
    pushSample(samples.fontDrift, SAMPLE_LIMIT, {
      screen: screenName,
      id: node.id,
      issue: 'fontSize<11',
      actual: node.fontSize,
      text: (node.characters || '').slice(0, 30),
    });
  }
}

function checkTextOverflowAgainstBox(node, screenName, boxNode, tol) {
  if (!boxNode || /Tooltip/i.test(boxNode.name || '') || /Tooltip/i.test(node.name || '')) return false;
  const rb = node.absoluteRenderBounds;
  const cb = boxNode.absoluteBoundingBox;
  if (!rb || !cb || cb.width <= 0 || cb.height <= 0) return false;
  const overL = cb.x - rb.x;
  const overT = cb.y - rb.y;
  const overR = rb.x + rb.width - (cb.x + cb.width);
  const overB = rb.y + rb.height - (cb.y + cb.height);
  const maxOver = Math.max(overL, overT, overR, overB);
  if (maxOver > tol) {
    counts.textOverflowOrClip += 1;
    pushSample(samples.textOverflowOrClip, SAMPLE_LIMIT, {
      screen: screenName,
      id: node.id,
      name: node.name,
      text: node.type === 'TEXT' ? (node.characters || '').slice(0, 32) : undefined,
      clipId: boxNode.id,
      clipName: boxNode.name,
      overflowPx: Math.round(maxOver * 10) / 10,
    });
    return true;
  }
  return false;
}

function checkTextOverflowOrClip(node, screenName, clipAncestor) {
  if (/Tooltip/i.test(node.name || '')) return;
  const isTarget =
    node.type === 'TEXT' ||
    /^Icon\s*\//i.test(node.name || '') ||
    /DS\s*\/\s*Star/i.test(node.name || '') ||
    /AvatarStack/i.test(node.name || '');
  if (!isTarget) return;
  if (node.type === 'TEXT' && node.parent && node.parent.type !== 'PAGE') {
    if (checkTextOverflowAgainstBox(node, screenName, node.parent, 1.5)) return;
  }
  if (clipAncestor) {
    checkTextOverflowAgainstBox(node, screenName, clipAncestor, 1.5);
  }
}

function checkTextOverflowDeepInInstance(node, screenName, clipAncestor, insideTooltip) {
  if (!node || node.visible === false) return;
  const inTip = insideTooltip || /Tooltip/i.test(node.name || '');
  if (inTip) return;
  if (node.type === 'TEXT') {
    if (node.parent && node.parent.type !== 'PAGE') {
      if (checkTextOverflowAgainstBox(node, screenName, node.parent, 1.5)) return;
    }
    if (clipAncestor) {
      checkTextOverflowAgainstBox(node, screenName, clipAncestor, 1.5);
    }
    return;
  }
  if ('children' in node && Array.isArray(node.children)) {
    const nextClip = node.clipsContent === true ? node : clipAncestor;
    for (const c of node.children) {
      checkTextOverflowDeepInInstance(c, screenName, nextClip, inTip);
    }
  }
}

async function checkSplitPaneFillDrift(node, screenName) {
  if (!/(SplitContainer|SplitWorkbench)/i.test(node.name || '')) return;
  if (!Array.isArray(node.children)) return;
  for (const col of node.children) {
    if (!col || col.visible === false || col.type !== 'FRAME') continue;
    if (/FolderRail/i.test(col.name || '') || /Divider/i.test(col.name || '')) continue;
    if (!Array.isArray(col.fills)) continue;
    for (const fill of col.fills) {
      if (!fill || fill.visible === false || fill.type !== 'SOLID') continue;
      const vid = fill.boundVariables && fill.boundVariables.color && fill.boundVariables.color.id;
      const vName = await getVarName(vid);
      if (/surface-secondary|bg$/i.test(vName) || (!vName && toHex(fill.color) !== '#ffffff')) {
        counts.splitPaneFillDrift += 1;
        pushSample(samples.splitPaneFillDrift, SAMPLE_LIMIT, {
          screen: screenName,
          splitId: node.id,
          colId: col.id,
          colName: col.name,
          fill: vName || toHex(fill.color),
        });
      }
    }
  }
}

function checkDuplicateIdsInList(node, screenName) {
  if (node.layoutMode !== 'VERTICAL' || !Array.isArray(node.children)) return;
  const visible = node.children.filter((c) => c && c.visible !== false);
  if (visible.length < 3) return;
  const keyCounts = new Map();
  let prevKey = null;
  let consecutive = 0;
  for (const row of visible) {
    if (typeof row.findOne !== 'function') continue;
    const keyNode = row.findOne(
      (n) => n.visible !== false && n.type === 'TEXT' && typeof n.characters === 'string' && TASK_KEY_RE.test(n.characters)
    );
    if (!keyNode) {
      prevKey = null;
      continue;
    }
    const m = keyNode.characters.match(TASK_KEY_RE);
    if (!m) continue;
    const k = m[0];
    keyCounts.set(k, (keyCounts.get(k) || 0) + 1);
    if (k === prevKey) {
      consecutive += 1;
    } else {
      prevKey = k;
    }
  }
  const repeated = [...keyCounts.entries()].filter(([, n]) => n >= 3);
  if (consecutive >= 2 || repeated.length > 0) {
    counts.duplicateIdsInList += 1;
    pushSample(samples.duplicateIdsInList, SAMPLE_LIMIT, {
      screen: screenName,
      listId: node.id,
      listName: node.name,
      consecutive,
      repeated,
    });
  }
}

function checkPlaceholderTextsDeep(node, screenName) {
  if (!node || node.visible === false) return;
  if (node.type === 'TEXT' && typeof node.characters === 'string') {
    const t = node.characters.trim();
    if (PLACEHOLDER_RE.test(t)) {
      counts.placeholderText += 1;
      pushSample(samples.placeholderText, SAMPLE_LIMIT, {
        screen: screenName,
        id: node.id,
        text: t,
      });
    }
    return;
  }
  if ('children' in node && Array.isArray(node.children)) {
    for (const c of node.children) {
      checkPlaceholderTextsDeep(c, screenName);
    }
  }
}

function checkRowHeightMismatch(node, screenName) {
  if (node.layoutMode !== 'HORIZONTAL' || !Array.isArray(node.children)) return;
  const toolbarItems = [];
  const metaItems = [];
  for (const child of node.children) {
    if (!child || child.visible === false || child.type !== 'INSTANCE') continue;
    const h = Math.round(child.height);
    if (TOOLBAR_CTRL_RE.test(child.name || '')) {
      toolbarItems.push({ name: child.name, h });
    } else if (META_CTRL_RE.test(child.name || '')) {
      metaItems.push({ name: child.name, h });
    }
  }
  const inspect = (group, items, maxDiff) => {
    if (items.length < 2) return;
    let minH = items[0].h;
    let maxH = items[0].h;
    for (const it of items) {
      if (it.h < minH) minH = it.h;
      if (it.h > maxH) maxH = it.h;
    }
    if (maxH - minH > maxDiff) {
      counts.rowHeightMismatch += 1;
      pushSample(samples.rowHeightMismatch, SAMPLE_LIMIT, {
        screen: screenName,
        rowId: node.id,
        rowName: node.name,
        group,
        diff: maxH - minH,
        items,
      });
    }
  };
  inspect('toolbar', toolbarItems, 0);
  inspect('meta', metaItems, 2);
}

async function checkInstanceDistortion(node, screenName) {
  let main = null;
  try {
    main = await node.getMainComponentAsync();
  } catch {
    return;
  }
  if (!main) return;
  const masterName =
    main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent.name : main.name;
  if (!MONITORED_MASTER_RE.test(masterName)) return;

  const dh = Math.abs(Math.round(node.height) - Math.round(main.height));
  if (dh > 0) {
    counts.instanceDistortions += 1;
    pushSample(samples.instanceDistortions, SAMPLE_LIMIT, {
      screen: screenName,
      id: node.id,
      master: masterName,
      issue: 'heightMismatch',
      actual: Math.round(node.height),
      expected: Math.round(main.height),
    });
  }

  if (SQUARE_MASTER_RE.test(masterName)) {
    const dw = Math.abs(Math.round(node.width) - Math.round(main.width));
    if (dw > 0) {
      counts.instanceDistortions += 1;
      pushSample(samples.instanceDistortions, SAMPLE_LIMIT, {
        screen: screenName,
        id: node.id,
        master: masterName,
        issue: 'widthMismatch',
        actual: Math.round(node.width),
        expected: Math.round(main.width),
      });
    }
  }

  if (node.type === 'INSTANCE' && typeof node.findOne === 'function') {
    const instText = node.findOne((n) => n.type === 'TEXT');
    const mainText = main.findOne((n) => n.type === 'TEXT');
    if (
      instText &&
      mainText &&
      typeof instText.fontSize === 'number' &&
      typeof mainText.fontSize === 'number' &&
      instText.fontSize !== mainText.fontSize
    ) {
      counts.instanceDistortions += 1;
      pushSample(samples.instanceDistortions, SAMPLE_LIMIT, {
        screen: screenName,
        id: node.id,
        master: masterName,
        issue: 'fontSizeOverride',
        actual: instText.fontSize,
        expected: mainText.fontSize,
      });
    }
  }
}

async function walk(node, screenName, ctx) {
  if (!node || node.visible === false) return;

  const isAvatarStack = ctx.inAvatarStack || /AvatarStack/i.test(node.name || '');
  const inSmallExempt = ctx.inSmallExempt || SMALL_FONT_EXEMPT_RE.test(node.name || '');

  checkStrokeAlign(node, screenName, isAvatarStack);
  checkTextOverflowOrClip(node, screenName, ctx.clipAncestor);

  if (node.type === 'INSTANCE') {
    await checkInstanceDistortion(node, screenName);
    if (!IS_CORE_PAGE) checkPlaceholderTextsDeep(node, screenName);
    checkTextOverflowDeepInInstance(node, screenName, ctx.clipAncestor, false);
    return;
  }

  checkUnboundPaints(node, screenName);
  checkUnboundRadius(node, screenName);
  checkFontDrift(node, screenName, inSmallExempt);

  if (ctx.inCoreMO && (node.type === 'FRAME' || node.type === 'RECTANGLE' || node.type === 'ELLIPSE')) {
    const styled = hasVisiblePaint(node.fills) || hasVisiblePaint(node.strokes) || hasNonZeroRadius(node);
    const isDataviz =
      DATAVIZ_EXEMPT_NAME_RE.test(node.name || '') ||
      (node.parent && /Waveform|AudioPlayer/i.test(node.parent.name || '') && node.type === 'RECTANGLE');
    if (styled && !/AvatarStack/i.test(node.name || '') && !isDataviz) {
      counts.coreImpurities += 1;
      pushSample(samples.coreImpurities, SAMPLE_LIMIT, {
        screen: screenName,
        id: node.id,
        type: node.type,
        name: node.name,
      });
    }
  } else if (node.type === 'FRAME' && node.parent && node.parent.type !== 'PAGE') {
    const isCoreShowcase = IS_CORE_PAGE && CORE_SHOWCASE_CARD_RE.test(node.name || '');
    const styled = hasVisiblePaint(node.fills) || hasVisiblePaint(node.strokes) || hasNonZeroRadius(node);
    const hasRole = ROLE_FRAME_RE.test(node.name || '');
    if (!isCoreShowcase && (styled || hasRole)) {
      counts.rawStyledFrames += 1;
      pushSample(samples.rawStyledFrames, SAMPLE_LIMIT, {
        screen: screenName,
        id: node.id,
        name: node.name,
        w: Math.round(node.width),
        h: Math.round(node.height),
        styled,
      });
    }
  }

  if (node.type === 'TEXT' && typeof node.characters === 'string') {
    if (UNICODE_GLYPH_RE.test(node.characters)) {
      counts.unicodeGlyphs += 1;
      pushSample(samples.unicodeGlyphs, SAMPLE_LIMIT, {
        screen: screenName,
        id: node.id,
        text: node.characters.slice(0, 60),
      });
    }
    if (!IS_CORE_PAGE && PLACEHOLDER_RE.test(node.characters.trim())) {
      counts.placeholderText += 1;
      pushSample(samples.placeholderText, SAMPLE_LIMIT, {
        screen: screenName,
        id: node.id,
        text: node.characters.trim(),
      });
    }
  }

  if ('children' in node && Array.isArray(node.children)) {
    checkRowHeightMismatch(node, screenName);
    checkDoubleBorder(node, screenName, isAvatarStack);
    checkDuplicateIdsInList(node, screenName);
    await checkSplitPaneFillDrift(node, screenName);

    const nextClip = node.clipsContent === true ? node : ctx.clipAncestor;
    const nextCtx = {
      inAvatarStack: isAvatarStack,
      inSmallExempt,
      clipAncestor: nextClip,
      inCoreMO:
        ctx.inCoreMO ||
        (IS_CORE_PAGE &&
          (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET') &&
          /^(02 · Molecules|03 · Organisms)/i.test(screenName)),
    };
    for (const child of node.children) {
      await walk(child, screenName, nextCtx);
    }
  }
}

for (const top of page.children) {
  if (top.visible === false) continue;
  if (top.type !== 'FRAME' && top.type !== 'SECTION' && top.type !== 'COMPONENT' && top.type !== 'COMPONENT_SET') {
    continue;
  }
  screensChecked += 1;
  await walk(top, top.name, {
    inAvatarStack: /AvatarStack/i.test(top.name || ''),
    inSmallExempt: SMALL_FONT_EXEMPT_RE.test(top.name || ''),
    clipAncestor: top.clipsContent === true ? top : null,
    inCoreMO: false,
  });
}

const totalIssues = Object.values(counts).reduce((sum, n) => sum + n, 0);

return {
  page: { id: page.id, name: page.name, isCore: IS_CORE_PAGE },
  screensChecked,
  gate: { totalIssues, pass: totalIssues === 0 },
  counts,
  samples,
};
