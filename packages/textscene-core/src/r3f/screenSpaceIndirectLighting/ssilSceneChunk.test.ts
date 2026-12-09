/**
 * The light rides three's AO chunk. A three release that rewrites an anchor fails here, not
 * silently in a capture.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SSIL_UNIFORM } from './ssilUniforms';
import { installGodotScreenSpaceIndirectLighting } from './ssilSceneChunk';
import { installedShaderChunks, restoreShaderGlobalsAfterEach } from '../testing/shaderPatches';

restoreShaderGlobalsAfterEach();

const ao = installedShaderChunks().aomap_fragment;
const FOLD =
  'reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * ( 1.0 - godotSsil.a ) + godotSsil.rgb * material.diffuseColor;';

describe('installGodotScreenSpaceIndirectLighting', () => {
  it('lays the light over the ambient light by its alpha (scene_forward_clustered.glsl:2173-2174)', () => {
    expect(ao).toContain(FOLD);
  });

  it('folds after the occlusion of the ambient light, as Godot does (:2121)', () => {
    expect(ao.indexOf(FOLD)).toBeGreaterThan(
      ao.indexOf('reflectedLight.indirectDiffuse *= ambientOcclusion;')
    );
  });

  it('folds only in a lit program while a render shows its light', () => {
    const gate = ao.slice(ao.lastIndexOf('#if defined( STANDARD )', ao.indexOf(FOLD)), ao.indexOf(FOLD));

    expect(gate).toContain('godotScreenSpaceState[ 1 ].x > 0.5');
  });

  it('gives every lit material the light', () => {
    installGodotScreenSpaceIndirectLighting();

    expect(Object.keys(THREE.ShaderLib.physical.uniforms)).toContain(SSIL_UNIFORM.light);
  });
});
