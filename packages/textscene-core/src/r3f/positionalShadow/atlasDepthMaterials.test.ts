import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { ProgramShader } from '../materialProgramInputs';
import { surfaceDepthMaterial } from '../materials/surfaceDepthMaterial';
import {
  AtlasDepthMaterial,
  FlattenedAtlasDepthMaterial,
  FlattenedFloatAtlasDepthMaterial,
  FloatAtlasDepthMaterial,
  MirroredParaboloidDepthMaterial,
  ParaboloidDepthMaterial,
  SunAtlasDepthMaterial,
  sunCasterBias,
} from './atlasDepthMaterials';

/** The depth program as `depth`'s `onBeforeCompile` leaves it. */
function compiled(depth: THREE.Material): ProgramShader {
  const shader: ProgramShader = { ...THREE.ShaderLib.depth, uniforms: {} };
  depth.onBeforeCompile.call(depth, shader as THREE.WebGLProgramParametersWithUniforms, undefined as never);
  return shader;
}

const PACKED_DEPTH = /gl_FragColor = vec4\( packAtlasDepth\( gl_FragCoord\.z \), 0\.0, 1\.0 \);\s*}\s*$/;

describe('AtlasDepthMaterial', () => {
  it('writes the 16-bit depth the atlas stores into its colour, for the blocker search', () => {
    expect(compiled(new AtlasDepthMaterial()).fragmentShader).toMatch(PACKED_DEPTH);
  });

  it('keeps three’s own projection (edge case)', () => {
    expect(compiled(new AtlasDepthMaterial()).vertexShader).toBe(THREE.ShaderLib.depth.vertexShader);
  });

  it('keeps the packing in the copy that cuts a surface’s alpha (edge case)', () => {
    const copy = surfaceDepthMaterial(new THREE.MeshBasicMaterial(), new AtlasDepthMaterial());
    expect(compiled(copy).fragmentShader).toMatch(PACKED_DEPTH);
  });

  it('compiles apart from three’s own depth material (error case)', () => {
    expect(new AtlasDepthMaterial().customProgramCacheKey()).not.toBe(
      new THREE.MeshDepthMaterial().customProgramCacheKey()
    );
  });
});

const FLOAT_DEPTH =
  /gl_FragColor = vec4\( floor\( clamp\( gl_FragCoord\.z, 0\.0, 1\.0 \) \* 65535\.0 \+ 0\.5 \) \/ 65535\.0, 0\.0, 0\.0, 1\.0 \);\s*}\s*$/;

describe('FloatAtlasDepthMaterial', () => {
  it('writes the 16-bit depth the atlas stores as a float in red', () => {
    expect(compiled(new FloatAtlasDepthMaterial()).fragmentShader).toMatch(FLOAT_DEPTH);
  });

  it('flattens near casters as the byte material does', () => {
    const { vertexShader, fragmentShader } = compiled(new FlattenedFloatAtlasDepthMaterial());
    expect(vertexShader).toContain('gl_Position.z = min( gl_Position.z, 0.9999 * gl_Position.w );');
    expect(fragmentShader).toMatch(FLOAT_DEPTH);
  });

  it('compiles apart from the byte material (error case)', () => {
    expect(new FloatAtlasDepthMaterial().customProgramCacheKey()).not.toBe(
      new AtlasDepthMaterial().customProgramCacheKey()
    );
  });
});

const CASTER_BIAS =
  /#include <project_vertex>\s*if \( godotCasterBias != 0\.0 \) \{\s*mvPosition\.xyz \+= godotCasterBiasOffset\( mvPosition\.xyz \);\s*gl_Position = projectionMatrix \* mvPosition;/;

