import { describe, expect, it } from 'vitest';
import { EMPTY_AABB } from '../../../godot/math/aabb';
import { arrayMeshAabb, storedSkinBounds, surfaceAabb } from './meshAabb';
import { readAabb } from './surfaceFields';

const surface = (aabb: string) => `{ "aabb": ${aabb}, "format": 34359742465, "primitive": 3 }`;

describe('surfaceAabb', () => {
  it('keeps the stored box of a flat rigid surface', () => {
    expect(surfaceAabb(readAabb(surface('AABB(-2, 1, 0, 7, 4, 1e-5)')))).toEqual({
      position: { x: -2, y: 1, z: 0 },
      size: { x: 7, y: 4, z: 1e-5 },
    });
  });

  it.each(['{}', surface('null')])('uses the empty box without a readable AABB in %s', (block) => {
    expect(surfaceAabb(readAabb(block))).toEqual(EMPTY_AABB);
  });
});

describe('storedSkinBounds', () => {
  const boxes = '[AABB(0, 0, 0, -1, -1, -1), AABB(1, 2, 3, 1e-5, 4, 5),]';
  it.each([
    ['bare', boxes],
    ['typed', `Array[AABB](${boxes})`],
  ])('reads an unused joint in a %s array with a trailing comma', (_, literal) => {
    const { bones } = storedSkinBounds(`{ "bone_aabbs": ${literal} }`);
    expect(bones).toEqual([
      { position: { x: 0, y: 0, z: 0 }, size: { x: -1, y: -1, z: -1 } },
      { position: { x: 1, y: 2, z: 3 }, size: { x: 1e-5, y: 4, z: 5 } },
    ]);
  });

  it('keeps the surface box when Godot stores no bone boxes', () => {
    const bounds = storedSkinBounds(surface('AABB(-1, 1, 0, 2, 3, 1)'));
    expect(bounds.surface).toEqual({ position: { x: -1, y: 1, z: 0 }, size: { x: 2, y: 3, z: 1 } });
    expect(bounds.bones).toEqual([]);
  });

  it('does not renumber later boxes after an invalid joint', () => {
    const { bones } = storedSkinBounds('{ "bone_aabbs": [null, AABB(4, 0, 0, 1, 1, 1)] }');
    expect(bones[0]).toEqual(EMPTY_AABB);
    expect(bones[1]?.position.x).toBe(4);
  });
});

describe('arrayMeshAabb', () => {
  it("merges the surfaces' stored boxes", () => {
    const box = arrayMeshAabb({
      _surfaces: `[${surface('AABB(-1, 0, 0, 1, 1, 1)')}, ${surface('AABB(0, 0, 0, 2, 3, 1)')}]`,
    });
    expect(box).toEqual({ position: { x: -1, y: 0, z: 0 }, size: { x: 3, y: 3, z: 1 } });
  });

  it('takes custom_aabb over the surfaces', () => {
    const box = arrayMeshAabb({
      custom_aabb: 'AABB(0, 0, 0, 5, 5, 5)',
      _surfaces: `[${surface('AABB(-1, 0, 0, 1, 1, 1)')}]`,
    });
    expect(box.size).toEqual({ x: 5, y: 5, z: 5 });
  });

  it('takes the surfaces for a custom_aabb of AABB(), which sets none (edge case)', () => {
    const box = arrayMeshAabb({
      custom_aabb: 'AABB(0, 0, 0, 0, 0, 0)',
      _surfaces: `[${surface('AABB(-1, 0, 0, 1, 1, 1)')}]`,
    });
    expect(box.size).toEqual({ x: 1, y: 1, z: 1 });
  });

  it('reads a surface with no stored box as AABB() (error case)', () => {
    expect(arrayMeshAabb({ _surfaces: '[{ "format": 1 }]' })).toEqual(EMPTY_AABB);
  });

  it('gives a mesh with no surfaces AABB() (edge case)', () => {
    expect(arrayMeshAabb({})).toBe(EMPTY_AABB);
  });
});
