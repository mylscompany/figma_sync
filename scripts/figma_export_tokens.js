// Snippet to run inside the `use_figma` MCP tool.
// Exports the full Figma local variable tree (Primitives + Light/Dark Semantic + Spacing/Radius)
// to verify or generate CSS custom properties 1-to-1 with Figma.
// The result is keyed by collection name and can be saved as-is to `figma-spec/tokens.json`
// (see docs/figma-spec-format.md).

const collections = await figma.variables.getLocalVariableCollectionsAsync();
const variables = await figma.variables.getLocalVariablesAsync();
const varById = new Map(variables.map((v) => [v.id, v]));

function rgbaToCss(c) {
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  if (c.a !== undefined && c.a < 0.999) return `rgba(${r}, ${g}, ${b}, ${Number(c.a.toFixed(3))})`;
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`.toUpperCase();
}

function formatVal(val) {
  if (val && typeof val === 'object' && val.type === 'VARIABLE_ALIAS') {
    const target = varById.get(val.id);
    return target ? `alias(${target.name})` : val.id;
  }
  if (val && typeof val === 'object' && 'r' in val) return rgbaToCss(val);
  return val;
}

return Object.fromEntries(collections.map((col) => [col.name, {
  modes: col.modes.map((m) => m.name),
  variables: col.variableIds
    .map((id) => varById.get(id))
    .filter(Boolean)
    .map((v) => ({
      name: v.name,
      type: v.resolvedType,
      webSyntax: v.codeSyntax?.WEB ?? null,
      values: Object.fromEntries(col.modes.map((m) => [m.name, formatVal(v.valuesByMode[m.modeId])])),
    })),
}]));
