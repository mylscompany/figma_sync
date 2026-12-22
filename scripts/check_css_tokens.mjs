#!/usr/bin/env node
/**
 * Portable CSS token hygiene & dead-class checker.
 * Verifies:
 *   1. Every var(--name) used in CSS is declared in the tokens CSS file.
 *   2. Zero raw hex color literals (#rgb/#rrggbb/#rrggbbaa) outside the tokens file.
 *   3. (Optional --check-dead-classes) CSS class selectors appear in markup/JS/TS files.
 *
 * Usage:
 *   node check_css_tokens.mjs --css-dir <path> [--tokens-file <name>] [--markup-dir <path>] [--check-dead-classes]
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DECLARED_VAR_RE = /(--[a-zA-Z0-9_-]+)\s*:/g;
const USED_VAR_RE = /var\(\s*(--[a-zA-Z0-9_-]+)/g;
const RAW_HEX_RE = /#[0-9a-fA-F]{3,8}\b/g;
const CLASS_DEF_RE = /\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g;
const MARKUP_EXTS = ['.js', '.mjs', '.ts', '.tsx', '.jsx', '.html', '.htm', '.svelte', '.vue'];

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function walkFiles(dir, extList, rootDir = dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'figma-spec') continue;
    const abs = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(abs, extList, rootDir));
    } else if (entry.isFile() && extList.some((e) => entry.name.endsWith(e))) {
      out.push(relative(rootDir, abs).replaceAll('\\', '/'));
    }
  }
  return out;
}

export function checkCssTokens({ cssDir, tokensFile = null, markupDir = null, checkDeadClasses = false }) {
  const absCssDir = resolve(cssDir);
  const cssFiles = walkFiles(absCssDir, ['.css']);
  const tokensRel =
    tokensFile
      ? cssFiles.find((f) => f === tokensFile || basename(f) === tokensFile)
      : cssFiles.find((f) => /tokens/i.test(basename(f)));

  const declared = new Set();
  if (tokensRel) {
    const raw = stripCssComments(readFileSync(resolve(absCssDir, tokensRel), 'utf8'));
    let m;
    while ((m = DECLARED_VAR_RE.exec(raw)) !== null) {
      declared.add(m[1]);
    }
  }

  // Also collect locally declared custom properties across all CSS files so valid scoped vars pass.
  const allDeclared = new Set(declared);
  for (const rel of cssFiles) {
    const raw = stripCssComments(readFileSync(resolve(absCssDir, rel), 'utf8'));
    let m;
    while ((m = DECLARED_VAR_RE.exec(raw)) !== null) {
      allDeclared.add(m[1]);
    }
  }

  const undeclaredVars = [];
  const rawHexHits = [];
  const definedClasses = new Map();

  for (const rel of cssFiles) {
    const raw = stripCssComments(readFileSync(resolve(absCssDir, rel), 'utf8'));
    const isTokensFile = rel === tokensRel;

    if (!isTokensFile) {
      let vm;
      while ((vm = USED_VAR_RE.exec(raw)) !== null) {
        if (!allDeclared.has(vm[1])) {
          undeclaredVars.push({ file: rel, varName: vm[1] });
        }
      }

      // Remove url(...) / attribute selectors containing # before checking hex colors.
      const sanitized = raw.replace(/url\([^)]*\)/gi, '').replace(/\[[^\]]*\]/g, '');
      let hm;
      while ((hm = RAW_HEX_RE.exec(sanitized)) !== null) {
        const hex = hm[0];
        if ([3, 4, 6, 8].includes(hex.length - 1)) {
          rawHexHits.push({ file: rel, hex });
        }
      }
    }

    if (checkDeadClasses) {
      const selectorText = raw.replace(/\{[^}]*\}/g, ' ');
      let cm;
      while ((cm = CLASS_DEF_RE.exec(selectorText)) !== null) {
        const cls = cm[1];
        if (!definedClasses.has(cls)) definedClasses.set(cls, rel);
      }
    }
  }

  const deadClasses = [];
  if (checkDeadClasses && markupDir) {
    const absMarkupDir = resolve(markupDir);
    const markupFiles = walkFiles(absMarkupDir, MARKUP_EXTS);
    const corpus = markupFiles.map((rel) => readFileSync(resolve(absMarkupDir, rel), 'utf8')).join('\n');
    for (const [cls, file] of definedClasses.entries()) {
      if (!corpus.includes(cls)) {
        deadClasses.push({ file, className: cls });
      }
    }
  }

  const ok = undeclaredVars.length === 0 && rawHexHits.length === 0 && deadClasses.length === 0;
  return {
    ok,
    cssDir: absCssDir,
    tokensFile: tokensRel || null,
    cssFilesChecked: cssFiles.length,
    declaredTokens: declared.size,
    undeclaredVars,
    rawHexHits,
    deadClasses,
  };
}

function parseArgs(argv) {
  const args = { cssDir: '.', tokensFile: null, markupDir: null, checkDeadClasses: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--css-dir' && argv[i + 1]) args.cssDir = argv[++i];
    else if (argv[i] === '--tokens-file' && argv[i + 1]) args.tokensFile = argv[++i];
    else if (argv[i] === '--markup-dir' && argv[i + 1]) args.markupDir = argv[++i];
    else if (argv[i] === '--check-dead-classes') args.checkDeadClasses = true;
  }
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const result = checkCssTokens(args);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
