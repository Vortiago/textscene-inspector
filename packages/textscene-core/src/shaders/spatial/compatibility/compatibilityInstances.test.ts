import { describe, expect, it } from 'vitest';
import { TRANSFORMS_ALONE } from '../../../godot/scene/multiMesh.js';
import { generatedMaterialProgram } from '../../generatedShader.testkit.js';
import { transpileSpatial } from '../transpileSpatial.js';
import { INSTANCE_ROWS } from './compatibilityInstances.js';

const LIT = 'shader_type spatial;\nvoid fragment() {\n\tALBEDO = vec3(0.5);\n}\n';

function builtCompatibility(options: Parameters<typeof transpileSpatial>[1] = {}) {
  const spatial = transpileSpatial(LIT, { renderingMethod: 'gl_compatibility', ...options });
  generatedMaterialProgram(spatial.material);
  return spatial;
}

describe('Compatibility MultiMesh instances', () => {
  it("reads each instance's transform from the MultiMesh rows the draw binds", () => {
    const spatial = builtCompatibility({ multiMesh: TRANSFORMS_ALONE, multiMeshRows: () => null });
    expect(spatial.buffers.has(INSTANCE_ROWS)).toBe(true);
  });

  it('reads no rows for a draw of one instance', () => {
    expect(builtCompatibility().buffers.has(INSTANCE_ROWS)).toBe(false);
  });
});
