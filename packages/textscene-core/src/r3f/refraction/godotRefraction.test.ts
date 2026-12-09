/**
 * Godot's refraction blur rides three's transmission chunks. The tests read the installed three, so a
 * release that rewrites a replaced line fails here, not in a golden.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { installGodotRefraction } from './godotRefraction';
import { installShaderPatches } from '../shaderPatch/installShaderPatches';
import { restoreShaderGlobalsAfterEach } from '../testing/shaderPatches';
import { functionBody } from '../testing/glslSource';

restoreShaderGlobalsAfterEach();

describe('installGodotRefraction', () => {
  it("reads Godot's screen copy at Godot's lod, the roughness times 8, with no bicubic filter", () => {
    installGodotRefraction();
    const sample = functionBody(THREE.ShaderChunk.transmission_pars_fragment, 'vec4 getTransmissionSample');

    expect(sample).toContain(
      'return textureLod( godotScreenTexture, vec2( fragCoord.x, 1.0 - fragCoord.y ), roughness * 8.0 );'
    );
    expect(sample).not.toContain('textureBicubic');
  });

  it("reads no texel of three's transmission target, which draws the opaque list at 4 samples", () => {
    installGodotRefraction();

    expect(THREE.ShaderChunk.transmission_pars_fragment).toContain('uniform sampler2D godotScreenTexture;');
    expect(
      functionBody(THREE.ShaderChunk.transmission_pars_fragment, 'vec4 getTransmissionSample')
    ).not.toContain('transmissionSamplerMap');
  });

  it("blurs by the material's roughness as the fragment writes it, before the decals mix theirs in", () => {
    installGodotRefraction();

    expect(THREE.ShaderChunk.roughnessmap_fragment).toContain(
      'float godotRefractionRoughness = roughnessFactor;'
    );
    expect(THREE.ShaderChunk.transmission_fragment).toContain(
      'n, v, material.roughness, godotRefractionRoughness,'
    );
  });

  it("keeps three's floored roughness for the Fresnel on the refraction", () => {
    installGodotRefraction();
    const refraction = functionBody(
      THREE.ShaderChunk.transmission_pars_fragment,
      'vec4 getIBLVolumeRefraction'
    );

    expect(refraction).toContain('EnvironmentBRDF( n, v, specularColor, specularF90, roughness )');
    expect(refraction).toContain('getTransmissionSample( refractionCoords, godotRefractionRoughness, ior )');
  });

  it('refracts by one minus the albedo alpha, its texture and vertex colour included (material.cpp:1821)', () => {
    installGodotRefraction();

    expect(THREE.ShaderChunk.color_fragment).toContain('float godotRefractionAlbedoAlpha = diffuseColor.a;');
    expect(THREE.ShaderChunk.transmission_fragment).toContain(
      'material.transmission = transmission * ( 1.0 - godotRefractionAlbedoAlpha );'
    );
  });

  it('writes alpha 1, as the refraction does (material.cpp:1833)', () => {
    installGodotRefraction();

    expect(THREE.ShaderChunk.transmission_fragment).toContain('diffuseColor.a = 1.0;');
    expect(THREE.ShaderChunk.transmission_fragment).not.toContain('transmitted.a');
  });

  it('installs with every other patch a canvas draws with', () => {
    installShaderPatches();

    expect(THREE.ShaderChunk.transmission_fragment).toContain('godotRefractionRoughness');
  });
});
