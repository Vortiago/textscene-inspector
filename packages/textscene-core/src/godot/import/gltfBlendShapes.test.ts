import { describe, expect, it } from 'vitest';
import type { GltfJsonObject } from './gltf.js';
import { gltfBlendShapeTables } from './gltfBlendShapes.js';

function shapeIndices(mesh: GltfJsonObject) {
  const meshes = [mesh];
  const source = new TextEncoder().encode(JSON.stringify({ meshes })).buffer;
  return gltfBlendShapeTables(meshes, source).get(0);
}

describe('gltfBlendShapeTables', () => {
  it('uses the first primitive and fills a missing name', () => {
    expect(
      shapeIndices({
        primitives: [{ targets: [{}, {}] }, { targets: [{}] }],
        extras: { targetNames: ['lift'] },
      })
    ).toEqual({ lift: 0, morph_1: 1 });
  });

  it('has no shape table for a mesh without targets', () => {
    expect(shapeIndices({ primitives: [{}], extras: { targetNames: ['lift'] } })).toBeUndefined();
  });

  it('deduplicates sanitised names and formats JSON numbers as floats', () => {
    expect(
      shapeIndices({
        primitives: [{ targets: [{}, {}, {}] }],
        extras: { targetNames: ['eye:blink', 'eye_blink', 7] },
      })
    ).toEqual({ eye_blink: 0, 'eye_blink 2': 1, '7.0': 2 });
  });

  function indicesForNestedName(levels: number) {
    let name: unknown = 1;
    for (let level = 0; level < levels; level++) name = [name];
    return shapeIndices({ primitives: [{ targets: [{}] }], extras: { targetNames: [name] } });
  }

  it('abbreviates a nested name at the native Variant stringification limit', () => {
    const name = `${'['.repeat(101)}[...]${']'.repeat(101)}`;
    expect(indicesForNestedName(104)).toEqual({ [name]: 0 });
  });

  it('counts the surrounding glTF fields against the native JSON depth limit', () => {
    expect(indicesForNestedName(1019)).toBeDefined();
    expect(() => indicesForNestedName(1020)).toThrow('JSON structure is too deep');
  });
});
