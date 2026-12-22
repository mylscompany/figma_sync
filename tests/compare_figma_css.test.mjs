import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareProp,
  validateCheckDefinition,
  evaluateContentSlots,
  detectDuplicateSlotTexts,
  buildSideBySideHtml,
} from '../scripts/compare_figma_css.mjs';

test('compareProp handles exact, numeric px tolerance, approx, and not', () => {
  assert.equal(compareProp('1px', '1px').ok, true);
  assert.equal(compareProp('220.0px', '220px').ok, true);
  assert.equal(compareProp('220.04px', '220px').ok, true);
  assert.equal(compareProp('220.5px', '220px').ok, false);
  assert.equal(compareProp('45.5px', { approx: 45, tol: 1 }).ok, true);
  assert.equal(compareProp('48px', { approx: 45, tol: 1 }).ok, false);
  assert.equal(compareProp('xMidYMid meet', { not: 'none' }).ok, true);
  assert.equal(compareProp('none', { not: 'none' }).ok, false);
});

test('validateCheckDefinition rejects EMPTY_CHECK and accepts expect/expected/contentSlots', () => {
  const empty = validateCheckDefinition({ name: 'empty', selector: '.box' });
  assert.equal(empty.ok, false);
  assert.equal(empty.error, 'EMPTY_CHECK');

  assert.equal(validateCheckDefinition({ name: 'css', selector: '.box', expect: { width: '10px' } }).ok, true);
  assert.equal(validateCheckDefinition({ name: 'css2', selector: '.box', expected: { height: '20px' } }).ok, true);
  assert.equal(
    validateCheckDefinition({ name: 'slots', selector: '.box', contentSlots: [{ name: 'id', selector: '.id' }] }).ok,
    true,
  );
  assert.equal(validateCheckDefinition({ name: 'row', selector: '.box', rowSelector: 'a' }).ok, true);
});

test('evaluateContentSlots reports missing, empty, exact, pattern, and forbidden mismatches', () => {
  const slots = [
    { name: 'id', selector: '.id', nonEmpty: true },
    { name: 'empty', selector: '.empty', nonEmpty: true },
    { name: 'exact', selector: '.exact', exact: 'OK' },
    { name: 'metric', selector: '.metric', pattern: '^Σ ' },
    { name: 'model', selector: '.model', forbiddenPattern: '^без запусков$' },
    { name: 'good', selector: '.good', nonEmpty: true, pattern: '^score [\\d.]+$' },
  ];
  const slotTexts = {
    id: null,
    empty: '',
    exact: 'NOPE',
    metric: '5 зап. · 25м',
    model: 'без запусков',
    good: 'score 12.6',
  };
  const diffs = evaluateContentSlots(slots, slotTexts);
  assert.equal(diffs.length, 5);
  assert.equal(diffs[0].actual, 'SLOT_MISSING');
  assert.equal(diffs[1].actual, 'SLOT_EMPTY');
  assert.equal(diffs[2].reason, 'SLOT_EXACT_MISMATCH');
  assert.equal(diffs[3].reason, 'SLOT_PATTERN_MISMATCH');
  assert.equal(diffs[4].reason, 'SLOT_FORBIDDEN_TEXT');
});

test('detectDuplicateSlotTexts flags duplicate fallback text and respects allowDuplicate', () => {
  const slots = [
    { name: 'left', selector: '.l' },
    { name: 'right', selector: '.r' },
    { name: 'okDup', selector: '.d', allowDuplicate: true },
  ];
  const dups = detectDuplicateSlotTexts(slots, { left: 'P100', right: 'P100', okDup: 'P100' });
  assert.deepEqual(dups, [{ text: 'P100', slots: ['left', 'right'] }]);

  const clean = detectDuplicateSlotTexts(slots, { left: 'Σ 3.8M', right: 'score 12.6', okDup: 'Σ 3.8M' });
  assert.deepEqual(clean, []);
});

test('buildSideBySideHtml embeds both labels and data URLs safely', () => {
  const html = buildSideBySideHtml({
    figmaDataUrl: 'data:image/png;base64,AAA',
    liveDataUrl: 'data:image/png;base64,BBB',
    figmaLabel: 'Figma <Ref>',
    liveLabel: 'Live #board',
  });
  assert.ok(html.includes('Figma &lt;Ref&gt;'));
  assert.ok(html.includes('Live #board'));
  assert.ok(html.includes('data:image/png;base64,AAA'));
  assert.ok(html.includes('data:image/png;base64,BBB'));
});
