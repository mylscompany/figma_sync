import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateFigmaSpecDir } from '../scripts/validate_figma_spec.mjs';

function makeValidFixture(dir, { withParityMap = false, parityMap = null } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'tokens.json'),
    JSON.stringify({
      Primitives: { variables: [{ name: 'gray/900', value: '#111111' }] },
      Color: { modes: ['Light', 'Dark'], variables: [{ name: 'color/bg', value: '#111111' }] },
      'Spacing & Radius': { variables: [{ name: 'space/8', value: 8 }] },
    }),
  );
  fs.writeFileSync(
    path.join(dir, 'icons.json'),
    JSON.stringify({
      count: 1,
      icons: [{ id: 'i1', name: 'Icon / board', w: 20, h: 20, svg: '<svg viewBox="0 0 20 20"><rect width="10" height="10"/></svg>' }],
    }),
  );
  fs.writeFileSync(
    path.join(dir, 'components.json'),
    JSON.stringify({
      atoms: [{ id: 'a1', name: 'DS / Badge', type: 'COMPONENT_SET', variants: [{ name: 'Tone=Neutral', spec: { w: 60, h: 20, fills: [], strokes: [], effects: [] } }] }],
      molecules: [{ id: 'm1', name: 'DS / StatCard', type: 'COMPONENT', spec: { w: 200, h: 90, fills: [], strokes: [], effects: [] } }],
      organisms: [{ id: 'o1', name: 'DS / Sidebar', type: 'COMPONENT', spec: { w: 220, h: 900, fills: [], strokes: [], effects: [] } }],
      templates: [{ id: 't1', name: 'DS / AppShell', type: 'COMPONENT', spec: { w: 1440, h: 900, fills: [], strokes: [], effects: [] } }],
    }),
  );
  fs.writeFileSync(
    path.join(dir, 'screens.json'),
    JSON.stringify({
      count: 1,
      screens: [{ id: 's1', name: '01 · Overview', w: 1440, h: 900, children: [{ id: 'n1', componentRef: { component: 'DS / Sidebar' }, boundVars: { fill: 'color/bg' } }] }],
    }),
  );
  if (withParityMap) {
    fs.writeFileSync(
      path.join(dir, 'parity-map.json'),
      JSON.stringify(
        parityMap || {
          routes: [{ id: 'overview', url: 'http://127.0.0.1:4173/#overview', items: [{ name: 'sidebar', component: 'DS / Sidebar', selector: '.app-sidebar' }] }],
        },
      ),
    );
  }
}

test('validateFigmaSpecDir rejects empty/stub directory', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-sync-stub-'));
  try {
    const res = validateFigmaSpecDir(tmp);
    assert.equal(res.ok, false);
    assert.ok(res.errors.length >= 4);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('validateFigmaSpecDir validates complete spec and optional/required parity-map.json', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-sync-ok-'));
  try {
    makeValidFixture(tmp, { withParityMap: false });
    assert.equal(validateFigmaSpecDir(tmp).ok, true);
    assert.equal(validateFigmaSpecDir(tmp, { requireParityMap: true }).ok, false);

    makeValidFixture(tmp, { withParityMap: true });
    const res = validateFigmaSpecDir(tmp, { requireParityMap: true });
    assert.equal(res.ok, true);
    assert.equal(res.stats.parityRoutes, 1);
    assert.equal(res.stats.parityItems, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('validateFigmaSpecDir rejects unknown components in parity-map.json', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-sync-badpm-'));
  try {
    makeValidFixture(tmp, {
      withParityMap: true,
      parityMap: {
        routes: [{ id: 'board', url: 'http://127.0.0.1:4173/#board', items: [{ name: 'ghost', component: 'DS / DoesNotExist', selector: '.ghost' }] }],
      },
    });
    const res = validateFigmaSpecDir(tmp, { requireParityMap: true });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('DS / DoesNotExist')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('validateFigmaSpecDir rejects truncated nodes and depth-pruned layout containers', () => {
  const tmpTrunc = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-sync-trunc-'));
  const tmpPruned = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-sync-pruned-'));
  try {
    makeValidFixture(tmpTrunc);
    fs.writeFileSync(
      path.join(tmpTrunc, 'screens.json'),
      JSON.stringify({
        count: 1,
        screens: [
          {
            id: 's1',
            name: '01 · Overview',
            w: 1440,
            h: 900,
            children: [
              { id: 'n1', componentRef: { component: 'DS / Sidebar' }, boundVars: { fill: 'color/bg' } },
              { id: 'n2', type: 'FRAME', name: 'Deep', truncated: true, childCount: 3 },
            ],
          },
        ],
      }),
    );
    const resTrunc = validateFigmaSpecDir(tmpTrunc);
    assert.equal(resTrunc.ok, false);
    assert.ok(resTrunc.errors.some((e) => e.includes('truncated node')));

    makeValidFixture(tmpPruned);
    fs.writeFileSync(
      path.join(tmpPruned, 'screens.json'),
      JSON.stringify({
        count: 1,
        screens: [
          {
            id: 's1',
            name: '01 · Overview',
            w: 1440,
            h: 900,
            children: [
              { id: 'n1', componentRef: { component: 'DS / Sidebar' }, boundVars: { fill: 'color/bg' } },
              { id: 'n2', type: 'FRAME', name: 'LimitsRow1', w: 400, h: 80, layout: { dir: 'HORIZONTAL' } },
            ],
          },
        ],
      }),
    );
    const resPruned = validateFigmaSpecDir(tmpPruned);
    assert.equal(resPruned.ok, false);
    assert.ok(resPruned.errors.some((e) => e.includes('depth-pruned layout container')));
  } finally {
    fs.rmSync(tmpTrunc, { recursive: true, force: true });
    fs.rmSync(tmpPruned, { recursive: true, force: true });
  }
});
