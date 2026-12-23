import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import {
  MIN_SAMPLERS,
  MIN_UNIFORM_BLOCKS,
  samplersOf,
  uniformBlocksOf,
} from '../template/programLimits.testkit.js';
import { EVERY_SCREEN_SPACE_EFFECT, VOLUMETRIC_FOG } from './sceneFeatures.testkit.js';
import { specialiseSpatial } from './spatialBindings.js';
import type { SpecialisedRender } from './packedSpecialisation.js';
import { BARE } from './textureUnitFit.testkit.js';
import { transpileSpatial } from './transpileSpatial.js';

const WHITE_SURFACE = 'shader_type spatial;\nvoid fragment() { ALBEDO = vec3(1.0); }\n';

describe('the lit colour pass of a spatial shader', () => {
  const program = generatedMaterialProgram(transpileSpatial(WHITE_SURFACE).material);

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

  it('leaves a material 11 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(11);
  });
});

describe('the lit colour pass of a render with every screen-space effect and volumetric fog', () => {
  const spatial = transpileSpatial(WHITE_SURFACE);
  specialiseSpatial(spatial, {
    drawsDirectionalSoftShadows: true,
    holdsReflectionProbes: false,
    directionalLights: [],
    pairedLights: { hasSoftShadows: true, hasProjector: true },
    volumetricFog: VOLUMETRIC_FOG,
    screenSpaceEffects: EVERY_SCREEN_SPACE_EFFECT,
  });
  const program = generatedMaterialProgram(spatial.material);

  it('leaves a material 3 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(3);
  });

  it('takes no fragment uniform vector, since a uniform block holds each value', () => {
    expect(program.fragment.match(/^\s*uniform\s+(?![iu]?sampler)\w+\s+\w+/gm)).toBeNull();
  });
});

describe('the lit colour pass of a lightmapped draw', () => {
  const program = lightmappedProgram();

  it('reads the lightmap and the shadowmask through one unit each', () => {
    const unlightmapped = specialisedProgram(BARE);
    const textureArraysOf = (stage: string) => stage.match(/uniform sampler2DArray /g)?.length ?? 0;

    expect(textureArraysOf(program.fragment) - textureArraysOf(unlightmapped.fragment)).toBe(2);
  });

  it('leaves a material 9 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(9);
  });
});

function specialisedProgram(render: SpecialisedRender) {
  const spatial = transpileSpatial(WHITE_SURFACE);
  specialiseSpatial(spatial, render);
  return generatedMaterialProgram(spatial.material);
}

function lightmappedProgram() {
  return specialisedProgram({ ...BARE, usesLightmap: true });
}

describe('the lit colour pass of a draw paired with a projector and a soft shadow', () => {
  const spatial = transpileSpatial(WHITE_SURFACE);
  specialiseSpatial(spatial, {
    drawsDirectionalSoftShadows: false,
    holdsReflectionProbes: false,
    directionalLights: [],
    pairedLights: { hasSoftShadows: true, hasProjector: true },
  });
  const program = generatedMaterialProgram(spatial.material);

  it('leaves a material 9 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(9);
  });
});

describe('the lit colour pass of a scene that holds a reflection probe, in a render that shows none', () => {
  const spatial = transpileSpatial(WHITE_SURFACE);
  specialiseSpatial(spatial, {
    drawsDirectionalSoftShadows: false,
    directionalLights: [],
    holdsReflectionProbes: true,
  });
  const program = generatedMaterialProgram(spatial.material);

  it('reads the reflection atlas, which a scene with none leaves out', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(10);
  });
});

describe('the lit colour pass of a scene that holds decals, in a render that shows none', () => {
  const spatial = transpileSpatial(WHITE_SURFACE);
  specialiseSpatial(spatial, {
    drawsDirectionalSoftShadows: false,
    holdsReflectionProbes: false,
    directionalLights: [],
    holdsDecals: true,
  });
  const program = generatedMaterialProgram(spatial.material);

  it('reads both decal atlases, which a scene with none leaves out', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(9);
  });
});
