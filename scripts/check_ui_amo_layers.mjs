#!/usr/bin/env node
/**
 * Portable frontend AMO layer-boundary & raw-control guard.
 * Enforces strict bottom-up imports: atoms -> molecules -> organisms -> screens
 * and forbids raw <button>, <input>, <select>, <textarea>, <table> in screens/.
 *
 * Usage:
 *   node check_ui_amo_layers.mjs --ui-dir <path>
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LAYERS = new Set(['atoms', 'molecules', 'organisms', 'screens']);
const DEFAULT_EXTS = ['.js', '.mjs', '.ts', '.tsx', '.jsx'];
const RAW_CONTROL_RE = /<(button|input|select|textarea|table)\b/gi;
const IMPORT_RE = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

function walkFiles(dir, extensions, rootDir = dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const abs = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(abs, extensions, rootDir));
    } else if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext))) {
      out.push(relative(rootDir, abs).replaceAll('\\', '/'));
    }
  }
  return out;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

export function checkUiImport(fromRel, spec) {
  if (!spec || !spec.startsWith('.')) return { ok: true };
  const fromLayer = fromRel.split('/')[0];
  if (!LAYERS.has(fromLayer)) return { ok: true };

  const targetRel = posix.normalize(posix.join(posix.dirname(fromRel), spec));
  const targetLayer = targetRel.split('/')[0];
  if (!LAYERS.has(targetLayer)) return { ok: true };

  if (fromLayer === 'atoms' && targetLayer !== 'atoms') {
    return { ok: false, reason: `${fromRel} -> ${targetRel}: atoms/** may only import atoms/**` };
  }
  if (fromLayer === 'molecules' && !['atoms', 'molecules'].includes(targetLayer)) {
    return { ok: false, reason: `${fromRel} -> ${targetRel}: molecules/** may only import atoms/** or molecules/**` };
  }
  if (fromLayer === 'organisms' && !['atoms', 'molecules', 'organisms'].includes(targetLayer)) {
    return { ok: false, reason: `${fromRel} -> ${targetRel}: organisms/** may only import atoms/molecules/organisms` };
  }
  if (fromLayer === 'screens' && targetLayer === 'screens' && posix.dirname(fromRel) !== posix.dirname(targetRel)) {
    return { ok: false, reason: `${fromRel} -> ${targetRel}: cross-screen imports are forbidden` };
  }
  return { ok: true };
}

export function checkUiAmoLayers({ uiDir, extensions = DEFAULT_EXTS }) {
  const absUiDir = resolve(uiDir);
  const files = walkFiles(absUiDir, extensions);
  const importViolations = [];
  const rawControlViolations = [];

  for (const rel of files) {
    const src = stripComments(readFileSync(resolve(absUiDir, rel), 'utf8'));
    IMPORT_RE.lastIndex = 0;
    let m;
    while ((m = IMPORT_RE.exec(src)) !== null) {
      const res = checkUiImport(rel, m[1]);
      if (!res.ok) importViolations.push(res.reason);
    }
    if (rel.startsWith('screens/')) {
      const hits = [...src.matchAll(RAW_CONTROL_RE)].map((h) => h[0].toLowerCase());
      if (hits.length > 0) {
        rawControlViolations.push(
          `${rel}: raw HTML controls forbidden (${[...new Set(hits)].join(', ')})`,
        );
      }
    }
  }

  const ok = importViolations.length === 0 && rawControlViolations.length === 0;
  return {
    ok,
    uiDir: absUiDir,
    filesChecked: files.length,
    importViolations,
    rawControlViolations,
  };
}

function parseArgs(argv) {
  let uiDir = './ui';
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--ui-dir' && argv[i + 1]) {
      uiDir = argv[++i];
    }
  }
  return { uiDir };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { uiDir } = parseArgs(process.argv.slice(2));
  const result = checkUiAmoLayers({ uiDir });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
