import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import {
  MIN_SAMPLERS,
  MIN_UNIFORM_BLOCKS,
  samplersOf,
  uniformBlocksOf,
} from '../template/programLimits.testkit.js';
import { specialiseSpatial } from './spatialBindings.js';
import { transpileSpatial } from './transpileSpatial.js';

describe('the lit colour pass of a spatial shader', () => {
  const program = generatedMaterialProgram(
    transpileSpatial('shader_type spatial;\nvoid fragment() { ALBEDO = vec3(1.0); }\n').material
  );

  it('reads at most the 16 samplers WebGL 2 promises in the fragment stage', () => {
    expect(samplersOf(program.fragment)).toBeLessThanOrEqual(MIN_SAMPLERS);
  });

  it('reads at most the 12 uniform blocks WebGL 2 promises in the fragment stage', () => {
    expect(uniformBlocksOf(program.fragment)).toBeLessThanOrEqual(MIN_UNIFORM_BLOCKS);
  });

  it('reads at most the 16 samplers WebGL 2 promises in the vertex stage', () => {
    expect(samplersOf(program.vertex)).toBeLessThanOrEqual(MIN_SAMPLERS);
  });

  it('reads at most the 12 uniform blocks WebGL 2 promises in the vertex stage', () => {
    expect(uniformBlocksOf(program.vertex)).toBeLessThanOrEqual(MIN_UNIFORM_BLOCKS);
  });

  it('leaves a material 5 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(5);
  });
});

describe('the lit colour pass of a lightmapped draw', () => {
  const program = lightmappedProgram();

  it('reads the lightmap and the shadowmask through one unit each', () => {
    expect(program.fragment.match(/uniform sampler2DArray /g)).toHaveLength(4);
  });

  it('leaves a material 6 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(6);
  });
});

function lightmappedProgram() {
  const spatial = transpileSpatial('shader_type spatial;\nvoid fragment() { ALBEDO = vec3(1.0); }\n');
  specialiseSpatial(spatial, {
    drawsDirectionalSoftShadows: false,
    directionalLights: [],
    usesLightmap: true,
  });
  return generatedMaterialProgram(spatial.material);
}

describe('the lit colour pass of a draw paired with a projector and a soft shadow', () => {
  const spatial = transpileSpatial('shader_type spatial;\nvoid fragment() { ALBEDO = vec3(1.0); }\n');
  specialiseSpatial(spatial, {
    drawsDirectionalSoftShadows: false,
    directionalLights: [],
    pairedLights: { hasSoftShadows: true, hasProjector: true },
  });
  const program = generatedMaterialProgram(spatial.material);

  it('leaves a material 3 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(3);
  });
});
