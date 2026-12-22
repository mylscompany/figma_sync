import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkUiAmoLayers, checkUiImport } from '../scripts/check_ui_amo_layers.mjs';
import { checkCssTokens } from '../scripts/check_css_tokens.mjs';
import { auditFigmaAmoSync } from '../scripts/audit_figma_amo_sync.mjs';

test('checkUiImport enforces strict bottom-up layer rules', () => {
  assert.equal(checkUiImport('atoms/button.js', '../molecules/card.js').ok, false);
  assert.equal(checkUiImport('molecules/card.js', '../organisms/list.js').ok, false);
  assert.equal(checkUiImport('organisms/list.js', '../screens/home.js').ok, false);
  assert.equal(checkUiImport('screens/a/view.js', '../b/view.js').ok, false);
  assert.equal(checkUiImport('molecules/card.js', '../atoms/button.js').ok, true);
  assert.equal(checkUiImport('screens/a/view.js', '../../organisms/list.js').ok, true);
});

test('checkUiAmoLayers detects upward imports and raw HTML controls in screens/', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-sync-amo-'));
  try {
    fs.mkdirSync(path.join(tmp, 'atoms'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'molecules'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'organisms'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'screens'), { recursive: true });

    fs.writeFileSync(path.join(tmp, 'atoms/btn.js'), "export const Btn = () => '<button></button>';\n");
    fs.writeFileSync(path.join(tmp, 'molecules/card.js'), "import { Btn } from '../atoms/btn.js';\nexport const Card = () => Btn();\n");
    fs.writeFileSync(path.join(tmp, 'screens/home.js'), "import { Card } from '../molecules/card.js';\nexport const Home = () => Card();\n");

    const okRes = checkUiAmoLayers({ uiDir: tmp });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.filesChecked, 3);

    fs.writeFileSync(path.join(tmp, 'atoms/bad.js'), "import { Card } from '../molecules/card.js';\nexport const Bad = Card;\n");
    fs.writeFileSync(path.join(tmp, 'screens/bad.js'), 'export const BadScreen = () => `<button>Raw</button>`;\n');
    const badRes = checkUiAmoLayers({ uiDir: tmp });
    assert.equal(badRes.ok, false);
    assert.equal(badRes.importViolations.length, 1);
    assert.equal(badRes.rawControlViolations.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('checkCssTokens detects undeclared vars, raw hex outside tokens, and dead classes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-sync-css-'));
  try {
    const cssDir = path.join(tmp, 'css');
    const markupDir = path.join(tmp, 'ui');
    fs.mkdirSync(cssDir, { recursive: true });
    fs.mkdirSync(markupDir, { recursive: true });

    fs.writeFileSync(path.join(cssDir, '01-tokens.css'), ':root { --color-bg: #111111; --color-fg: #eeeeee; }\n');
    fs.writeFileSync(path.join(cssDir, '02-atoms.css'), '.btn { background: var(--color-bg); color: var(--color-fg); }\n');
    fs.writeFileSync(path.join(markupDir, 'btn.js'), 'export const Btn = () => `<div class="btn"></div>`;\n');

    const clean = checkCssTokens({ cssDir, markupDir, checkDeadClasses: true });
    assert.equal(clean.ok, true);
    assert.equal(clean.declaredTokens, 2);

    fs.writeFileSync(
      path.join(cssDir, '02-atoms.css'),
      '.btn { background: var(--missing-var); color: #ff0000; }\n.dead-class { display: block; }\n',
    );
    const dirty = checkCssTokens({ cssDir, markupDir, checkDeadClasses: true });
    assert.equal(dirty.ok, false);
    assert.equal(dirty.undeclaredVars.length, 1);
    assert.equal(dirty.rawHexHits.length, 1);
    assert.equal(dirty.deadClasses.length, 1);
    assert.equal(dirty.deadClasses[0].className, 'dead-class');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('auditFigmaAmoSync aggregates spec, AMO layers, CSS tokens, and component coverage', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-sync-audit-'));
  try {
    const specDir = path.join(tmp, 'figma-spec');
    const uiDir = path.join(tmp, 'ui');
    const cssDir = path.join(tmp, 'css');
    fs.mkdirSync(specDir, { recursive: true });
    fs.mkdirSync(path.join(uiDir, 'atoms'), { recursive: true });
    fs.mkdirSync(path.join(uiDir, 'molecules'), { recursive: true });
    fs.mkdirSync(path.join(uiDir, 'organisms'), { recursive: true });
    fs.mkdirSync(cssDir, { recursive: true });

    fs.writeFileSync(
      path.join(specDir, 'tokens.json'),
      JSON.stringify({
        Primitives: { variables: [{ name: 'gray/900', value: '#111111' }] },
        Color: { modes: ['Light', 'Dark'], variables: [{ name: 'color/bg', value: '#111111' }] },
        'Spacing & Radius': { variables: [{ name: 'space/8', value: 8 }] },
      }),
    );
    fs.writeFileSync(
      path.join(specDir, 'icons.json'),
      JSON.stringify({ count: 1, icons: [{ id: 'i1', name: 'Icon / dot', w: 20, h: 20, svg: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="4"/></svg>' }] }),
    );
    fs.writeFileSync(
      path.join(specDir, 'components.json'),
      JSON.stringify({
        atoms: [{ id: 'a1', name: 'DS / Badge', type: 'COMPONENT', spec: { w: 40, h: 20, fills: [], strokes: [], effects: [] } }],
        molecules: [{ id: 'm1', name: 'DS / StatCard', type: 'COMPONENT', spec: { w: 180, h: 80, fills: [], strokes: [], effects: [] } }],
        organisms: [{ id: 'o1', name: 'DS / Sidebar', type: 'COMPONENT', spec: { w: 220, h: 900, fills: [], strokes: [], effects: [] } }],
      }),
    );
    fs.writeFileSync(
      path.join(specDir, 'screens.json'),
      JSON.stringify({ count: 1, screens: [{ id: 's1', name: 'Overview', w: 1440, h: 900, children: [{ id: 'n1', componentRef: { component: 'DS / Sidebar' }, boundVars: {} }] }] }),
    );
    fs.writeFileSync(path.join(uiDir, 'atoms/index.js'), 'export function Badge() {}\n');
    fs.writeFileSync(path.join(uiDir, 'molecules/index.js'), 'export function StatCard() {}\n');
    fs.writeFileSync(path.join(uiDir, 'organisms/index.js'), 'export function Sidebar() {}\n');
    fs.writeFileSync(path.join(cssDir, '01-figma-tokens.css'), ':root { --color-bg: #111111; }\n');

    const res = auditFigmaAmoSync({ specDir, uiDir, cssDir });
    assert.equal(res.ok, true);
    assert.equal(res.componentCoverage.coveragePct, 100);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
