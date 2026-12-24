import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { ANIM_MIN_LENGTH } from '../../../godot/scene/animation';
import { setClipLengths } from './clipLengths';

describe('setClipLengths', () => {
  /** The length of a clip with one channel for each list of `times`, the first for glTF node 0. */
  async function lengthOf(times: number[][], sceneNodes = times.map((_, node) => node)) {
    const channels = times.map((_, node) => ({ sampler: node, target: { node, path: 'translation' } }));
    const samplers = times.map((_, input) => ({ input }));
    const json = { nodes: times.map(() => ({})), animations: [{ channels, samplers }] };
    const getDependency = async (_type: string, index: number) =>
      new THREE.BufferAttribute(new Float32Array(times[index]!), 1);
    const clip = new THREE.AnimationClip('move', 9, []);
    await setClipLengths([clip], { json, getDependency } as unknown as GLTFParser, new Set(sceneNodes));
    return clip.duration;
  }

  it('ends a clip at the last key of its nodes', async () => {
    expect(await lengthOf([[0, 1], [0, 3, 2], [0]])).toBe(3);
  });

  it('leaves out the keys of a node that the import builds nothing for', async () => {
    expect(
      await lengthOf(
        [
          [0, 1],
          [0, 3],
        ],
        [0]
      )
    ).toBe(1);
  });

  // animation.cpp:3855-3861
  it.each([
    ['whose keys all stand at its start', [[0], [0]]],
    ['with no key', []],
  ])('gives a clip %s the shortest length that Godot stores', async (_, times) => {
    expect(await lengthOf(times)).toBe(ANIM_MIN_LENGTH);
  });
});
