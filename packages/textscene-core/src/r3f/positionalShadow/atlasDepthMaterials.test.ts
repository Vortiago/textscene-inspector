import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { ProgramShader } from '../materialProgramInputs';
import { surfaceDepthMaterial } from '../materials/surfaceDepthMaterial';
import { CLASSIC_ATLAS_DEPTHS } from './atlasDepthMaterials';
import { sunCasterBias } from '../../shaders/shadows/positional/atlasDepthKinds';

/** The depth program as `depth`'s `onBeforeCompile` leaves it. */
function compiled(depth: THREE.Material): ProgramShader {
  const shader: ProgramShader = { ...THREE.ShaderLib.depth, uniforms: {} };
  depth.onBeforeCompile.call(depth, shader as THREE.WebGLProgramParametersWithUniforms, undefined as never);
  return shader;
}

const PACKED_DEPTH = /gl_FragColor = vec4\( packAtlasDepth\( gl_FragCoord\.z \), 0\.0, 1\.0 \);\s*}\s*$/;

describe('AtlasDepthMaterial', () => {
  it('writes the 16-bit depth the atlas stores into its colour, for the blocker search', () => {
    expect(compiled(CLASSIC_ATLAS_DEPTHS.spot.clone()).fragmentShader).toMatch(PACKED_DEPTH);
  });

  it('keeps three’s own projection (edge case)', () => {
    expect(compiled(CLASSIC_ATLAS_DEPTHS.spot.clone()).vertexShader).toBe(THREE.ShaderLib.depth.vertexShader);
  });

  it('keeps the packing in the copy that cuts a surface’s alpha (edge case)', () => {
    const copy = surfaceDepthMaterial(new THREE.MeshBasicMaterial(), CLASSIC_ATLAS_DEPTHS.spot.clone());
    expect(compiled(copy).fragmentShader).toMatch(PACKED_DEPTH);
  });

  it('compiles apart from three’s own depth material (error case)', () => {
    expect(CLASSIC_ATLAS_DEPTHS.spot.clone().customProgramCacheKey()).not.toBe(
      new THREE.MeshDepthMaterial().customProgramCacheKey()
    );
  });
});

const FLOAT_DEPTH =
  /gl_FragColor = vec4\( floor\( clamp\( gl_FragCoord\.z, 0\.0, 1\.0 \) \* 65535\.0 \+ 0\.5 \) \/ 65535\.0, 0\.0, 0\.0, 1\.0 \);\s*}\s*$/;

describe('FloatAtlasDepthMaterial', () => {
  it('writes the 16-bit depth the atlas stores as a float in red', () => {
    expect(compiled(CLASSIC_ATLAS_DEPTHS.floatSun.clone()).fragmentShader).toMatch(FLOAT_DEPTH);
  });

  it('flattens near casters as the byte material does', () => {
    const { vertexShader, fragmentShader } = compiled(CLASSIC_ATLAS_DEPTHS.flattenedFloatSun.clone());
    expect(vertexShader).toContain('gl_Position.z = min( gl_Position.z, 0.9999 * gl_Position.w );');
    expect(fragmentShader).toMatch(FLOAT_DEPTH);
  });

  it('compiles apart from the byte material (error case)', () => {
    expect(CLASSIC_ATLAS_DEPTHS.floatSun.clone().customProgramCacheKey()).not.toBe(
      CLASSIC_ATLAS_DEPTHS.spot.clone().customProgramCacheKey()
    );
  });
});

const CASTER_BIAS =
  /#include <project_vertex>\s*if \( godotCasterBias != 0\.0 \) \{\s*mvPosition\.xyz \+= godotCasterBiasOffset\( mvPosition\.xyz \);\s*gl_Position = projectionMatrix \* mvPosition;/;

