#!/usr/bin/env node
// Universal validator for a `figma-spec/` directory (format: docs/figma-spec-format.md).
// Fails with exit code 1 whenever any export file is a stub/index missing
// full component trees, bound variables, SVG markup, or referential integrity.
//
// Usage:
//   node validate_figma_spec.mjs [--spec-dir ./figma-spec] [--require-parity-map]

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SVG_PRIMITIVE_RE = /<(?:path|circle|rect|line|polyline|polygon|ellipse)\b/i;

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function readJson(filePath, errors) {
  if (!existsSync(filePath)) {
    errors.push(`Missing file: ${filePath}`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (err) {
    errors.push(`Invalid JSON in ${filePath}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

function hasValidSpecNode(spec, label, errors) {
  if (!isPlainObject(spec)) {
    errors.push(`${label}: missing spec object (fills/strokes/effects/w/h)`);
    return false;
  }
  const missing = [];
  for (const field of ['w', 'h', 'fills', 'strokes', 'effects']) {
    if (!(field in spec)) missing.push(field);
  }
  if (missing.length > 0) {
    errors.push(`${label}: spec missing required fields: ${missing.join(', ')}`);
    return false;
  }
  if (!Array.isArray(spec.fills) || !Array.isArray(spec.strokes) || !Array.isArray(spec.effects)) {
    errors.push(`${label}: spec fills/strokes/effects must be arrays`);
    return false;
  }
  return true;
}

function walkTree(nodes, visitor) {
  if (!Array.isArray(nodes)) return;
  for (const node of nodes) {
    if (!isPlainObject(node)) continue;
    visitor(node);
    if (Array.isArray(node.children)) {
      walkTree(node.children, visitor);
    }
  }
}

export function validateParityMap(parityMap, knownComponentNames, errors) {
  let parityRoutes = 0;
  let parityItems = 0;
  if (!isPlainObject(parityMap)) {
    errors.push('parity-map.json: root must be a JSON object with a "routes" array');
    return { parityRoutes, parityItems };
  }
  const routes = parityMap.routes;
  if (!Array.isArray(routes) || routes.length === 0) {
    errors.push('parity-map.json: "routes" must be a non-empty array');
    return { parityRoutes, parityItems };
  }
  for (const route of routes) {
    const rLabel = `parity-map.json.routes[${route?.id || '?'}]`;
    if (!route?.id || !route?.url) {
      errors.push(`${rLabel}: missing required "id" or "url"`);
    }
    if (!Array.isArray(route?.items) || route.items.length === 0) {
      errors.push(`${rLabel}: "items" must be a non-empty array`);
      continue;
    }
    parityRoutes += 1;
    for (const item of route.items) {
      const iLabel = `${rLabel}.items[${item?.name || item?.component || '?'}]`;
      if (!item?.component || !item?.selector) {
        errors.push(`${iLabel}: missing required "component" or "selector"`);
        continue;
      }
      parityItems += 1;
      if (knownComponentNames && knownComponentNames.size > 0 && !knownComponentNames.has(item.component)) {
        errors.push(`${iLabel}: component "${item.component}" not found in components.json`);
      }
      const hasSlots = Array.isArray(item.contentSlots) && item.contentSlots.length > 0;
      const hasExtra = isPlainObject(item.extraExpected) && Object.keys(item.extraExpected).length > 0;
      const hasRow = Boolean(item.rowSelector);
      const skipsAllCss = item.skipBg && item.skipShadow && item.skipRadius && item.skipHeight && !item.includeTypography;
      if (!hasSlots && !hasExtra && !hasRow && skipsAllCss) {
        errors.push(`${iLabel}: item defines no active CSS check, contentSlots, extraExpected, or rowSelector`);
      }
    }
  }
  return { parityRoutes, parityItems };
}

export function validateFigmaSpecDir(specDir, { requireParityMap = false, allowNoTemplates = false } = {}) {
  const dir = resolve(specDir);
  const errors = [];
  const stats = {
    tokensCollections: 0,
    icons: 0,
    components: 0,
    byLayer: { atoms: 0, molecules: 0, organisms: 0, templates: 0 },
    variants: 0,
    screens: 0,
    screenComponentRefs: 0,
    screenBoundVarNodes: 0,
    parityRoutes: 0,
    parityItems: 0,
  };

  // 1. tokens.json
  const tokens = readJson(resolve(dir, 'tokens.json'), errors);
  if (isPlainObject(tokens)) {
    const requiredCollections = ['Primitives', 'Color', 'Spacing & Radius'];
    for (const colName of requiredCollections) {
      const col = tokens[colName];
      if (!isPlainObject(col)) {
        errors.push(`tokens.json: missing collection "${colName}"`);
        continue;
      }
      stats.tokensCollections += 1;
      const vars = Array.isArray(col.variables)
        ? col.variables
        : isPlainObject(col.variables)
          ? Object.keys(col.variables)
          : [];
      if (vars.length === 0) {
        errors.push(`tokens.json: collection "${colName}" has no variables`);
      }
      if (colName === 'Color') {
        const modes = Array.isArray(col.modes) ? col.modes : [];
        const hasLight = modes.some((m) => /light/i.test(String(m)));
        const hasDark = modes.some((m) => /dark/i.test(String(m)));
        if (!hasLight || !hasDark) {
          errors.push(`tokens.json: "Color" must include both Light and Dark modes (found: ${JSON.stringify(modes)})`);
        }
      }
    }
  }

  // 2. icons.json
  const knownComponentNames = new Set();
  const iconsData = readJson(resolve(dir, 'icons.json'), errors);
  if (isPlainObject(iconsData)) {
    const icons = iconsData.icons;
    if (!Array.isArray(icons) || icons.length === 0) {
      errors.push('icons.json: "icons" must be a non-empty array');
    } else {
      stats.icons = icons.length;
      if (typeof iconsData.count === 'number' && iconsData.count !== icons.length) {
        errors.push(`icons.json: count (${iconsData.count}) !== icons.length (${icons.length})`);
      }
      for (const icon of icons) {
        const label = `icons.json[${icon?.id || icon?.name || '?'}]`;
        if (!icon?.id || !icon?.name || typeof icon?.w !== 'number' || typeof icon?.h !== 'number') {
          errors.push(`${label}: missing id/name/w/h`);
        } else {
          knownComponentNames.add(icon.name);
        }
        const svg = icon?.svg;
        if (typeof svg !== 'string' || !svg.trim()) {
          errors.push(`${label}: missing non-empty "svg" string`);
        } else if (!svg.includes('<svg') || !/viewBox\s*=/i.test(svg) || !SVG_PRIMITIVE_RE.test(svg)) {
          errors.push(`${label}: "svg" must contain <svg, viewBox=, and at least one vector primitive`);
        }
      }
    }
  }

  // 3. components.json
  const componentsData = readJson(resolve(dir, 'components.json'), errors);
  if (isPlainObject(componentsData)) {
    const requiredBuckets =
      allowNoTemplates && !('templates' in componentsData)
        ? ['atoms', 'molecules', 'organisms']
        : ['atoms', 'molecules', 'organisms', 'templates'];
    for (const bucket of requiredBuckets) {
      const list = componentsData[bucket];
      if (!Array.isArray(list) || list.length === 0) {
        errors.push(`components.json: "${bucket}" must be a non-empty array`);
        continue;
      }
      for (const comp of list) {
        const label = `components.json.${bucket}[${comp?.name || comp?.id || '?'}]`;
        if (!comp?.id || !comp?.name || !comp?.type) {
          errors.push(`${label}: missing id/name/type`);
          continue;
        }
        stats.components += 1;
        stats.byLayer[bucket] += 1;
        knownComponentNames.add(comp.name);
        if (comp.type === 'COMPONENT_SET') {
          if (!Array.isArray(comp.variants) || comp.variants.length === 0) {
            errors.push(`${label}: COMPONENT_SET must have non-empty "variants" array`);
            continue;
          }
          for (const variant of comp.variants) {
            const vLabel = `${label}.variant[${variant?.name || variant?.id || '?'}]`;
            stats.variants += 1;
            if (variant?.name) knownComponentNames.add(`${comp.name} [${variant.name}]`);
            hasValidSpecNode(variant?.spec, vLabel, errors);
          }
        } else {
          hasValidSpecNode(comp.spec, label, errors);
        }
      }
    }
  }

  // 4. screens.json + 5. referential integrity
  const screensData = readJson(resolve(dir, 'screens.json'), errors);
  const missingRefs = new Map();
  if (isPlainObject(screensData)) {
    const screens = screensData.screens;
    if (!Array.isArray(screens) || screens.length === 0) {
      errors.push('screens.json: "screens" must be a non-empty array');
    } else {
      stats.screens = screens.length;
      if (typeof screensData.count === 'number' && screensData.count !== screens.length) {
        errors.push(`screens.json: count (${screensData.count}) !== screens.length (${screens.length})`);
      }
      for (const screen of screens) {
        const label = `screens.json[${screen?.id || ''} ${screen?.name || '?'}]`;
        if (!screen?.id || !screen?.name || typeof screen?.w !== 'number' || typeof screen?.h !== 'number') {
          errors.push(`${label}: missing id/name/w/h`);
        }
        if (!Array.isArray(screen?.children) || screen.children.length === 0) {
          errors.push(`${label}: missing non-empty "children" tree (stub screen index)`);
          continue;
        }
        let refCount = 0;
        let boundVarCount = 0;
        let truncatedCount = 0;
        let prunedContainers = [];
        walkTree(screen.children, (node) => {
          if (node.truncated === true) {
            truncatedCount += 1;
          }
          // Catch depth-pruned auto-layout containers (e.g. LimitsRow1/AccountsRow exported without children)
          if (
            (node.type === 'FRAME' || node.type === 'SECTION') &&
            isPlainObject(node.layout) &&
            !Array.isArray(node.children) &&
            typeof node.w === 'number' &&
            typeof node.h === 'number' &&
            node.w >= 120 &&
            node.h >= 40
          ) {
            prunedContainers.push(`${node.id || '?'} "${node.name || '?'}" (${node.w}x${node.h})`);
          }
          if (isPlainObject(node.componentRef) && node.componentRef.component) {
            refCount += 1;
            stats.screenComponentRefs += 1;
            const compName = node.componentRef.component;
            if (knownComponentNames.size > 0 && !knownComponentNames.has(compName)) {
              missingRefs.set(compName, (missingRefs.get(compName) || 0) + 1);
            }
          }
          if (isPlainObject(node.boundVars) && Object.keys(node.boundVars).length > 0) {
            boundVarCount += 1;
            stats.screenBoundVarNodes += 1;
          }
        });
        if (truncatedCount > 0) {
          errors.push(`${label}: contains ${truncatedCount} truncated node(s) — re-export full screen tree without depth cap`);
        }
        if (prunedContainers.length > 0) {
          errors.push(
            `${label}: contains ${prunedContainers.length} depth-pruned layout container(s) missing "children" (e.g. ${prunedContainers.slice(0, 3).join(', ')}) — re-export full screens.json without depth cap`,
          );
        }
        if (refCount === 0 && boundVarCount === 0) {
          errors.push(`${label}: children tree contains zero componentRef and zero boundVars nodes`);
        }
      }
    }
  }

  for (const [compName, count] of [...missingRefs.entries()].sort()) {
    errors.push(`screens.json: unresolved componentRef "${compName}" (used ${count}x, missing from components.json and icons.json)`);
  }

  // 6. optional/required parity-map.json
  const parityMapPath = resolve(dir, 'parity-map.json');
  if (existsSync(parityMapPath)) {
    const parityMap = readJson(parityMapPath, errors);
    if (parityMap !== null) {
      const pmStats = validateParityMap(parityMap, knownComponentNames, errors);
      stats.parityRoutes = pmStats.parityRoutes;
      stats.parityItems = pmStats.parityItems;
    }
  } else if (requireParityMap) {
    errors.push(`Missing required file: ${parityMapPath} (--require-parity-map)`);
  }

  return { ok: errors.length === 0, specDir: dir, stats, errors };
}

function parseArgs(argv) {
  let specDir = './figma-spec';
  let requireParityMap = false;
  let allowNoTemplates = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--spec-dir' && argv[i + 1]) {
      specDir = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--require-parity-map') {
      requireParityMap = true;
    } else if (argv[i] === '--legacy-no-templates') {
      allowNoTemplates = true;
    }
  }
  return { specDir, requireParityMap, allowNoTemplates };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { specDir, requireParityMap, allowNoTemplates } = parseArgs(process.argv.slice(2));
  const result = validateFigmaSpecDir(specDir, { requireParityMap, allowNoTemplates });
  if (result.ok) {
    console.log(`OK figma-spec valid (${result.specDir})`);
    console.log(JSON.stringify(result.stats, null, 2));
    process.exitCode = 0;
  } else {
    console.error(`FAIL figma-spec invalid (${result.errors.length} error(s)) in ${result.specDir}`);
    for (const err of result.errors.slice(0, 40)) {
      console.error(`  - ${err}`);
    }
    if (result.errors.length > 40) {
      console.error(`  ... and ${result.errors.length - 40} more error(s)`);
    }
    console.error(JSON.stringify(result.stats));
    process.exitCode = 1;
  }
}
