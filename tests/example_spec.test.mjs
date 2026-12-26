import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateFigmaSpecDir } from '../scripts/validate_figma_spec.mjs';
import { generateParityChecks } from '../scripts/generate_parity_checks.mjs';
import { validateCheckDefinition } from '../scripts/compare_figma_css.mjs';

const specDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples', 'figma-spec');

test('examples/figma-spec passes the validator with a required parity map', () => {
  const res = validateFigmaSpecDir(specDir, { requireParityMap: true });
  assert.deepEqual(res.errors, []);
  assert.equal(res.ok, true);
});

test('examples/figma-spec generates non-empty checks for every route and item', () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-sync-example-'));
  try {
    const res = generateParityChecks({ specDir, outDir });
    assert.deepEqual(res.missingComponents, []);
    assert.deepEqual(res.emptyRoutes, []);
    const checks = JSON.parse(fs.readFileSync(res.routes[0].file, 'utf8'));
    assert.equal(checks.length, 3);
    for (const check of checks) assert.equal(validateCheckDefinition(check).ok, true, check.name);
    const button = checks.find((c) => c.name === 'primaryButton');
    assert.deepEqual(button.expect, {
      backgroundColor: 'rgb(37, 99, 235)',
      boxShadow: 'none',
      borderRadius: '8px',
      height: '32.0px',
      fontSize: '14px',
      fontWeight: '500',
      color: 'rgb(255, 255, 255)',
    });
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
