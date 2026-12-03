// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { occluderGeometry, occlusionDraw } from './canvasOcclusion.js';

describe('occlusionDraw', () => {
  it('builds the positional version with its push constants and the occluder transforms', () => {
    const draw = occlusionDraw('positional');
    const program = generatedMaterialProgram(draw.material);
    expect(program.fragment).toContain('discard');
    expect([...draw.uniforms.keys()]).toEqual(
      expect.arrayContaining([
        'constants.modelview',
        'constants.rotation',
        'constants.z_near',
        'constants.pad',
      ])
    );
    expect(draw.transforms).toBeDefined();
  });

  it('builds the directional version with its projection and no transforms', () => {
    const draw = occlusionDraw('directional');
    generatedMaterialProgram(draw.material);
    expect(draw.uniforms.has('constants.projection')).toBe(true);
    expect(draw.transforms).toBeUndefined();
  });
});

describe('occluderGeometry', () => {
  it('stands each edge as a quad from +16384 to -16384 in z, as two triangles', () => {
    const geometry = occluderGeometry([0, 0, 10, 0]);
    expect([...(geometry.getAttribute('vertex').array as Float32Array)]).toEqual([
      0, 0, 16384, 10, 0, 16384, 10, 0, -16384, 0, 0, -16384,
    ]);
    expect([...geometry.getIndex()!.array]).toEqual([0, 1, 2, 2, 3, 0]);
  });
});
