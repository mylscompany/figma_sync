#!/usr/bin/env node
/**
 * Strict 1-to-1 Figma <-> Code reconciliation gate (AMOT).
 * Does NOT duplicate code-side AMOT/CSS linting — that lives in `amo-architecture`.
 *
 * Checks (ALL must pass; exit 1 on ANY gap):
 *   1. Spec integrity (`validateFigmaSpecDir`) including `templates` bucket (unless `--legacy-no-templates`).
 *   2. Tokens 1-to-1 (`tokens.json` non-Primitives variables <-> declared `--*` in `01-figma-tokens.css`).
 *   3. Icons 1-to-1 (`icons.json` uniform `stroke-width` + presence of every icon slug in code icon file).
 *   4. Components 1-to-1 (100% coverage across `atoms`, `molecules`, `organisms`, `templates` <-> `ui/<layer>/` exports or `--atomic-registry`).
 *   5. Screens 1-to-1 (`screens.json` <-> `parity-map.json` routes).
 *
 * Usage:
 *   node reconcile_figma_code.mjs --spec-dir ./figma-spec --ui-dir ./ui --css-dir ./styles
 *     [--tokens-file 01-figma-tokens.css] [--icons-file ./ui/atoms/icon.js]
 *     [--atomic-registry ./ui/atomic.ts] [--no-require-parity-map] [--legacy-no-templates]
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateFigmaSpecDir } from './validate_figma_spec.mjs';

const EXPORT_RE = /export\s+(?:async\s+)?(?:function|const|class|let|var)\s+([A-Za-z0-9_]+)/g;
const NAMED_EXPORT_RE = /export\s*\{([^}]+)\}/g;
const VAR_DECL_RE = /(--[a-zA-Z0-9_-]+)\s*:/g;
const WEB_SYNTAX_RE = /var\(\s*(--[a-zA-Z0-9_-]+)\s*\)/;
const STROKE_WIDTH_RE = /stroke-width\s*=\s*["']([^"']+)["']/gi;
const OVERLAY_SCREEN_RE = /(?:Modal|Dialog|Drawer|Popover|Sheet|Overlay|Tooltip)/i;

function normalizeCompName(name) {
  return String(name || '')
    .replace(/^DS\s*\/\s*/i, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toLowerCase();
}

function toCssVarCandidates(v) {
  const candidates = new Set();
  if (v?.webSyntax) {
    const m = WEB_SYNTAX_RE.exec(String(v.webSyntax));
    if (m) candidates.add(m[1]);
  }
  const rawName = String(v?.name || '');
  const slug = rawName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (slug) candidates.add(`--${slug}`);
  const stripped = rawName
    .replace(/^(?:color|theme)\//i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (stripped) candidates.add(`--app-${stripped}`);
  return [...candidates];
}

function addExportedSymbol(set, rawName) {
  if (!rawName) return;
  set.add(normalizeCompName(rawName));
  if (/^(?:create|render)[A-Z]/.test(rawName)) {
    set.add(normalizeCompName(rawName.replace(/^(?:create|render)/, '')));
  }
}

function collectExportedNames(dir) {
  const exported = new Set();
  if (!existsSync(dir)) return exported;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      for (const n of collectExportedNames(abs)) exported.add(n);
    } else if (entry.isFile() && /\.(js|mjs|ts|tsx|jsx)$/.test(entry.name)) {
      const src = readFileSync(abs, 'utf8');
      let m;
      EXPORT_RE.lastIndex = 0;
      while ((m = EXPORT_RE.exec(src)) !== null) addExportedSymbol(exported, m[1]);
      NAMED_EXPORT_RE.lastIndex = 0;
      while ((m = NAMED_EXPORT_RE.exec(src)) !== null) {
        for (const part of m[1].split(',')) {
          const clean = part.trim().split(/\s+as\s+/i).pop()?.trim();
          if (clean) addExportedSymbol(exported, clean);
        }
      }
    }
  }
  return exported;
}

function parseAtomicRegistry(filePath) {
  const byBucket = { atoms: new Set(), molecules: new Set(), organisms: new Set(), templates: new Set() };
  if (!filePath || !existsSync(filePath)) return byBucket;
  const src = readFileSync(filePath, 'utf8');
  const map = { atom: 'atoms', molecule: 'molecules', organism: 'organisms', template: 'templates' };
  const entryRe = /^\s*(?:'([^']+)'|([A-Za-z0-9_-]+))\s*:\s*'(atom|molecule|organism|template)'\s*,?/gm;
  for (const m of src.matchAll(entryRe)) {
    const name = m[1] ?? m[2];
    byBucket[map[m[3]]].add(normalizeCompName(name));
  }
  return byBucket;
}

