import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkTarget, readSkillName } from '../scripts/install-skill.mjs';

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('readSkillName takes the name from SKILL.md, not from the folder name', () => {
  assert.equal(readSkillName(skillRoot), 'figma-sync');
});

test('checkTarget refuses targets that would wipe the wrong folder', () => {
  const home = path.resolve('/home/user');
  const name = 'figma-sync';
  // Parent skills folder: deleting it would remove every installed skill.
  assert.match(checkTarget(path.join(home, '.claude', 'skills'), skillRoot, name), /last segment/);
  // The source folder itself and folders inside it.
  assert.match(checkTarget(path.join(skillRoot, name), skillRoot, name), /overlaps/);
  assert.match(checkTarget(path.join(path.dirname(skillRoot), name), path.join(path.dirname(skillRoot), name), name), /overlaps/);
  // A normal target is accepted.
  assert.equal(checkTarget(path.join(home, '.claude', 'skills', name), skillRoot, name), null);
});
