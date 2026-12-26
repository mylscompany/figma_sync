// Batch exporter snippet to run inside the `use_figma` MCP tool.
// Replaces ad-hoc extraction loops with ONE deterministic exporter for all three
// page-level JSON artifacts in `figma-spec/`:
//   - MODE = 'icons'      -> `02 · Icons` -> `icons.json` (SVG_STRING markup)
//   - MODE = 'components' -> `01 · Design System · Core` -> `components.json` (atoms/molecules/organisms/templates)
//   - MODE = 'screens'    -> `03 · Interactive Prototype` -> `screens.json` (full recursive tree, MAX_DEPTH = Infinity)
//
// Usage:
//   1. Set `MODE` and `TARGET_PAGE_ID`.
//   2. Paste the script body into a `use_figma` call (strictly 1 `setCurrentPageAsync` per call).
//   3. Save the returned JSON to `figma-spec/<file>.json` and run `validate_figma_spec.mjs`.

const MODE = 'components'; // 'icons' | 'components' | 'screens'
const TARGET_PAGE_ID = 'REPLACE_WITH_PAGE_ID';
const MAX_DEPTH = Infinity;

const page = await figma.getNodeByIdAsync(TARGET_PAGE_ID);
if (!page || page.type !== 'PAGE') {
  throw new Error(`Page not found: ${TARGET_PAGE_ID}`);
}
await figma.setCurrentPageAsync(page);

const allVars = await figma.variables.getLocalVariablesAsync();
const varNameById = new Map(allVars.map((v) => [v.id, v.name]));

function resolveBoundVar(alias) {
  if (!alias) return null;
  if (Array.isArray(alias)) return alias.map(resolveBoundVar).filter(Boolean);
  if (typeof alias === 'object' && alias.id) return varNameById.get(alias.id) ?? alias.id;
  return null;
}

