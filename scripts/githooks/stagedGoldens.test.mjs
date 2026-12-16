import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import staged from '../../lint-staged.config.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { goldenInputs } from './stagedGoldens.mjs';

const notNegative = () => false;

it('leaves the golden headers out of lint-staged, whose keys run beside the writers', () => {
  const commands = Object.values(staged).flat();
  expect(commands.filter((command) => command.includes('goldenHeaders'))).toEqual([]);
});

it('checks the golden headers in the commit hook after lint-staged has written', () => {
  const lines = readFileSync(join(REPO_ROOT, 'githooks/pre-commit'), 'utf8').split('\n');
  const writers = lines.findIndex((line) => line.includes('lint-staged'));
  const goldens = lines.findIndex((line) => line.includes('stagedGoldens.mjs'));
  expect(writers).toBeGreaterThan(-1);
  expect(goldens).toBeGreaterThan(writers);
});

it.each(['scripts/visual/scenes/lights.mjs', 'scenes/fixtures/unit-box.tscn'])(
  'checks a staged %s',
  (path) => {
    expect(goldenInputs([path], notNegative)).toEqual([path]);
  }
);

it.each(['scripts/visual/scenes.mjs', 'scenes/demo/main.tscn', 'src/a.ts'])('skips a staged %s', (path) => {
  expect(goldenInputs([path], notNegative)).toEqual([]);
});

it('skips a staged negative fixture', () => {
  expect(goldenInputs(['scenes/fixtures/broken.tscn'], () => true)).toEqual([]);
});

it('keeps only the golden inputs of a mixed list', () => {
  const paths = ['scripts/visual/scenes/lights.mjs', 'src/a.ts', 'scenes/fixtures/broken.tscn'];
  expect(goldenInputs(paths, (path) => path.includes('broken'))).toEqual([
    'scripts/visual/scenes/lights.mjs',
  ]);
});
