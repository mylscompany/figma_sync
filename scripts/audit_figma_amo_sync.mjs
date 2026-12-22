#!/usr/bin/env node
/**
 * Unified Figma <-> Frontend AMO reconciliation audit.
 * Combines:
 *   1. validateFigmaSpecDir(specDir, { requireParityMap })
 *   2. checkUiAmoLayers({ uiDir })
 *   3. checkCssTokens({ cssDir, tokensFile })
 *   4. Component export coverage (components.json <-> ui/{atoms,molecules,organisms}/ exports)
 *
 * Usage:
 *   node audit_figma_amo_sync.mjs --spec-dir <path> --ui-dir <path> --css-dir <path> [--tokens-file <name>] [--require-parity-map]
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateFigmaSpecDir } from './validate_figma_spec.mjs';
import { checkUiAmoLayers } from './check_ui_amo_layers.mjs';
import { checkCssTokens } from './check_css_tokens.mjs';

const EXPORT_RE = /export\s+(?:async\s+)?(?:function|const|class|let|var)\s+([A-Za-z0-9_]+)/g;
const NAMED_EXPORT_RE = /export\s*\{([^}]+)\}/g;

function normalizeCompName(name) {
  return String(name || '')
    .replace(/^DS\s*\/\s*/i, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toLowerCase();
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
      while ((m = EXPORT_RE.exec(src)) !== null) exported.add(normalizeCompName(m[1]));
      NAMED_EXPORT_RE.lastIndex = 0;
      while ((m = NAMED_EXPORT_RE.exec(src)) !== null) {
        for (const part of m[1].split(',')) {
          const clean = part.trim().split(/\s+as\s+/i).pop()?.trim();
          if (clean) exported.add(normalizeCompName(clean));
        }
      }
    }
  }
  return exported;
}

export function auditFigmaAmoSync({
  specDir,
  uiDir,
  cssDir,
  tokensFile = null,
  requireParityMap = false,
}) {
  const absSpecDir = resolve(specDir);
  const absUiDir = resolve(uiDir);
  const absCssDir = resolve(cssDir);

  const spec = validateFigmaSpecDir(absSpecDir, { requireParityMap });
  const uiAmo = checkUiAmoLayers({ uiDir: absUiDir });
  const cssTokens = checkCssTokens({ cssDir: absCssDir, tokensFile });

  const componentCoverage = { total: 0, matched: 0, missing: [], coveragePct: 100 };
  const componentsPath = resolve(absSpecDir, 'components.json');
  if (existsSync(componentsPath)) {
    const componentsJson = JSON.parse(readFileSync(componentsPath, 'utf8'));
    const exported = new Set();
    for (const bucket of ['atoms', 'molecules', 'organisms']) {
      for (const n of collectExportedNames(resolve(absUiDir, bucket))) exported.add(n);
    }
    for (const bucket of ['atoms', 'molecules', 'organisms']) {
      for (const comp of componentsJson[bucket] || []) {
        if (!comp?.name) continue;
        componentCoverage.total += 1;
        const norm = normalizeCompName(comp.name);
        if (exported.has(norm)) {
          componentCoverage.matched += 1;
        } else {
          componentCoverage.missing.push(`${bucket}: ${comp.name}`);
        }
      }
    }
    if (componentCoverage.total > 0) {
      componentCoverage.coveragePct = Math.round(
        (componentCoverage.matched / componentCoverage.total) * 100,
      );
    }
  }

  const ok = spec.ok && uiAmo.ok && cssTokens.ok;
  return { ok, spec, uiAmo, cssTokens, componentCoverage };
}

function parseArgs(argv) {
  const args = {
    specDir: './figma-spec',
    uiDir: './ui',
    cssDir: '.',
    tokensFile: null,
    requireParityMap: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--spec-dir' && argv[i + 1]) args.specDir = argv[++i];
    else if (argv[i] === '--ui-dir' && argv[i + 1]) args.uiDir = argv[++i];
    else if (argv[i] === '--css-dir' && argv[i + 1]) args.cssDir = argv[++i];
    else if (argv[i] === '--tokens-file' && argv[i + 1]) args.tokensFile = argv[++i];
    else if (argv[i] === '--require-parity-map') args.requireParityMap = true;
  }
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const result = auditFigmaAmoSync(args);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
