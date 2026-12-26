// v2 Snippet to run inside `use_figma` MCP tool.
// Extracts BOTH raw computed values AND the exact Figma property tree:
//   - `boundVariables` (variable names for fills, strokes, padding, gap, radius)
//   - `componentRef` (mainComponent name + variantProperties for every INSTANCE)
//   - `effects` ([] explicitly means `box-shadow: none`)
// Replace NODE_ID before running.

const NODE_ID = 'REPLACE_WITH_NODE_ID';
// Unlimited depth by default so screens.json is ALWAYS complete (no silently pruned containers).
// Only set a finite cap for debugging; truncated nodes are flagged and rejected by validate_figma_spec.mjs.
const MAX_DEPTH = Infinity;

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
    effects, // [] explicitly means `box-shadow: none`!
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
      if (k === 'fills' || k === 'strokes') continue; // already attached per paint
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

const root = await figma.getNodeByIdAsync(NODE_ID);
if (!root) throw new Error(`Node not found: ${NODE_ID}`);
return await dumpNode(root, 0);
