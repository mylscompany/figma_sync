import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateParityChecks } from '../scripts/generate_parity_checks.mjs';

test('generateParityChecks forwards contentSlots, noDuplicateSlotText, scrollIntoView, and reports missing components', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-sync-gen-'));
  const outDir = path.join(tmp, 'out');
  try {
    fs.writeFileSync(
      path.join(tmp, 'components.json'),
      JSON.stringify({
        atoms: [],
        molecules: [],
        organisms: [
          {
            id: 'o1',
            name: 'DS / KanbanCard',
            type: 'COMPONENT',
            spec: { w: 286, h: 171, fills: [], strokes: [], effects: [], radius: 8 },
          },
        ],
      }),
    );
    fs.writeFileSync(
      path.join(tmp, 'parity-map.json'),
      JSON.stringify({
        routes: [
          {
            id: 'board',
            url: 'http://127.0.0.1:4173/#board',
            items: [
              {
                name: 'card',
                component: 'DS / KanbanCard',
                selector: '.org-kanban-card',
                skipBg: true,
                scrollIntoView: true,
                noDuplicateSlotText: true,
                contentSlots: [{ name: 'id', selector: '.org-kanban-card__id', nonEmpty: true }],
              },
              {
                name: 'missing',
                component: 'DS / MissingWidget',
                selector: '.missing',
              },
            ],
          },
        ],
      }),
    );

    const res = generateParityChecks({ specDir: tmp, outDir });
    assert.equal(res.routes.length, 1);
    assert.equal(res.routes[0].checksCount, 1);
    assert.deepEqual(res.missingComponents, ['board: "DS / MissingWidget"']);

    const checks = JSON.parse(fs.readFileSync(res.routes[0].file, 'utf8'));
    assert.equal(checks[0].scrollIntoView, true);
    assert.equal(checks[0].noDuplicateSlotText, true);
    assert.deepEqual(checks[0].contentSlots, [{ name: 'id', selector: '.org-kanban-card__id', nonEmpty: true }]);
    assert.equal(checks[0].expect.boxShadow, 'none');
    assert.equal(checks[0].expect.borderRadius, '8px');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
