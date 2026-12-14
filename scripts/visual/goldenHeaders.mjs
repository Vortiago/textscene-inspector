import { existsSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { git, mergeBaseWithMain } from '../githooks/changes.mjs';
import { isNegativeFixture } from '../githooks/negativeFixtures.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { BASELINE_DIR, goldenNameOf } from './baselinePath.mjs';
import { findScene } from './findScene.mjs';
import { GOLDEN_SCENES } from './scenes.mjs';

const TEST = /[\w@./-]+\.(?:test|spec)\.[cm]?[jt]sx?\b/g;

function headerTests(text) {
  const tests = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || /^\[gd_scene\b/.test(trimmed)) continue;
    if (!trimmed.startsWith(';')) break;
    tests.push(...(trimmed.match(TEST) ?? []));
  }
  return tests;
}

export function goldenHeaderErrors(scenes, existing, tracked, root = REPO_ROOT) {
  const errors = [];
  for (const { name, file } of scenes) {
    if (existing.has(name) || isNegativeFixture(file)) continue;
    const path = findScene(file, root);
    if (!path) {
      errors.push(`${name}: missing fixture ${file}`);
      continue;
    }
    if (!path.startsWith(join(root, 'scenes', 'fixtures') + sep)) continue;
    const tests = headerTests(readFileSync(path, 'utf8'));
    if (!tests.length) errors.push(`${name}: ${file} header must cite a tracked test file`);
    for (const test of tests) {
      const ref = test.replace(/^\.\//, '');
      if (!tracked.some((entry) => entry === ref || entry.endsWith('/' + ref))) {
        errors.push(`${name}: ${file} header cites unknown test ${test}`);
      }
    }
  }
  return errors;
}

// CI checks all registrations in the static job. Capture artifacts can lack Git history entirely.
export function checkLocalGoldenHeaders(scenes, root = REPO_ROOT, ci = process.env.CI) {
  if (ci === 'true' || !existsSync(join(root, '.git'))) return;
  checkGoldenHeaders(scenes);
}

export function checkGoldenHeaders(scenes, base = mergeBaseWithMain('HEAD') ?? 'HEAD') {
  if (base.startsWith('-')) throw new Error('Expected a base revision, got ' + base);
  // scenes.test.mjs enforces one baseline per registration, even when several share one fixture.
  const previous = git('ls-tree', '-r', '--name-only', base, '--', BASELINE_DIR);
  const existing = new Set(previous.split('\n').map(goldenNameOf));
  if (scenes.every(({ name }) => existing.has(name))) return;
  const tracked = git('ls-files', '-z', '--', '*.test.*', '*.spec.*')
    .split('\0')
    .filter((path) => path && existsSync(join(REPO_ROOT, path)));
  const errors = goldenHeaderErrors(scenes, existing, tracked);
  if (errors.length) throw new Error(`[visual] Invalid golden headers\n${errors.join('\n')}`);
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { base: { type: 'string' } } });
  checkGoldenHeaders(GOLDEN_SCENES, values.base);
}