describe('SunAtlasDepthMaterial', () => {
  it('moves each caster away from Godot’s shadow camera by the sun’s caster bias', () => {
    const shader = compiled(new SunAtlasDepthMaterial());
    expect(shader.vertexShader).toMatch(CASTER_BIAS);
    expect(shader.uniforms['godotCasterBias']).toBe(sunCasterBias);
  });

  it('writes the 16-bit depth the atlas stores into its colour, for the blocker search', () => {
    expect(compiled(new SunAtlasDepthMaterial()).fragmentShader).toMatch(PACKED_DEPTH);
  });

  it('biases the casters of every sun depth material', () => {
    const suns = [
      new FlattenedAtlasDepthMaterial(),
      new FloatAtlasDepthMaterial(),
      new FlattenedFloatAtlasDepthMaterial(),
    ];
    expect(suns.map((sun) => CASTER_BIAS.test(compiled(sun).vertexShader))).toEqual([true, true, true]);
  });

  it('biases a caster before it flattens it (edge case)', () => {
    const { vertexShader } = compiled(new FlattenedAtlasDepthMaterial());
    expect(vertexShader.indexOf('godotCasterBiasOffset( mvPosition.xyz )')).toBeLessThan(
      vertexShader.indexOf('gl_Position.z = ')
    );
  });

  it('keeps the bias in the copy that cuts a surface’s alpha (edge case)', () => {
    const copy = surfaceDepthMaterial(new THREE.MeshBasicMaterial(), new SunAtlasDepthMaterial());
    expect(compiled(copy).uniforms['godotCasterBias']).toBe(sunCasterBias);
  });
});

describe('ParaboloidDepthMaterial', () => {
  it('bends each vertex onto the paraboloid after three projects it', () => {
    const { vertexShader } = compiled(new ParaboloidDepthMaterial());
    expect(vertexShader).toMatch(/#include <project_vertex>\s*vec3 paraboloidVertex = mvPosition\.xyz;/);
    expect(vertexShader).toContain('paraboloidVertex.xy /= 1.0 - paraboloidVertex.z;');
    expect(vertexShader).toContain(
      'gl_Position = projectionMatrix * vec4( paraboloidVertex.xy, paraboloidDistance, 1.0 );'
    );
  });

  it('draws nothing behind the light (edge case)', () => {
    const { vertexShader, fragmentShader } = compiled(new ParaboloidDepthMaterial());
    expect(vertexShader).toContain('paraboloidSide = paraboloidVertex.z;');
    expect(fragmentShader).toContain('if ( paraboloidSide > 0.0 ) discard;');
  });

  it('writes the 16-bit depth the atlas stores into its colour, for the blocker search', () => {
    expect(compiled(new ParaboloidDepthMaterial()).fragmentShader).toMatch(PACKED_DEPTH);
  });

  it('keeps the bend in a copy (edge case)', () => {
    const copy = new ParaboloidDepthMaterial().clone();
    expect(compiled(copy).vertexShader).toContain('paraboloidVertex');
    expect(copy.customProgramCacheKey()).toBe(new ParaboloidDepthMaterial().customProgramCacheKey());
  });

  it('keeps the bend in the copy that cuts a surface’s alpha (edge case)', () => {
    const copy = surfaceDepthMaterial(new THREE.MeshBasicMaterial(), new ParaboloidDepthMaterial());
    const { vertexShader, fragmentShader } = compiled(copy);
    expect(vertexShader).toContain('paraboloidVertex');
    expect(fragmentShader).toContain('#include <color_fragment>');
  });

  it('compiles apart from the atlas’s plain depth material (error case)', () => {
    expect(new ParaboloidDepthMaterial().customProgramCacheKey()).not.toBe(
      new AtlasDepthMaterial().customProgramCacheKey()
    );
  });
});

describe('MirroredParaboloidDepthMaterial', () => {
  it('turns z over before the bend, so it draws the light’s +Z half', () => {
    const { vertexShader, fragmentShader } = compiled(new MirroredParaboloidDepthMaterial());
    expect(vertexShader).toMatch(
      /paraboloidVertex = mvPosition\.xyz;\s*paraboloidVertex\.z = - paraboloidVertex\.z;\s*paraboloidSide = paraboloidVertex\.z;/
    );
    expect(fragmentShader).toContain('if ( paraboloidSide > 0.0 ) discard;');
  });

  it('names the second pass as the cast a transpiled caster draws', () => {
    expect(new MirroredParaboloidDepthMaterial().shadowCast.paraboloidSide).toBe(-1);
  });

  it('keeps the turn in a copy, under a program key of its own (edge case)', () => {
    const copy = new MirroredParaboloidDepthMaterial().clone();
    expect(compiled(copy).vertexShader).toContain('paraboloidVertex.z = - paraboloidVertex.z;');
    expect(copy.customProgramCacheKey()).not.toBe(new ParaboloidDepthMaterial().customProgramCacheKey());
  });
});
