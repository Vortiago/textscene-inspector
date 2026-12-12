// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { occluderGeometry, occlusionDraw, sdfLinesDraw } from './canvasOcclusion.js';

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

  it('builds the SDF version, which writes 1 where an occluder covers and reads no depth', () => {
    const draw = occlusionDraw('sdf');
    generatedMaterialProgram(draw.material);
    expect(draw.uniforms.has('constants.modelview')).toBe(true);
    expect([draw.material.depthTest, draw.material.depthWrite]).toEqual([false, false]);
  });
});

describe('sdfLinesDraw', () => {
  it('moves the clip position of the SDF version, to widen each line rectangle across its line', () => {
    const { vertex: lines } = generatedMaterialProgram(sdfLinesDraw().material);
    const { vertex: triangles } = generatedMaterialProgram(occlusionDraw('sdf').material);
    expect(lines).toContain('length(');
    expect(triangles).not.toContain('length(');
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
