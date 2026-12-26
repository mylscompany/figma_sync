import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { reconcileFigmaCode } from '../scripts/reconcile_figma_code.mjs';

function makeProjectFixture(dir) {
  const specDir = path.join(dir, 'figma-spec');
  const uiDir = path.join(dir, 'ui');
  const cssDir = path.join(dir, 'styles');
  for (const d of [
    specDir,
    cssDir,
    path.join(uiDir, 'atoms'),
    path.join(uiDir, 'molecules'),
    path.join(uiDir, 'organisms'),
    path.join(uiDir, 'templates'),
  ]) {
    fs.mkdirSync(d, { recursive: true });
  }

  fs.writeFileSync(
    path.join(specDir, 'tokens.json'),
    JSON.stringify({
      Primitives: { modes: ['Value'], variables: [{ name: 'gray/900', values: { Value: '#111111' } }] },
      Color: {
        modes: ['Light', 'Dark'],
        variables: [{ name: 'color/bg', webSyntax: 'var(--color-bg)', values: { Light: '#FFFFFF', Dark: '#111111' } }],
      },
      'Spacing & Radius': {
        modes: ['Value'],
        variables: [{ name: 'space/8', webSyntax: 'var(--space-8)', values: { Value: 8 } }],
      },
    }),
  );
  fs.writeFileSync(
    path.join(specDir, 'icons.json'),
    JSON.stringify({
      count: 1,
      icons: [{ id: 'i1', name: 'Icon / plus', w: 20, h: 20, svg: '<svg viewBox="0 0 20 20"><path d="M10 4v12" stroke-width="1"/></svg>' }],
    }),
  );
  fs.writeFileSync(
    path.join(specDir, 'components.json'),
    JSON.stringify({
      atoms: [{ id: 'a1', name: 'DS / Badge', type: 'COMPONENT', spec: { w: 40, h: 20, fills: [], strokes: [], effects: [] } }],
      molecules: [{ id: 'm1', name: 'DS / StatCard', type: 'COMPONENT', spec: { w: 180, h: 80, fills: [], strokes: [], effects: [] } }],
      organisms: [{ id: 'o1', name: 'DS / Sidebar', type: 'COMPONENT', spec: { w: 220, h: 900, fills: [], strokes: [], effects: [] } }],
      templates: [{ id: 't1', name: 'DS / AppShell', type: 'COMPONENT', spec: { w: 1440, h: 900, fills: [], strokes: [], effects: [] } }],
    }),
  );
  fs.writeFileSync(
    path.join(specDir, 'screens.json'),
    JSON.stringify({
      count: 1,
      screens: [
        {
          id: 's1',
          name: '01 · Board',
          w: 1440,
          h: 900,
          children: [{ id: 'n1', componentRef: { component: 'DS / AppShell' }, boundVars: {} }],
        },
      ],
    }),
  );
  fs.writeFileSync(
    path.join(specDir, 'parity-map.json'),
    JSON.stringify({
      routes: [
        {
          id: 'board',
          screen: 's1',
          url: 'http://127.0.0.1:4173/#board',
          items: [{ name: 'shell', component: 'DS / AppShell', selector: '.tpl-shell', extraExpected: { width: '1440px' } }],
        },
      ],
    }),
  );

  fs.writeFileSync(path.join(cssDir, '01-figma-tokens.css'), ':root { --color-bg: #fff; --space-8: 8px; }\n');
  fs.writeFileSync(path.join(uiDir, 'atoms/icon.js'), "export const ICONS = { plus: '<svg></svg>' };\n");
  fs.writeFileSync(path.join(uiDir, 'atoms/badge.js'), 'export function Badge() {}\n');
  fs.writeFileSync(path.join(uiDir, 'molecules/stat-card.js'), 'export function StatCard() {}\n');
  fs.writeFileSync(path.join(uiDir, 'organisms/sidebar.js'), 'export function Sidebar() {}\n');
  fs.writeFileSync(path.join(uiDir, 'templates/app-shell.js'), 'export function AppShell() {}\n');

  return { specDir, uiDir, cssDir };
}

test('reconcileFigmaCode passes at 100% AMOT parity', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reconcile-ok-'));
  try {
    const dirs = makeProjectFixture(tmp);
    const res = reconcileFigmaCode(dirs);
    assert.equal(res.ok, true);
    assert.equal(res.componentCoverage.coveragePct, 100);
    assert.equal(res.tokenParity.ok, true);
    assert.equal(res.iconParity.ok, true);
    assert.equal(res.screenCoverage.ok, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('reconcileFigmaCode matches create*/render* factories and --app-* token aliases', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reconcile-alias-'));
  try {
    const dirs = makeProjectFixture(tmp);
    fs.writeFileSync(path.join(dirs.cssDir, '01-figma-tokens.css'), ':root { --app-bg: #fff; --space-8: 8px; }\n');
    fs.writeFileSync(path.join(dirs.uiDir, 'atoms/badge.js'), 'export function createBadge() {}\n');
    fs.writeFileSync(path.join(dirs.uiDir, 'organisms/sidebar.js'), 'export function renderSidebar() {}\n');
    const res = reconcileFigmaCode(dirs);
    assert.equal(res.ok, true);
    assert.equal(res.componentCoverage.coveragePct, 100);
    assert.equal(res.tokenParity.ok, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('reconcileFigmaCode fails STRICTLY when component, token, or icon is missing', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reconcile-fail-'));
  try {
    const dirs = makeProjectFixture(tmp);
    fs.unlinkSync(path.join(dirs.uiDir, 'templates/app-shell.js'));
    fs.writeFileSync(path.join(dirs.cssDir, '01-figma-tokens.css'), ':root { --color-bg: #fff; }\n');
    fs.writeFileSync(path.join(dirs.uiDir, 'atoms/icon.js'), 'export const ICONS = {};\n');

    const res = reconcileFigmaCode(dirs);
    assert.equal(res.ok, false);
    assert.equal(res.componentCoverage.ok, false);
    assert.equal(res.componentCoverage.coveragePct, 75);
    assert.ok(res.componentCoverage.missingComponents.some((m) => m.includes('DS / AppShell')));
    assert.equal(res.tokenParity.ok, false);
    assert.ok(res.tokenParity.missingCssTokens.some((m) => m.includes('--space-8')));
    assert.equal(res.iconParity.ok, false);
    assert.deepEqual(res.iconParity.missingCodeIcons, ['plus']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
