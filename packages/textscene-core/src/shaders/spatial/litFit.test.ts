import * as THREE from 'three';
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

const VOLUMETRIC_FOG = {
  volume: new THREE.Data3DTexture(),
  inverseLength: 1,
  inverseDetailSpread: 1,
  skyAffect: 1,
  isLegacyBlending: false,
};

const EVERY_SCREEN_SPACE_EFFECT = {
  showsOcclusion: true,
  occlusion: new THREE.Texture(),
  lightAffect: 0,
  aoChannelAffect: 0,
  indirectLight: new THREE.Texture(),
  reflection: new THREE.Texture(),
  reflectionMipLevel: new THREE.Texture(),
  resolvesReflection: true,
};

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

  it('leaves a material 10 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(10);
  });
});

describe('the lit colour pass of a render with every screen-space effect and volumetric fog', () => {
  const spatial = transpileSpatial('shader_type spatial;\nvoid fragment() { ALBEDO = vec3(1.0); }\n');
  specialiseSpatial(spatial, {
    drawsDirectionalSoftShadows: true,
    directionalLights: [],
    pairedLights: { hasSoftShadows: true, hasProjector: true },
    volumetricFog: VOLUMETRIC_FOG,
    screenSpaceEffects: EVERY_SCREEN_SPACE_EFFECT,
  });
  const program = generatedMaterialProgram(spatial.material);

  it('leaves a material 2 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(2);
  });
});

describe('the lit colour pass of a lightmapped draw', () => {
  const program = lightmappedProgram();

  it('reads the lightmap and the shadowmask through one unit each', () => {
    expect(program.fragment.match(/uniform sampler2DArray /g)).toHaveLength(4);
  });

  it('leaves a material 8 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(8);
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

  it('leaves a material 8 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(8);
  });
});

describe('the lit colour pass of a scene that holds no reflection probe', () => {
  const spatial = transpileSpatial('shader_type spatial;\nvoid fragment() { ALBEDO = vec3(1.0); }\n');
  specialiseSpatial(spatial, {
    drawsDirectionalSoftShadows: false,
    directionalLights: [],
    holdsReflectionProbes: false,
  });
  const program = generatedMaterialProgram(spatial.material);

  it('reads no reflection atlas, which a scene with a probe reads', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(11);
  });
});

describe('the lit colour pass of a scene that holds decals, in a render that shows none', () => {
  const spatial = transpileSpatial('shader_type spatial;\nvoid fragment() { ALBEDO = vec3(1.0); }\n');
  specialiseSpatial(spatial, {
    drawsDirectionalSoftShadows: false,
    directionalLights: [],
    holdsDecals: true,
  });
  const program = generatedMaterialProgram(spatial.material);

  it('reads both decal atlases, which a scene with none leaves out', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(8);
  });
});