function rgbToHex(c) {
  if (!c) return null;
  const h = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`.toUpperCase();
}

function serializePaint(p) {
  if (!p || p.visible === false) return null;
  const boundColor = p.boundVariables?.color ? resolveBoundVar(p.boundVariables.color) : null;
  if (p.type === 'SOLID') {
    return {
      hex: rgbToHex(p.color),
      ...(boundColor ? { var: boundColor } : {}),
      ...(p.opacity !== undefined && p.opacity < 1 ? { opacity: Number(p.opacity.toFixed(2)) } : {}),
    };
  }
  return { type: p.type };
}

function serializeEffect(e) {
  if (!e || e.visible === false) return null;
  return {
    type: e.type,
    x: e.offset?.x ?? 0,
    y: e.offset?.y ?? 0,
    blur: e.radius ?? 0,
    spread: e.spread ?? 0,
    hex: rgbToHex(e.color),
    alpha: e.color?.a !== undefined ? Number(e.color.a.toFixed(3)) : 1,
  };
}

async function dumpNode(node, depth = 0) {
  if (!node || node.visible === false || depth > MAX_DEPTH) return null;
  const fills = Array.isArray(node.fills) ? node.fills.map(serializePaint).filter(Boolean) : [];
  const strokes = Array.isArray(node.strokes) ? node.strokes.map(serializePaint).filter(Boolean) : [];
  const effects = Array.isArray(node.effects) ? node.effects.map(serializeEffect).filter(Boolean) : [];

  const out = {
    id: node.id,
    name: node.name,
    type: node.type,
    w: Math.round(node.width ?? 0),
    h: Math.round(node.height ?? 0),
    fills,
    strokes,
    strokeWeight: typeof node.strokeWeight === 'number' ? node.strokeWeight : null,
    effects,
  };

  if (node.type === 'INSTANCE') {
    const main = await node.getMainComponentAsync();
    const parentSet = main?.parent?.type === 'COMPONENT_SET' ? main.parent : null;
    out.componentRef = {
      component: parentSet ? parentSet.name : main?.name ?? null,
      variant: parentSet ? main?.name ?? null : null,
    };
  }

  if (node.boundVariables && Object.keys(node.boundVariables).length > 0) {
    const bv = {};
    for (const [k, v] of Object.entries(node.boundVariables)) {
      if (k === 'fills' || k === 'strokes') continue;
      const resolved = resolveBoundVar(v);
      if (resolved) bv[k] = resolved;
    }
    if (Object.keys(bv).length > 0) out.boundVars = bv;
  }

  if ('cornerRadius' in node) {
    out.radius =
      typeof node.cornerRadius === 'number'
        ? node.cornerRadius
        : [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius];
  }
  if ('layoutMode' in node && node.layoutMode && node.layoutMode !== 'NONE') {
    out.layout = {
      dir: node.layoutMode,
      gap: node.itemSpacing ?? 0,
      pad: [node.paddingTop ?? 0, node.paddingRight ?? 0, node.paddingBottom ?? 0, node.paddingLeft ?? 0],
      mainAlign: node.primaryAxisAlignItems,
      crossAlign: node.counterAxisAlignItems,
    };
  }
  if (node.type === 'TEXT') {
    out.text = {
      chars: node.characters || '',
      fontFamily: node.fontName && typeof node.fontName === 'object' ? node.fontName.family ?? null : null,
      fontSize: typeof node.fontSize === 'number' ? node.fontSize : null,
      fontWeight: typeof node.fontWeight === 'number' ? node.fontWeight : null,
      lineHeight: node.lineHeight,
      letterSpacing: node.letterSpacing ?? null,
      decoration: node.textDecoration,
    };
  }
  if ('children' in node && Array.isArray(node.children)) {
    if (depth < MAX_DEPTH) {
      const kids = [];
      for (const c of node.children) {
        const dumped = await dumpNode(c, depth + 1);
        if (dumped) kids.push(dumped);
      }
      out.children = kids;
    } else if (node.children.length > 0) {
      out.truncated = true;
      out.childCount = node.children.length;
    }
  }
  return out;
}

function classifyBucket(ancestors) {
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const name = String(ancestors[i] || '');
    if (/\btemplates?\b|^TemplateCard\b|^04\s*·\s*Templates/i.test(name)) return 'templates';
    if (/\borganisms?\b|^OrgCard\b|^03\s*·\s*Organisms/i.test(name)) return 'organisms';
    if (/\bmolecules?\b|^MolCard\b|^02\s*·\s*Molecules/i.test(name)) return 'molecules';
    if (/\batoms?\b|^AtomCard\b|^01\s*·\s*Atoms/i.test(name)) return 'atoms';
  }
  return 'atoms';
}

if (MODE === 'icons') {
  const comps = page.findAllWithCriteria({ types: ['COMPONENT'] });
  const icons = [];
  for (const c of comps) {
    if (c.visible === false) continue;
    const svg = await c.exportAsync({ format: 'SVG_STRING' });
    icons.push({
      id: c.id,
      name: c.name,
      w: Math.round(c.width ?? 0),
      h: Math.round(c.height ?? 0),
      svg,
    });
  }
  return { count: icons.length, icons };
}

if (MODE === 'components') {
  const buckets = { atoms: [], molecules: [], organisms: [], templates: [] };
  const visitedSets = new Set();

  async function collect(node, ancestors) {
    if (!node || node.visible === false) return;
    if (node.type === 'COMPONENT_SET') {
      if (visitedSets.has(node.id)) return;
      visitedSets.add(node.id);
      const bucket = classifyBucket([...ancestors, node.name]);
      const variants = [];
      for (const child of node.children || []) {
        if (child.type !== 'COMPONENT' || child.visible === false) continue;
        variants.push({
          id: child.id,
          name: child.name,
          spec: await dumpNode(child, 0),
        });
      }
      buckets[bucket].push({
        id: node.id,
        name: node.name,
        type: 'COMPONENT_SET',
        variants,
      });
      return;
    }
    if (node.type === 'COMPONENT') {
      if (node.parent && node.parent.type === 'COMPONENT_SET') return;
      const bucket = classifyBucket([...ancestors, node.name]);
      buckets[bucket].push({
        id: node.id,
        name: node.name,
        type: 'COMPONENT',
        spec: await dumpNode(node, 0),
      });
      return;
    }
    if ('children' in node && Array.isArray(node.children)) {
      const nextAnc = [...ancestors, node.name];
      for (const child of node.children) {
        await collect(child, nextAnc);
      }
    }
  }

  for (const top of page.children) {
    await collect(top, []);
  }
  return buckets;
}

if (MODE === 'screens') {
  const screens = [];
  for (const top of page.children) {
    if (!top || top.visible === false) continue;
    if (top.type !== 'FRAME' && top.type !== 'SECTION') continue;
    const dumped = await dumpNode(top, 0);
    if (dumped) screens.push(dumped);
  }
  return { count: screens.length, screens };
}

throw new Error(`Unknown MODE: ${MODE} (expected "icons", "components", or "screens")`);
