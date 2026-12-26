#!/usr/bin/env node
// Deterministic generator of `parity-checks-*.json` files directly from
// `figma-spec/components.json` + project `parity-map.json`.
//
// Usage:
//   node generate_parity_checks.mjs --spec-dir ./figma-spec [--map ./figma-spec/parity-map.json] [--out-dir ./figma-spec/parity-checks]

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function hexToRgb(hex) {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

export function indexComponents(componentsJson) {
  const byName = new Map();
  for (const bucket of ['atoms', 'molecules', 'organisms', 'templates']) {
    const list = Array.isArray(componentsJson[bucket]) ? componentsJson[bucket] : [];
    for (const comp of list) {
      if (comp.type === 'COMPONENT_SET' && Array.isArray(comp.variants)) {
        for (const variant of comp.variants) {
          byName.set(`${comp.name} [${variant.name}]`, {
            name: `${comp.name} [${variant.name}]`,
            component: comp.name,
            variant: variant.name,
            spec: variant.spec,
          });
        }
        if (!byName.has(comp.name) && comp.variants[0]?.spec) {
          byName.set(comp.name, {
            name: comp.name,
            component: comp.name,
            variant: comp.variants[0].name,
            spec: comp.variants[0].spec,
          });
        }
      } else if (comp.spec) {
        byName.set(comp.name, {
          name: comp.name,
          component: comp.name,
          variant: null,
          spec: comp.spec,
        });
      }
    }
  }
  return byName;
}

function findFirstTextNode(spec) {
  if (!spec || typeof spec !== 'object') return null;
  if (spec.type === 'TEXT' && spec.text) return { text: spec.text, fills: spec.fills };
  if (Array.isArray(spec.children)) {
    for (const child of spec.children) {
      const found = findFirstTextNode(child);
      if (found) return found;
    }
  }
  return null;
}

export function buildCheckFromSpec(item, entry) {
  const spec = entry.spec || {};
  const expected = {};

  if (!item.skipBg) {
    if (Array.isArray(spec.fills) && spec.fills.length > 0 && spec.fills[0].hex) {
      const rgb = hexToRgb(spec.fills[0].hex);
      if (rgb) expected.backgroundColor = rgb;
    } else if (Array.isArray(spec.fills) && spec.fills.length === 0) {
      expected.backgroundColor = 'rgba(0, 0, 0, 0)';
    }
  }

  if (!item.skipShadow && Array.isArray(spec.effects) && spec.effects.length === 0) {
    expected.boxShadow = 'none';
  }

  if (!item.skipRadius && typeof spec.radius === 'number' && spec.radius > 0 && spec.radius < 100) {
    expected.borderRadius = `${spec.radius}px`;
  }

  if (!item.skipHeight && typeof spec.h === 'number' && spec.h > 0 && spec.h <= 48) {
    expected.height = `${spec.h.toFixed(1)}px`;
  }

  if (item.includeBorder && Array.isArray(spec.strokes) && spec.strokes.length > 0 && typeof spec.strokeWeight === 'number' && spec.strokeWeight > 0) {
    expected.borderTopWidth = `${spec.strokeWeight}px`;
    const rgb = spec.strokes[0].hex ? hexToRgb(spec.strokes[0].hex) : null;
    if (rgb) expected.borderTopColor = rgb;
  }

  if (item.includeLayout && spec.layout && typeof spec.layout === 'object') {
    if (typeof spec.layout.gap === 'number') expected.gap = `${spec.layout.gap}px`;
    if (Array.isArray(spec.layout.pad) && spec.layout.pad.length === 4) {
      expected.paddingTop = `${spec.layout.pad[0]}px`;
      expected.paddingLeft = `${spec.layout.pad[3]}px`;
    }
  }

  if (item.includeTypography) {
    const found = findFirstTextNode(spec);
    if (found?.text) {
      const { text, fills } = found;
      if (typeof text.fontSize === 'number') expected.fontSize = `${text.fontSize}px`;
      if (typeof text.fontWeight === 'number') expected.fontWeight = String(text.fontWeight);
      if (text.lineHeight && typeof text.lineHeight === 'object' && text.lineHeight.unit === 'PIXELS' && typeof text.lineHeight.value === 'number') {
        if (item.includeLineHeight) expected.lineHeight = `${text.lineHeight.value}px`;
      }
      if (!item.skipTextColor && Array.isArray(fills) && fills[0]?.hex) {
        const rgb = hexToRgb(fills[0].hex);
        if (rgb) expected.color = rgb;
      }
    }
  }

  if (item.extraExpected && typeof item.extraExpected === 'object') {
    Object.assign(expected, item.extraExpected);
  }

  const check = {
    name: item.name || item.component,
    selector: item.selector,
    expect: expected,
  };
  if (item.checkChildOverflow) check.checkChildOverflow = true;
  if (item.noOverflow === false) check.noOverflow = false;
  if (item.rowSelector) check.rowSelector = item.rowSelector;
  if (item.crop) check.crop = item.crop;
  if (Array.isArray(item.contentSlots)) check.contentSlots = item.contentSlots;
  if (typeof item.noDuplicateSlotText === 'boolean') check.noDuplicateSlotText = item.noDuplicateSlotText;
  if (item.scrollIntoView) check.scrollIntoView = true;
  return check;
}

export function generateParityChecks({ specDir, mapPath, outDir }) {
  const absSpecDir = resolve(specDir);
  const absMapPath = resolve(mapPath || join(absSpecDir, 'parity-map.json'));
  const absOutDir = resolve(outDir || join(absSpecDir, 'parity-checks'));

  if (!existsSync(join(absSpecDir, 'components.json'))) {
    throw new Error(`Missing components.json in ${absSpecDir}`);
  }
  if (!existsSync(absMapPath)) {
    throw new Error(`Missing parity-map.json at ${absMapPath}`);
  }

  const componentsJson = JSON.parse(readFileSync(join(absSpecDir, 'components.json'), 'utf8'));
  const parityMap = JSON.parse(readFileSync(absMapPath, 'utf8'));
  const byName = indexComponents(componentsJson);

  mkdirSync(absOutDir, { recursive: true });
  const manifest = [];
  const missingComponents = [];
  const emptyRoutes = [];

  for (const route of parityMap.routes || []) {
    const checks = [];
    for (const item of route.items || []) {
      const entry = byName.get(item.component);
      if (!entry) {
        missingComponents.push(`${route.id}: "${item.component}"`);
        continue;
      }
      checks.push(buildCheckFromSpec(item, entry));
    }

    if (checks.length === 0) {
      emptyRoutes.push(route.id || '?');
    }

    const fileName = `parity-checks-${route.id}.json`;
    const filePath = join(absOutDir, fileName);
    writeFileSync(filePath, JSON.stringify(checks, null, 2), 'utf8');
    manifest.push({
      id: route.id,
      file: filePath,
      url: route.url,
      viewport: route.viewport || '1440x900',
      waitFor: route.waitFor || 'body',
      checksCount: checks.length,
    });
  }

  const manifestPath = join(absOutDir, 'manifest.json');
  writeFileSync(
    manifestPath,
    JSON.stringify({ generatedAt: new Date().toISOString(), routes: manifest, missingComponents, emptyRoutes }, null, 2),
    'utf8',
  );

  return { outDir: absOutDir, manifestPath, routes: manifest, missingComponents, emptyRoutes };
}

function parseArgs(argv) {
  const args = { specDir: './figma-spec', mapPath: null, outDir: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--spec-dir' && argv[i + 1]) args.specDir = argv[++i];
    else if (argv[i] === '--map' && argv[i + 1]) args.mapPath = argv[++i];
    else if (argv[i] === '--out-dir' && argv[i + 1]) args.outDir = argv[++i];
  }
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const res = generateParityChecks(args);
  console.log(`Generated ${res.routes.length} parity check file(s) in ${res.outDir}`);
  for (const r of res.routes) {
    console.log(`  - ${r.id}: ${r.checksCount} checks -> ${r.file}`);
  }
  if (res.missingComponents.length > 0) {
    console.error(`Missing components in components.json (${res.missingComponents.length}):`);
    for (const m of res.missingComponents) console.error(`  - ${m}`);
    process.exitCode = 1;
  }
  if (res.emptyRoutes.length > 0) {
    console.error(`Routes with 0 generated checks (${res.emptyRoutes.length}): ${res.emptyRoutes.join(', ')}`);
    process.exitCode = 1;
  }
}