describe('SunAtlasDepthMaterial', () => {
  it('moves each caster away from Godot’s shadow camera by the sun’s caster bias', () => {
    const shader = compiled(CLASSIC_ATLAS_DEPTHS.sun.clone());
    expect(shader.vertexShader).toMatch(CASTER_BIAS);
    expect(shader.uniforms['godotCasterBias']).toBe(sunCasterBias);
  });

  it('writes the 16-bit depth the atlas stores into its colour, for the blocker search', () => {
    expect(compiled(CLASSIC_ATLAS_DEPTHS.sun.clone()).fragmentShader).toMatch(PACKED_DEPTH);
  });

  it('biases the casters of every sun depth material', () => {
    const suns = [
      CLASSIC_ATLAS_DEPTHS.flattenedSun.clone(),
      CLASSIC_ATLAS_DEPTHS.floatSun.clone(),
      CLASSIC_ATLAS_DEPTHS.flattenedFloatSun.clone(),
    ];
    expect(suns.map((sun) => CASTER_BIAS.test(compiled(sun).vertexShader))).toEqual([true, true, true]);
  });

  it('biases a caster before it flattens it (edge case)', () => {
    const { vertexShader } = compiled(CLASSIC_ATLAS_DEPTHS.flattenedSun.clone());
    expect(vertexShader.indexOf('godotCasterBiasOffset( mvPosition.xyz )')).toBeLessThan(
      vertexShader.indexOf('gl_Position.z = ')
    );
  });

  it('keeps the bias in the copy that cuts a surface’s alpha (edge case)', () => {
    const copy = surfaceDepthMaterial(new THREE.MeshBasicMaterial(), CLASSIC_ATLAS_DEPTHS.sun.clone());
    expect(compiled(copy).uniforms['godotCasterBias']).toBe(sunCasterBias);
  });
});

describe('ParaboloidDepthMaterial', () => {
  it('bends each vertex onto the paraboloid after three projects it', () => {
    const { vertexShader } = compiled(CLASSIC_ATLAS_DEPTHS.paraboloid.clone());
    expect(vertexShader).toMatch(/#include <project_vertex>\s*vec3 paraboloidVertex = mvPosition\.xyz;/);
    expect(vertexShader).toContain('paraboloidVertex.xy /= 1.0 - paraboloidVertex.z;');
    expect(vertexShader).toContain(
      'gl_Position = projectionMatrix * vec4( paraboloidVertex.xy, paraboloidDistance, 1.0 );'
    );
  });

  it('draws nothing behind the light (edge case)', () => {
    const { vertexShader, fragmentShader } = compiled(CLASSIC_ATLAS_DEPTHS.paraboloid.clone());
    expect(vertexShader).toContain('paraboloidSide = paraboloidVertex.z;');
    expect(fragmentShader).toContain('if ( paraboloidSide > 0.0 ) discard;');
  });

  it('writes the 16-bit depth the atlas stores into its colour, for the blocker search', () => {
    expect(compiled(CLASSIC_ATLAS_DEPTHS.paraboloid.clone()).fragmentShader).toMatch(PACKED_DEPTH);
  });

  it('keeps the bend in a copy (edge case)', () => {
    const copy = CLASSIC_ATLAS_DEPTHS.paraboloid.clone().clone();
    expect(compiled(copy).vertexShader).toContain('paraboloidVertex');
    expect(copy.customProgramCacheKey()).toBe(
      CLASSIC_ATLAS_DEPTHS.paraboloid.clone().customProgramCacheKey()
    );
  });

  it('keeps the bend in the copy that cuts a surface’s alpha (edge case)', () => {
    const copy = surfaceDepthMaterial(new THREE.MeshBasicMaterial(), CLASSIC_ATLAS_DEPTHS.paraboloid.clone());
    const { vertexShader, fragmentShader } = compiled(copy);
    expect(vertexShader).toContain('paraboloidVertex');
    expect(fragmentShader).toContain('#include <color_fragment>');
  });

  it('compiles apart from the atlas’s plain depth material (error case)', () => {
    expect(CLASSIC_ATLAS_DEPTHS.paraboloid.clone().customProgramCacheKey()).not.toBe(
      CLASSIC_ATLAS_DEPTHS.spot.clone().customProgramCacheKey()
    );
  });
});

describe('MirroredParaboloidDepthMaterial', () => {
  it('turns z over before the bend, so it draws the light’s +Z half', () => {
    const { vertexShader, fragmentShader } = compiled(CLASSIC_ATLAS_DEPTHS.mirroredParaboloid.clone());
    expect(vertexShader).toMatch(
      /paraboloidVertex = mvPosition\.xyz;\s*paraboloidVertex\.z = - paraboloidVertex\.z;\s*paraboloidSide = paraboloidVertex\.z;/
    );
    expect(fragmentShader).toContain('if ( paraboloidSide > 0.0 ) discard;');
  });

  it('keeps the turn in a copy, under a program key of its own (edge case)', () => {
    const copy = CLASSIC_ATLAS_DEPTHS.mirroredParaboloid.clone().clone();
    expect(compiled(copy).vertexShader).toContain('paraboloidVertex.z = - paraboloidVertex.z;');
    expect(copy.customProgramCacheKey()).not.toBe(
      CLASSIC_ATLAS_DEPTHS.paraboloid.clone().customProgramCacheKey()
    );
  });
});
