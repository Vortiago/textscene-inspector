import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { BLEND_SHAPES, BLEND_SHAPE_WEIGHTS } from './blendShapeVertex.js';
import { SKELETON_DATA } from './skinnedVertex.js';
import { transpileSpatial } from './transpileSpatial.js';

const LIT = 'shader_type spatial;\nvoid fragment() {\n\tALBEDO = vec3(0.5);\n}\n';

function built(options: Parameters<typeof transpileSpatial>[1]) {
  const spatial = transpileSpatial(LIT, options);
  generatedMaterialProgram(spatial.material);
  return spatial;
}

describe('the deformed vertex stage', () => {
  it("reads a blended draw's weights and its surface's shapes", () => {
    const { buffers } = built({ blendShapes: true });
    expect([buffers.has(BLEND_SHAPE_WEIGHTS), buffers.has(BLEND_SHAPES)]).toEqual([true, true]);
  });

  it('reads no shapes for a draw of none', () => {
    expect(built({}).buffers.has(BLEND_SHAPES)).toBe(false);
  });

  it('blends, then skins, a draw that does both', () => {
    const { buffers } = built({ blendShapes: true, skinned: true });
    expect([buffers.has(BLEND_SHAPES), buffers.has(SKELETON_DATA)]).toEqual([true, true]);
  });

  it('blends a Compatibility draw too', () => {
    const { buffers } = built({ blendShapes: true, renderingMethod: 'gl_compatibility' });
    expect(buffers.has(BLEND_SHAPES)).toBe(true);
  });
});
