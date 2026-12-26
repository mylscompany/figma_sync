#!/usr/bin/env node
/**
 * Automated Playwright computed-style, geometry, content-slot, SVG-distortion,
 * and side-by-side compositor verifier for bidirectional Figma <-> Code sync.
 *
 * Usage:
 *   node compare_figma_css.mjs \
 *     --url "http://127.0.0.1:4173/#board" \
 *     --viewport "1680x960" \
 *     --wait-for ".org-card" \
 *     --checks "path/to/checks.json" \
 *     --screenshot "path/to/live.png" \
 *     --figma-ref "path/to/figma.png" \
 *     --side-by-side "path/to/side-by-side.png" \
 *     --project-root "/path/to/app"
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 1) {
    const k = argv[i];
    if (!k.startsWith('--')) continue;
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[k.slice(2)] = true;
    } else {
      args[k.slice(2)] = next;
      i += 1;
    }
  }
  return args;
}

function normalizeCss(val) {
  return String(val ?? '').trim().replace(/\s+/g, ' ');
}

function escapeHtmlText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function compareProp(actual, expected) {
  if (expected && typeof expected === 'object' && 'approx' in expected) {
    const num = parseFloat(String(actual));
    const tol = typeof expected.tol === 'number' ? expected.tol : 1;
    const ok = Number.isFinite(num) && Math.abs(num - expected.approx) <= tol;
    return { ok, expected: `${expected.approx}px (±${tol})`, actual };
  }
  if (expected && typeof expected === 'object' && 'not' in expected) {
    const ok = normalizeCss(actual) !== normalizeCss(expected.not);
    return { ok, expected: `!= ${expected.not}`, actual };
  }
  const normActual = normalizeCss(actual);
  const normExpected = normalizeCss(expected);
  const pxRe = /^-?\d+(?:\.\d+)?px$/;
  if (pxRe.test(normActual) && pxRe.test(normExpected)) {
    const ok = Math.abs(parseFloat(normActual) - parseFloat(normExpected)) <= 0.05;
    return { ok, expected: normExpected, actual: normActual };
  }
  const ok = normActual === normExpected;
  return { ok, expected: normExpected, actual: normActual };
}

export function validateCheckDefinition(check) {
  const expectedMap = check?.expect || check?.expected || {};
  const hasExpect = typeof expectedMap === 'object' && expectedMap !== null && Object.keys(expectedMap).length > 0;
  const hasSlots = Array.isArray(check?.contentSlots) && check.contentSlots.length > 0;
  const hasRow = Boolean(check?.rowSelector);
  if (!hasExpect && !hasSlots && !hasRow) {
    return {
      ok: false,
      error: 'EMPTY_CHECK',
      message: `Check "${check?.name || check?.selector || '?'}" defines no expect/expected CSS properties, contentSlots, or rowSelector`,
    };
  }
  return { ok: true, expectedMap };
}

export function evaluateContentSlots(slots, slotTexts) {
  const diffs = [];
  if (!Array.isArray(slots) || !slotTexts) return diffs;

  for (const slot of slots) {
    const text = slotTexts[slot.name];
    if (text === null || text === undefined) {
      diffs.push({
        prop: `contentSlot:${slot.name}`,
        expected: `present (${slot.selector})`,
        actual: 'SLOT_MISSING',
      });
      continue;
    }
    if (slot.nonEmpty !== false && text === '') {
      diffs.push({
        prop: `contentSlot:${slot.name}`,
        expected: 'non-empty text',
        actual: 'SLOT_EMPTY',
      });
      continue;
    }
    if (slot.exact != null && text !== slot.exact) {
      diffs.push({
        prop: `contentSlot:${slot.name}`,
        expected: slot.exact,
        actual: text,
        reason: 'SLOT_EXACT_MISMATCH',
      });
    }
    if (slot.pattern && !new RegExp(slot.pattern).test(text)) {
      diffs.push({
        prop: `contentSlot:${slot.name}`,
        expected: `/${slot.pattern}/`,
        actual: text,
        reason: 'SLOT_PATTERN_MISMATCH',
      });
    }
    if (slot.forbiddenPattern && new RegExp(slot.forbiddenPattern).test(text)) {
      diffs.push({
        prop: `contentSlot:${slot.name}`,
        expected: `not /${slot.forbiddenPattern}/`,
        actual: text,
        reason: 'SLOT_FORBIDDEN_TEXT',
      });
    }
  }
  return diffs;
}

export function detectDuplicateSlotTexts(slots, slotTexts) {
  if (!Array.isArray(slots) || slots.length < 2 || !slotTexts) return [];
  const seen = new Map();
  for (const slot of slots) {
    if (slot.allowDuplicate) continue;
    const text = slotTexts[slot.name];
    if (typeof text !== 'string' || text === '') continue;
    if (!seen.has(text)) seen.set(text, []);
    seen.get(text).push(slot.name);
  }
  const duplicates = [];
  for (const [text, names] of seen.entries()) {
    if (names.length >= 2) duplicates.push({ text, slots: names });
  }
  return duplicates;
}

export function buildAlienTokenCss(tokenNames, alienColor = 'rgb(127, 0, 254)') {
  if (!Array.isArray(tokenNames) || tokenNames.length === 0) return '';
  const decls = [...new Set(tokenNames)]
    .filter((name) => /^--[a-zA-Z0-9_-]+$/.test(String(name)))
    .map((name) => `  ${name}: ${alienColor} !important;`)
    .join('\n');
  if (!decls) return '';
  return `:root, [data-theme], [data-design-theme] {\n${decls}\n}`;
}

export function buildSideBySideHtml({
  figmaDataUrl,
  liveDataUrl,
  figmaLabel = 'Figma Reference',
  liveLabel = 'Live Implementation',
}) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      background: #111318;
      color: #e6e8ee;
      font-family: Inter, system-ui, -apple-system, sans-serif;
      display: inline-flex;
      gap: 20px;
      align-items: flex-start;
    }
    .panel {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
    }
    .label {
      font-size: 12px;
      font-weight: 500;
      color: #c8cdd8;
      letter-spacing: 0.01em;
    }
    .img-wrap {
      border: 1px solid #2b303c;
      border-radius: 8px;
      overflow: hidden;
      background: #181b22;
      display: flex;
    }
    img {
      display: block;
      max-width: none;
      height: auto;
    }
  </style>
</head>
<body>
  <div class="panel">
    <div class="label">${escapeHtmlText(figmaLabel)}</div>
    <div class="img-wrap"><img src="${figmaDataUrl}" alt="${escapeHtmlText(figmaLabel)}" /></div>
  </div>
  <div class="panel">
    <div class="label">${escapeHtmlText(liveLabel)}</div>
    <div class="img-wrap"><img src="${liveDataUrl}" alt="${escapeHtmlText(liveLabel)}" /></div>
  </div>
</body>
</html>`;
}

function pngToDataUrl(filePath) {
  const buf = fs.readFileSync(filePath);
  return `data:image/png;base64,${buf.toString('base64')}`;
}

async function renderSideBySide(browser, { figmaRefPath, livePath, outPath, figmaLabel, liveLabel }) {
  const html = buildSideBySideHtml({
    figmaDataUrl: pngToDataUrl(figmaRefPath),
    liveDataUrl: pngToDataUrl(livePath),
    figmaLabel,
    liveLabel,
  });
  const sbsPage = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    await sbsPage.setContent(html, { waitUntil: 'load' });
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await sbsPage.locator('body').screenshot({ path: outPath });
  } finally {
    await sbsPage.close();
  }
}

async function main() {
  const args = parseArgs(process.argv);
  const url = args.url;
  const checksPath = args.checks;
  const screenshotPath = args.screenshot;
  const figmaRefPath = args['figma-ref'];
  const sideBySidePath = args['side-by-side'];
  const checkSvgText = args['check-svg-text'] !== 'false';
  const checkTokenBinding = args['check-token-binding'] === true;
  const projectRoot = args['project-root'] || process.cwd();
  const [vw, vh] = String(args.viewport || '1440x900')
    .split('x')
    .map(Number);

  if (!url || !checksPath) {
    console.error('Missing --url or --checks');
    process.exit(1);
  }

  const checks = JSON.parse(fs.readFileSync(checksPath, 'utf8'));
  const require = createRequire(path.join(projectRoot, 'package.json'));
  let chromium;
  try {
    ({ chromium } = require('@playwright/test'));
  } catch {
    ({ chromium } = require('playwright'));
  }

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: vw || 1440, height: vh || 900 } });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (args['wait-for']) {
      await page.waitForSelector(args['wait-for'], { timeout: 15000 });
    }
    await page.waitForTimeout(500);

    const results = [];
    let failed = 0;
    let firstCropPath = null;

    for (const check of checks) {
      const def = validateCheckDefinition(check);
      if (!def.ok) {
        failed += 1;
        results.push({ name: check.name, selector: check.selector, ok: false, error: def.error, message: def.message });
        continue;
      }

      const el = await page.$(check.selector);
      if (!el) {
        failed += 1;
        results.push({ name: check.name, selector: check.selector, ok: false, error: 'ELEMENT_NOT_FOUND' });
        continue;
      }
      if (check.scrollIntoView) {
        await el.scrollIntoViewIfNeeded();
      }
      const expectedMap = def.expectedMap;
      const props = Object.keys(expectedMap);
      const computed = await page.evaluate(
        ({ selector, propList, scanSvg }) => {
          const node = document.querySelector(selector);
          if (!node) return null;
          const cs = getComputedStyle(node);
          const rect = node.getBoundingClientRect();
          const out = { _rectWidth: rect.width, _rectHeight: rect.height, _overflows: [], _distortedSvgs: [] };
          for (const p of propList) {
            if (p === 'height') out[p] = `${rect.height.toFixed(1)}px`;
            else if (p === 'width') out[p] = `${rect.width.toFixed(1)}px`;
            else out[p] = cs[p];
          }
          for (const child of Array.from(node.children)) {
            const ccs = getComputedStyle(child);
            if (ccs.display === 'none' || ccs.visibility === 'hidden') continue;
            const cr = child.getBoundingClientRect();
            if (cr.width === 0 || cr.height === 0) continue;
            const overRight = cr.right - rect.right;
            const overLeft = rect.left - cr.left;
            const overTop = rect.top - cr.top;
            const overBottom = cr.bottom - rect.bottom;
            if (overRight > 0.5 || overLeft > 0.5 || overTop > 0.5 || overBottom > 0.5) {
              out._overflows.push({
                child: child.className || child.tagName,
                overRight: Number(overRight.toFixed(1)),
                overLeft: Number(overLeft.toFixed(1)),
                overTop: Number(overTop.toFixed(1)),
                overBottom: Number(overBottom.toFixed(1)),
              });
            }
          }
          if (scanSvg) {
            const svgs = [];
            if (node.matches('svg')) svgs.push(node);
            svgs.push(...node.querySelectorAll('svg'));
            for (const svg of svgs) {
              const par = (svg.getAttribute('preserveAspectRatio') || '').trim().toLowerCase();
              if (par === 'none' && svg.querySelector('text')) {
                out._distortedSvgs.push({
                  className: svg.getAttribute('class') || '',
                  ariaLabel: svg.getAttribute('aria-label') || '',
                  preserveAspectRatio: svg.getAttribute('preserveAspectRatio'),
                  textCount: svg.querySelectorAll('text').length,
                });
              }
            }
          }
          return out;
        },
        { selector: check.selector, propList: props, scanSvg: checkSvgText },
      );

      const diffs = [];
      for (const p of props) {
        const cmp = compareProp(computed[p], expectedMap[p]);
        if (!cmp.ok) {
          diffs.push({ prop: p, expected: cmp.expected, actual: cmp.actual });
        }
      }
      if (check.noOverflow !== false && computed._overflows.length > 0) {
        diffs.push({ prop: 'childOverflow', expected: 'none (all children inside parent bounds)', actual: computed._overflows });
      }
      if (checkSvgText && computed._distortedSvgs.length > 0) {
        diffs.push({
          prop: 'svgTextDistortion',
          expected: 'preserveAspectRatio != none when SVG contains <text>',
          actual: computed._distortedSvgs,
          reason: 'SVG_DISTORTED_TEXT',
        });
      }

      let slotTexts;
      if (Array.isArray(check.contentSlots) && check.contentSlots.length > 0) {
        slotTexts = await page.evaluate(
          ({ parentSel, slots }) => {
            const node = document.querySelector(parentSel);
            if (!node) return null;
            const out = {};
            for (const slot of slots) {
              const slotEl = node.querySelector(slot.selector);
              out[slot.name] = slotEl
                ? (slotEl.textContent || '').trim().replace(/\s+/g, ' ')
                : null;
            }
            return out;
          },
          { parentSel: check.selector, slots: check.contentSlots },
        );
        diffs.push(...evaluateContentSlots(check.contentSlots, slotTexts));
        if (check.noDuplicateSlotText !== false && check.contentSlots.length >= 2) {
          const duplicates = detectDuplicateSlotTexts(check.contentSlots, slotTexts);
          if (duplicates.length > 0) {
            diffs.push({
              prop: 'noDuplicateSlotText',
              expected: 'distinct non-empty text across content slots',
              actual: duplicates,
            });
          }
        }
      }

      if (check.rowSelector) {
        const rowReport = await page.evaluate(
          ({ parentSel, itemSel }) => {
            const parent = document.querySelector(parentSel);
            if (!parent) return null;
            const items = Array.from(parent.querySelectorAll(itemSel)).filter((n) => {
              const r = n.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            });
            return items.map((n) => {
              const r = n.getBoundingClientRect();
              const cs = getComputedStyle(n);
              return {
                text: (n.textContent || '').trim().slice(0, 32),
                centerY: Number((r.top + r.height / 2).toFixed(1)),
                fontSize: cs.fontSize,
                fontWeight: cs.fontWeight,
                textDecorationLine: cs.textDecorationLine,
              };
            });
          },
          { parentSel: check.selector, itemSel: check.rowSelector },
        );
        if (rowReport && rowReport.length > 1) {
          const ys = rowReport.map((i) => i.centerY);
          const maxDeltaY = Number((Math.max(...ys) - Math.min(...ys)).toFixed(1));
          if (maxDeltaY > 1) {
            diffs.push({ prop: 'rowAlignment', expected: 'all items aligned within <=1px centerY', actual: { maxDeltaY, items: rowReport } });
          }
          const sizes = new Set(rowReport.map((i) => i.fontSize));
          const decos = new Set(rowReport.map((i) => i.textDecorationLine));
          if (sizes.size > 1 || decos.size > 1) {
            diffs.push({ prop: 'rowTypographyParity', expected: 'uniform fontSize & textDecoration across siblings', actual: rowReport });
          }
        }
      }

      if (check.crop) {
        fs.mkdirSync(path.dirname(check.crop), { recursive: true });
        await el.screenshot({ path: check.crop });
        if (!firstCropPath) firstCropPath = check.crop;
      }

      if (diffs.length > 0) failed += 1;
      const result = { name: check.name, selector: check.selector, ok: diffs.length === 0, diffs };
      if (slotTexts) result.slotTexts = slotTexts;
      results.push(result);
    }

    if (screenshotPath) {
      fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
      await page.screenshot({ path: screenshotPath, fullPage: false });
    }

    let untokenizedElements = [];
    if (checkTokenBinding) {
      const beforeColors = await page.evaluate((selectors) => {
        const out = {};
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (!el) continue;
          const cs = getComputedStyle(el);
          out[sel] = { backgroundColor: cs.backgroundColor, color: cs.color };
        }
        const tokenNames = new Set();
        const rootCs = getComputedStyle(document.documentElement);
        for (const sheet of Array.from(document.styleSheets)) {
          let rules;
          try { rules = sheet.cssRules; } catch { continue; }
          for (const rule of Array.from(rules || [])) {
            if (!rule.style) continue;
            for (let i = 0; i < rule.style.length; i += 1) {
              const prop = rule.style[i];
              if (!prop.startsWith('--')) continue;
              const val = rootCs.getPropertyValue(prop).trim();
              if (/^(?:#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(val)) tokenNames.add(prop);
            }
          }
        }
        return { out, tokenNames: [...tokenNames] };
      }, checks.filter((c) => !c.skipTokenBinding && c.selector).map((c) => c.selector));

      const alienCss = buildAlienTokenCss(beforeColors.tokenNames);
      if (alienCss) {
        await page.addStyleTag({ content: alienCss });
        const afterColors = await page.evaluate((selectors) => {
          const out = {};
          for (const sel of selectors) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const cs = getComputedStyle(el);
            out[sel] = { backgroundColor: cs.backgroundColor, color: cs.color };
          }
          return out;
        }, Object.keys(beforeColors.out));

        const isVisibleColor = (c) => c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)';
        for (const [sel, before] of Object.entries(beforeColors.out)) {
          const after = afterColors[sel];
          if (!after) continue;
          if (isVisibleColor(before.backgroundColor) && before.backgroundColor === after.backgroundColor) {
            untokenizedElements.push({ selector: sel, prop: 'backgroundColor', value: before.backgroundColor });
          }
          if (isVisibleColor(before.color) && before.color === after.color) {
            untokenizedElements.push({ selector: sel, prop: 'color', value: before.color });
          }
        }
        if (untokenizedElements.length > 0) {
          failed += untokenizedElements.length;
          results.push({
            name: 'tokenBinding',
            ok: false,
            error: 'UNTOKENIZED_COLOR',
            untokenizedElements,
          });
        }
      }
    }

    if (figmaRefPath && sideBySidePath) {
      const liveSource = screenshotPath || firstCropPath;
      if (!liveSource || !fs.existsSync(liveSource)) {
        failed += 1;
        results.push({ name: 'sideBySide', ok: false, error: 'MISSING_LIVE_IMAGE_FOR_SIDE_BY_SIDE' });
      } else if (!fs.existsSync(figmaRefPath)) {
        failed += 1;
        results.push({ name: 'sideBySide', ok: false, error: 'MISSING_FIGMA_REF_IMAGE' });
      } else {
        await renderSideBySide(browser, {
          figmaRefPath,
          livePath: liveSource,
          outPath: sideBySidePath,
          figmaLabel: `Figma (${path.basename(figmaRefPath)})`,
          liveLabel: `Live (${url})`,
        });
      }
    }

    console.log(JSON.stringify({ url, viewport: `${vw}x${vh}`, total: checks.length, failed, untokenizedElements, sideBySide: sideBySidePath || null, results }, null, 2));
    if (failed > 0) process.exitCode = 2;
  } finally {
    await browser.close();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
