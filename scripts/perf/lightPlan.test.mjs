import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TscnParser } from '../../packages/textscene-core/src/parser/TscnParser.ts';
import { withEditPlan } from './editPlan.mjs';
import { writeLightPlan } from './lightPlan.mjs';

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'light-plan-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

async function replay(name) {
  const input = join(root, 'input');
  const first = writeLightPlan(input);
  const manifest = name ? join(input, name) : first;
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
    return { receivers, lights, saves: changes.map((change) => change.contents) };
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

describe('lamp identity across saves', () => {
  it.each([
    ['second-sun', 'hide-sun', 'show-sun', 'DirectionalLight3D'],
    ['add-omni', 'hide-omni', 'show-omni', 'OmniLight3D'],
    ['omni-33', 'hide-last', 'show-last', 'OmniLight3D'],
  ])('changes only the last light visibility after %s and restores it', async (before, hide, show, type) => {
    const { lights } = await replay();
    const labels = [...lights.keys()];
    const first = labels.indexOf(before);
    expect(labels.slice(first, first + 3)).toEqual([before, hide, show]);
    const values = (label) =>
      lights.get(label).map(({ name, type, properties }) => ({ name, type, properties }));
    const original = values(before);
    expect(visibleCount(original)).toBe(original.length);
    expect(values(show)).toEqual(original);
    const last = original.at(-1);
    expect(last.type).toBe(type);
    expect(values(hide)).toEqual([
      ...original.slice(0, -1),
      { ...last, properties: { ...last.properties, visible: false } },
    ]);
  });

  it('moves and replaces the same lamp', async () => {
    const { lights } = await replay();
    const sequence = ['show-omni', 'move-omni', 'replace-with-spot', 'delete-spot'];
    const labels = [...lights.keys()];
    const first = labels.indexOf(sequence[0]);
    expect(labels.slice(first, first + sequence.length)).toEqual(sequence);
    const [start, moved, replacement] = sequence.slice(0, -1).map((label) => {
      const lamps = lights.get(label).filter((node) => node.type !== 'DirectionalLight3D');
      expect(lamps, label).toHaveLength(1);
      expect(visibleCount(lamps), label).toBe(1);
      return lamps[0];
    });
    expect(start.type).toBe('OmniLight3D');
    expect(moved).toMatchObject({ name: start.name, type: start.type });
    expect(moved.properties.transform.origin).not.toEqual(start.properties.transform.origin);
    expect(replacement).toMatchObject({ name: moved.name, type: 'SpotLight3D' });
    expect(replacement.properties.transform).toEqual(moved.properties.transform);
    expect(lights.get('delete-spot').map((node) => node.type)).toEqual(['DirectionalLight3D']);
  });
});

async function crossings() {
  const { lights } = await replay();
  return [...lights.values()]
    .map((nodes) => nodes.filter((node) => node.type === 'OmniLight3D'))
    .filter((lamps) => lamps.length > 1);
}

describe('omni lights at the cluster limit', () => {
  it('crosses the held row limit both ways', async () => {
    const rows = await crossings();
    expect(rows.map((lamps) => lamps.length)).toEqual([31, 32, 33, 33, 33, 32]);
  });

  it('crosses the visible light limit while all 33 lights remain held', async () => {
    const rows = await crossings();
    expect(rows.map(visibleCount)).toEqual([31, 32, 33, 32, 33, 32]);
    const hidden = rows.find((lamps) => visibleCount(lamps) !== lamps.length);
    expect(hidden).toHaveLength(33);
  });
});

it('crosses all three limits in the same order with the same files on each round', async () => {
  const { lights, saves } = await replay('rounds.json');
  const cycle = saves.slice(0, 7);
  expect(saves).toHaveLength(3 * cycle.length);
  for (const [index, contents] of saves.entries()) {
    expect(contents.equals(cycle[index % cycle.length])).toBe(true);
  }
  const counts = [...lights.values()].slice(0, 7).map((held) => {
    const count = (type) => held.filter((lamp) => lamp.type === type).length;
    const suns = count('DirectionalLight3D');
    const omnis = count('OmniLight3D');
    expect(visibleCount(held)).toBe(held.length);
    expect(held).toHaveLength(suns + omnis);
    return [suns, omnis];
  });
  expect(counts).toEqual([
    [2, 0],
    [1, 0],
    [1, 1],
    [1, 32],
    [1, 33],
    [1, 32],
    [1, 0],
  ]);
});

it('preserves a previous recording', () => {
  expect(() => writeLightPlan(root)).toThrow(/EEXIST/);
});
