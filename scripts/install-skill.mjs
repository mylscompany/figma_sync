#!/usr/bin/env node
/**
 * Portable installer for the `figma-sync` skill.
 * Copies the skill folder (excluding node_modules, tmp, .git, *.log) into
 * `~/.agents/skills/<name>` and `~/.claude/skills/<name>`, or into custom
 * `--target <dir>` paths.
 *
 * <name> is read from the `name:` field of SKILL.md, not from the folder name,
 * so a clone into `figma_sync/` still installs as `figma-sync`.
 *
 * Safety: the target directory is deleted before copying, so every target must
 * end with the skill name and must not overlap the source folder.
 *
 * Usage:
 *   node scripts/install-skill.mjs [--dry-run] [--target <dir>]...
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXCLUDED = new Set(['node_modules', 'tmp', '.git']);

function parseArgs(argv) {
  const args = { dryRun: false, targets: [] };
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === '--dry-run') args.dryRun = true;
    else if (argv[i] === '--target' && argv[i + 1]) args.targets.push(argv[++i]);
  }
  return args;
}

export function readSkillName(skillRoot) {
  const skillMd = path.join(skillRoot, 'SKILL.md');
  const text = fs.readFileSync(skillMd, 'utf8');
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const nameLine = frontmatter && /^name:\s*(.+?)\s*$/m.exec(frontmatter[1]);
  if (!nameLine) throw new Error(`No "name:" in SKILL.md frontmatter: ${skillMd}`);
  return nameLine[1].replace(/^['"]|['"]$/g, '');
}

function isSameOrInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Returns an error message, or null when `target` is safe to wipe and fill. */
export function checkTarget(target, skillRoot, skillName) {
  if (path.basename(target) !== skillName) {
    return `Refusing target "${target}": its last segment must be "${skillName}" (the folder is deleted before copying).`;
  }
  if (isSameOrInside(target, skillRoot) || isSameOrInside(skillRoot, target)) {
    return `Refusing target "${target}": it overlaps the source folder "${skillRoot}".`;
  }
  return null;
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (EXCLUDED.has(entry.name) || entry.name.endsWith('.log')) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function main() {
  const args = parseArgs(process.argv);
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const skillRoot = path.resolve(scriptDir, '..');
  const skillName = readSkillName(skillRoot);

  const targets =
    args.targets.length > 0
      ? args.targets.map((t) => path.resolve(t))
      : [
          path.join(os.homedir(), '.agents', 'skills', skillName),
          path.join(os.homedir(), '.claude', 'skills', skillName),
        ];

  const errors = targets.map((t) => checkTarget(t, skillRoot, skillName)).filter(Boolean);
  if (errors.length > 0) {
    for (const e of errors) console.error(e);
    process.exitCode = 1;
    return;
  }

  for (const target of targets) {
    if (args.dryRun) {
      console.log(`[dry-run] Would install ${skillRoot} -> ${target}`);
      continue;
    }
    fs.rmSync(target, { recursive: true, force: true });
    copyDirRecursive(skillRoot, target);
    console.log(`Installed ${skillName}: ${skillRoot} -> ${target}`);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
