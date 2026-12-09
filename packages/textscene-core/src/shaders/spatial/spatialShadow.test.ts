import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { shadowCastOf, shadowCasterOf, surfaceCasterOf, type ShadowCast } from '../pipeline/shadowCasters.js';
import { transpileSpatial } from './transpileSpatial.js';

/** The transpiled shader of `body`, with `modes` after `unshaded`. */
const spatialOf = (body: string, ...modes: string[]) =>
  transpileSpatial(`shader_type spatial;\nrender_mode ${['unshaded', ...modes].join(', ')};\n${body}`);

const MOVED = 'void vertex() {\n\tVERTEX.x *= 2.0;\n}\n';

const SUN: ShadowCast = { atlasColour: 'bytes', paraboloidSide: 0, usesPancake: true };
const SPOT: ShadowCast = { atlasColour: 'bytes', paraboloidSide: 0, usesPancake: false };
const FLOAT_SUN: ShadowCast = { atlasColour: 'float', paraboloidSide: 0, usesPancake: true };
const FRONT_PARABOLOID: ShadowCast = { atlasColour: 'bytes', paraboloidSide: 1, usesPancake: false };

describe('shadowCasterOf', () => {
  it("leaves a surface on Godot's shared shadow material to the pass's own depth material", () => {
    expect(shadowCasterOf(spatialOf('').material, SUN)).toBeNull();
  });

  it('draws a surface that moves its vertices with its own depth variant, writing the atlas colour', () => {
    const { material } = spatialOf(MOVED);
    const caster = shadowCasterOf(material, SUN) as typeof material;
    expect(caster).not.toBe(material);
    expect(caster.vertexNode).not.toBe(material.vertexNode);
    expect(caster).toMatchObject({ colorWrite: true, depthWrite: true, depthTest: true, transparent: false });
  });

  it('casts with its own depth variant for each flag that keeps it off the shared material', () => {
    const scissor = 'void fragment() {\n\tALPHA = 0.5;\n\tALPHA_SCISSOR_THRESHOLD = 0.5;\n}\n';
    const hash = 'void fragment() {\n\tALPHA = 0.5;\n\tALPHA_HASH_SCALE = 1.0;\n}\n';
    for (const shader of [spatialOf(scissor), spatialOf(hash), spatialOf('', 'cull_disabled')])
      expect(shadowCasterOf(shader.material, SPOT)).not.toBeNull();
  });

  it('builds one caster for each cast, once', () => {
    const { material } = spatialOf(MOVED);
    expect(shadowCasterOf(material, { ...SUN })).toBe(shadowCasterOf(material, SUN));
    expect(shadowCasterOf(material, SPOT)).not.toBe(shadowCasterOf(material, SUN));
  });

  it('names the cast each caster draws', () => {
    const { material } = spatialOf(MOVED);
    expect(shadowCastOf(shadowCasterOf(material, FRONT_PARABOLOID)!)).toEqual(FRONT_PARABOLOID);
    expect(shadowCastOf(material)).toBeUndefined();
  });

  it('keys a program for the atlas colour and the paraboloid, and one for the pancake and the projection', () => {
    const { material } = spatialOf(MOVED);
    const keyOf = (cast: ShadowCast) => shadowCasterOf(material, cast)!.customProgramCacheKey();
    expect(keyOf(SPOT)).toBe(keyOf(SUN));
    expect(keyOf(FLOAT_SUN)).not.toBe(keyOf(SUN));
    expect(keyOf(FRONT_PARABOLOID)).not.toBe(keyOf(SUN));
    expect(keyOf(FRONT_PARABOLOID)).toBe(keyOf({ ...FRONT_PARABOLOID, paraboloidSide: -1 }));
  });

  it('keeps the faces its cull mode keeps', () => {
    const { material } = spatialOf(MOVED, 'cull_disabled');
    expect(shadowCasterOf(material, SUN)!.side).toBe(THREE.DoubleSide);
  });

  it('disposes each caster with the surface material', () => {
    const { material } = spatialOf(MOVED);
    let isDisposed = false;
    shadowCasterOf(material, SUN)!.addEventListener('dispose', () => (isDisposed = true));
    material.dispose();
    expect(isDisposed).toBe(true);
  });
});

describe('surfaceCasterOf', () => {
  it("draws a surface on Godot's shared shadow material with its own depth variant, which has no shared one", () => {
    const { material } = spatialOf('');

    expect(surfaceCasterOf(material, FRONT_PARABOLOID)).not.toBeNull();
  });

  it('gives the same caster as shadowCasterOf to a surface with its own depth variant', () => {
    const { material } = spatialOf(MOVED);

    expect(surfaceCasterOf(material, SUN)).toBe(shadowCasterOf(material, SUN));
  });

  it('has no caster for a gl_compatibility surface, which draws no atlas (error case)', () => {
    const { material } = transpileSpatial('shader_type spatial;', { renderingMethod: 'gl_compatibility' });

    expect(surfaceCasterOf(material, SUN)).toBeNull();
  });
});
