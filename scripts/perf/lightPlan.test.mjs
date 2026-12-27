import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { TscnParser } from '../../packages/textscene-core/src/parser/TscnParser.ts';
import { withEditPlan } from './editPlan.mjs';
import { writeLightPlan } from './lightPlan.mjs';

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'light-plan-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

async function replay() {
  const manifest = writeLightPlan(join(root, 'input'));
  return withEditPlan(manifest, join(root, 'output'), ({ scene, changes }) => {
    const parser = new TscnParser();
    const opening = readFileSync(scene);
    const receivers = parser.parse(opening.toString()).nodes[0].children;
    const lights = new Map();
    let previous = opening;
    for (const { label, file, contents } of changes) {
      expect(file).toBe(scene);
      expect(contents.equals(previous), label).toBe(false);
      const { children } = parser.parse(contents.toString()).nodes[0];
      lights.set(label, children.find((node) => node.name === 'Rig').children);
      previous = contents;
    }
    expect(previous).toEqual(opening);
    return { receivers, lights };
  });
}

it('changes the sun count and switches the fill from the MultiMesh to the other layer', async () => {
  const { receivers, lights } = await replay();
  const layers = new Map(receivers.map((node) => [node.type, node.properties.layers]));
  const suns = (label) => lights.get(label).filter((node) => node.type === 'DirectionalLight3D');
  const counts = [...lights.keys()].map((label) => visibleCount(suns(label)));
  expect(new Set(counts)).toEqual(new Set([0, 1, 2, 4, 5, 8]));
  expect(suns('hide-sun')[1].properties.visible).toBe(false);
  const pair = layers.get('MultiMeshInstance3D');
  const single = layers.get('MeshInstance3D');
  expect(pair & single).toBe(0);
  expect(suns('show-sun')[1].properties.light_cull_mask).toBe(pair);
  expect(suns('mask-sun')[1].properties.light_cull_mask).toBe(single);
});

function visibleCount(nodes) {
  return nodes.filter((node) => node.properties.visible !== false).length;
}

it('moves and replaces a single lamp', async () => {
  const { lights } = await replay();
  const omnis = (label) => lights.get(label).filter((node) => node.type === 'OmniLight3D');
  expect(omnis('hide-omni')[0].properties.visible).toBe(false);
  const start = omnis('show-omni')[0];
  const moved = omnis('move-omni')[0];
  expect(moved.properties.transform.origin).not.toEqual(start.properties.transform.origin);
  expect(lights.get('replace-with-spot')).toContainEqual(
    expect.objectContaining({ name: moved.name, type: 'SpotLight3D' })
  );
  expect(lights.get('delete-spot').map((node) => node.type)).toEqual(['DirectionalLight3D']);
  expect(visibleCount(omnis('show-omni'))).toBe(1);
});

it('crosses the held row limit both ways and hides only the last light between crossings', async () => {
  const { lights } = await replay();
  const crossings = [...lights.values()]
    .map((nodes) => nodes.filter((node) => node.type === 'OmniLight3D'))
    .filter((lamps) => lamps.length > 1);
  expect(crossings.map((lamps) => lamps.length)).toEqual([31, 32, 33, 33, 33, 32]);
  expect(crossings.map(visibleCount)).toEqual([31, 32, 33, 32, 33, 32]);
  const hidden = crossings.find((lamps) => visibleCount(lamps) !== lamps.length);
  expect(hidden.at(-1).properties.visible).toBe(false);
});

it('preserves a previous recording', () => {
  expect(() => writeLightPlan(root)).toThrow(/EEXIST/);
});
