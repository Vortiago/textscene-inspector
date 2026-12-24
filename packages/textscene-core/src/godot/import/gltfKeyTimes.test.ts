import { expect, it } from 'vitest';
import { keyTimeAccessors } from './gltfKeyTimes';

const NODES = [{ mesh: 0 }, { mesh: 1 }];
const MESHES = [{ primitives: [{ targets: [{}] }] }, { primitives: [{}] }];
const SAMPLERS = [{ input: 4 }, { input: 7 }];

function accessorsOf(channels: unknown[], sceneNodes = [0, 1]) {
  const json = { nodes: NODES, meshes: MESHES };
  return keyTimeAccessors(json, { channels, samplers: SAMPLERS }, new Set(sceneNodes));
}

it('names the key times of each channel', () => {
  const channels = [
    { sampler: 0, target: { node: 0, path: 'translation' } },
    { sampler: 1, target: { node: 1, path: 'scale' } },
  ];
  expect(accessorsOf(channels)).toEqual([4, 7]);
});

// gltf_document.cpp:5463-5464
it('leaves out a channel of a node that the import builds nothing for', () => {
  const channels = [
    { sampler: 0, target: { node: 0, path: 'rotation' } },
    { sampler: 1, target: { node: 1, path: 'rotation' } },
  ];
  expect(accessorsOf(channels, [0])).toEqual([4]);
});

// gltf_document.cpp:3845-3848
it('leaves out the weights of a mesh with no blend shapes', () => {
  const channels = [
    { sampler: 0, target: { node: 0, path: 'weights' } },
    { sampler: 1, target: { node: 1, path: 'weights' } },
  ];
  expect(accessorsOf(channels)).toEqual([4]);
});

it('leaves out a channel with no node, no such path or no such sampler (edge case)', () => {
  const channels = [
    { sampler: 0, target: { path: 'translation' } },
    { sampler: 0, target: { node: 0, path: 'colour' } },
    { sampler: 2, target: { node: 0, path: 'translation' } },
    {},
  ];
  expect(accessorsOf(channels)).toEqual([]);
});
