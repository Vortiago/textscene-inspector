import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { installGodotSeparateSpecular, SCATTERING_TEXEL } from './separateSpecular';
import { SCREEN_SPACE_READ } from '../screenSpaceEffects/screenSpaceState';
import { restoreShaderGlobalsAfterEach } from '../testing/shaderPatches';

restoreShaderGlobalsAfterEach();

describe('installGodotSeparateSpecular', () => {
  it("writes the specular light and the surface's strength after the colour, while the pass draws", () => {
    expect(installGodotSeparateSpecular()).toBe(true);
    const fragment = THREE.ShaderLib.physical.fragmentShader;
    const output = fragment.indexOf(
      `gl_FragColor = vec4( godotSpecular, ${SCREEN_SPACE_READ.scatteringStrength} * ${SCATTERING_TEXEL} );`
    );

    expect(output).toBeGreaterThan(fragment.indexOf('#include <opaque_fragment>'));
    expect(output).toBeLessThan(fragment.indexOf('#include <tonemapping_fragment>'));
  });

  it('writes the specular pass in the standard program as in the physical one', () => {
    installGodotSeparateSpecular();

    expect(THREE.ShaderLib.standard.fragmentShader).toContain(SCREEN_SPACE_READ.drawsSpecular);
  });

  it("dims the specular light by the fog's transmittance alone, as Godot's specular buffer takes no fog colour", () => {
    installGodotSeparateSpecular();

    expect(THREE.ShaderLib.physical.fragmentShader).toContain(
      'godotSpecular *= godotFogAt( vGodotFogView ).a;'
    );
  });
});
