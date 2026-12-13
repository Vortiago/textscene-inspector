import { join } from 'node:path';
import { expect, it } from 'vitest';
import { REPO_ROOT } from '../repoRoot.mjs';
import { findScene } from './findScene.mjs';

it.each([
  ['unit-box-mesh.tscn', 'fixtures/unit-box-mesh.tscn'],
  ['demos/3d/platformer/game.tscn', 'demos/3d/platformer/game.tscn'],
  ['dungeon.tscn', 'isometric/dungeon.tscn'],
  ['previews/candle_preview.tscn', 'isometric/previews/candle_preview.tscn'],
])('resolves %s to its catalog source', (id, path) => {
  expect(findScene(id)).toBe(join(REPO_ROOT, 'scenes', path));
});

it('never falls back to a matching basename in a different project', () => {
  expect(findScene('unknown/unit-box-mesh.tscn')).toBeNull();
});