function findTokensCss(cssDir, tokensFile) {
  if (!existsSync(cssDir)) return null;
  const files = readdirSync(cssDir).filter((f) => f.endsWith('.css')).sort();
  if (tokensFile) {
    const hit = files.find((f) => f === tokensFile || basename(f) === tokensFile);
    return hit ? resolve(cssDir, hit) : resolve(tokensFile);
  }
  const hit = files.find((f) => /01-figma-tokens\.css$/i.test(f)) || files.find((f) => /tokens\.css$/i.test(f));
  return hit ? resolve(cssDir, hit) : null;
}

function findIconsCodeFile(uiDir, iconsFile) {
  if (iconsFile && existsSync(resolve(iconsFile))) return resolve(iconsFile);
  for (const rel of ['atoms/icon.js', 'atoms/icons.js', 'atoms/Icon.tsx', 'atoms/icons.ts']) {
    const cand = resolve(uiDir, rel);
    if (existsSync(cand)) return cand;
  }
  return null;
}

export function reconcileFigmaCode({
  specDir,
  uiDir,
  cssDir,
  tokensFile = null,
  iconsFile = null,
  atomicRegistry = null,
  requireParityMap = true,
  allowNoTemplates = false,
}) {
  const absSpecDir = resolve(specDir);
  const absUiDir = resolve(uiDir);
  const absCssDir = resolve(cssDir);

  // 1. Spec integrity
  const spec = validateFigmaSpecDir(absSpecDir, { requireParityMap, allowNoTemplates });

  // 2. Tokens 1-to-1
  const tokenParity = { ok: true, tokensCss: null, expected: 0, missingCssTokens: [] };
  const tokensJsonPath = resolve(absSpecDir, 'tokens.json');
  const tokensCssPath = findTokensCss(absCssDir, tokensFile);
  tokenParity.tokensCss = tokensCssPath;
  if (existsSync(tokensJsonPath)) {
    const declaredVars = new Set();
    if (tokensCssPath && existsSync(tokensCssPath)) {
      const css = readFileSync(tokensCssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of css.matchAll(VAR_DECL_RE)) declaredVars.add(m[1]);
    }
    const tokensJson = JSON.parse(readFileSync(tokensJsonPath, 'utf8'));
    for (const [colName, col] of Object.entries(tokensJson)) {
      if (/^primitives$/i.test(colName)) continue;
      const vars = Array.isArray(col?.variables) ? col.variables : [];
      for (const v of vars) {
        if (!v?.name) continue;
        tokenParity.expected += 1;
        const candidates = toCssVarCandidates(v);
        if (!candidates.some((name) => declaredVars.has(name))) {
          tokenParity.missingCssTokens.push(`${colName}/${v.name} -> ${candidates[0] || v.name}`);
        }
      }
    }
    tokenParity.ok = tokenParity.missingCssTokens.length === 0;
  }

  // 3. Icons 1-to-1
  const iconParity = { ok: true, iconsFile: null, expected: 0, strokeWidthMismatches: [], missingCodeIcons: [] };
  const iconsJsonPath = resolve(absSpecDir, 'icons.json');
  const resolvedIconsFile = findIconsCodeFile(absUiDir, iconsFile);
  iconParity.iconsFile = resolvedIconsFile;
  if (existsSync(iconsJsonPath)) {
    const iconsJson = JSON.parse(readFileSync(iconsJsonPath, 'utf8'));
    const icons = Array.isArray(iconsJson?.icons) ? iconsJson.icons : [];
    iconParity.expected = icons.length;
    const strokeSet = new Set();
    const iconsCode = resolvedIconsFile ? readFileSync(resolvedIconsFile, 'utf8') : null;
    for (const icon of icons) {
      const slug = String(icon?.name || '').replace(/^Icon\s*\/\s*/i, '').trim();
      const svg = String(icon?.svg || '');
      for (const m of svg.matchAll(STROKE_WIDTH_RE)) strokeSet.add(m[1]);
      if (iconsCode !== null && slug) {
        const safe = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (!new RegExp(`['"\`/]${safe}['"\`\\s:]|\\b${safe}\\b`, 'i').test(iconsCode)) {
          iconParity.missingCodeIcons.push(slug);
        }
      }
    }
    if (strokeSet.size > 1) {
      iconParity.strokeWidthMismatches = [...strokeSet].sort();
    }
    iconParity.ok = iconParity.strokeWidthMismatches.length === 0 && iconParity.missingCodeIcons.length === 0;
  }

  // 4. Components 1-to-1 (100% required!)
  const componentCoverage = { ok: true, total: 0, matched: 0, coveragePct: 100, missingComponents: [] };
  const componentsJsonPath = resolve(absSpecDir, 'components.json');
  if (existsSync(componentsJsonPath)) {
    const componentsJson = JSON.parse(readFileSync(componentsJsonPath, 'utf8'));
    const buckets =
      allowNoTemplates && !('templates' in componentsJson)
        ? ['atoms', 'molecules', 'organisms']
        : ['atoms', 'molecules', 'organisms', 'templates'];
    const reg = atomicRegistry ? parseAtomicRegistry(resolve(atomicRegistry)) : null;

    for (const bucket of buckets) {
      const exported = reg ? reg[bucket] : collectExportedNames(resolve(absUiDir, bucket));
      for (const comp of componentsJson[bucket] || []) {
        if (!comp?.name) continue;
        componentCoverage.total += 1;
        if (exported.has(normalizeCompName(comp.name))) {
          componentCoverage.matched += 1;
        } else {
          componentCoverage.missingComponents.push(`${bucket}: ${comp.name}`);
        }
      }
    }
    if (componentCoverage.total > 0) {
      componentCoverage.coveragePct = Math.round((componentCoverage.matched / componentCoverage.total) * 100);
    }
    componentCoverage.ok = componentCoverage.missingComponents.length === 0;
  }

  // 5. Screens 1-to-1
  const screenCoverage = { ok: true, screens: 0, routes: 0, unmappedScreens: [] };
  const screensJsonPath = resolve(absSpecDir, 'screens.json');
  const parityMapPath = resolve(absSpecDir, 'parity-map.json');
  if (existsSync(screensJsonPath) && existsSync(parityMapPath)) {
    const screensJson = JSON.parse(readFileSync(screensJsonPath, 'utf8'));
    const parityMap = JSON.parse(readFileSync(parityMapPath, 'utf8'));
    const screens = Array.isArray(screensJson?.screens) ? screensJson.screens : [];
    const routes = Array.isArray(parityMap?.routes) ? parityMap.routes : [];
    const nonOverlay = screens.filter((s) => !OVERLAY_SCREEN_RE.test(String(s?.name || '')));
    screenCoverage.screens = nonOverlay.length;
    screenCoverage.routes = routes.length;

    const declaredScreenRefs = routes.map((r) => r?.screen).filter(Boolean);
    if (declaredScreenRefs.length > 0) {
      const refSet = new Set(declaredScreenRefs.map(String));
      for (const s of nonOverlay) {
        if (!refSet.has(String(s.id)) && !refSet.has(String(s.name))) {
          screenCoverage.unmappedScreens.push(`${s.id} (${s.name})`);
        }
      }
    } else if (routes.length < nonOverlay.length) {
      screenCoverage.unmappedScreens.push(
        `parity-map.json defines ${routes.length} route(s) for ${nonOverlay.length} non-overlay screen(s)`,
      );
    }
    screenCoverage.ok = routes.length > 0 && screenCoverage.unmappedScreens.length === 0;
  }

  const ok = spec.ok && tokenParity.ok && iconParity.ok && componentCoverage.ok && screenCoverage.ok;
  return { ok, spec, tokenParity, iconParity, componentCoverage, screenCoverage };
}

function parseArgs(argv) {
  const args = {
    specDir: './figma-spec',
    uiDir: './ui',
    cssDir: './styles',
    tokensFile: null,
    iconsFile: null,
    atomicRegistry: null,
    requireParityMap: true,
    allowNoTemplates: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--spec-dir' && argv[i + 1]) args.specDir = argv[++i];
    else if (argv[i] === '--ui-dir' && argv[i + 1]) args.uiDir = argv[++i];
    else if (argv[i] === '--css-dir' && argv[i + 1]) args.cssDir = argv[++i];
    else if (argv[i] === '--tokens-file' && argv[i + 1]) args.tokensFile = argv[++i];
    else if (argv[i] === '--icons-file' && argv[i + 1]) args.iconsFile = argv[++i];
    else if (argv[i] === '--atomic-registry' && argv[i + 1]) args.atomicRegistry = argv[++i];
    else if (argv[i] === '--no-require-parity-map') args.requireParityMap = false;
    else if (argv[i] === '--legacy-no-templates') args.allowNoTemplates = true;
  }
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const result = reconcileFigmaCode(args);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
