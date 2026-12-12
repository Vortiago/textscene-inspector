import * as THREE from 'three';
import type { NodeMaterial } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { generatedFragmentShader } from '../generatedShader.testkit';
import { parsedShader } from '../language/parseShader.js';
import { disposeCubemapSky, transpileCubemapSky, type CubemapSky } from './cubemapSky.js';

const TINTED =
  'shader_type sky;\nuniform vec4 tint : source_color;\nvoid sky() { COLOR = tint.rgb * LIGHT0_ENERGY; }';

function skyOf(source: string): CubemapSky {
  return transpileCubemapSky(parsedShader(source, {}), 'sky.gdshader');
}

function fragmentOf(sky: CubemapSky): string {
  return generatedFragmentShader((sky.mesh.material as NodeMaterial).fragmentNode!);
}

describe('transpileCubemapSky', () => {
  it('reads RADIANCE as a cube, as the low-end branch of shader_compiler.cpp:1338 writes the call', () => {
    const sky = skyOf('shader_type sky;\nvoid sky() { COLOR = texture(RADIANCE, EYEDIR).rgb; }');
    expect(fragmentOf(sky)).not.toMatch(/vec3_to_oct/);
    disposeCubemapSky(sky);
  });

  it("reads the face's orientation, projection and energy, as rasterizer_scene_gles3.cpp:993-998 sets them", () => {
    const sky = skyOf(TINTED);
    expect([...sky.uniforms.keys()]).toEqual(
      expect.arrayContaining(['orientation', 'projection', 'sky_energy_multiplier', 'luminance_multiplier'])
    );
    disposeCubemapSky(sky);
  });

  it('tone maps the face at the exposure, as the default specialisation does (sky.glsl:11)', () => {
    const sky = skyOf(TINTED);
    expect([...sky.uniforms.keys()]).toEqual(
      expect.arrayContaining(['TonemapData.exposure', 'TonemapData.tonemapper'])
    );
    disposeCubemapSky(sky);
  });

  it('keeps a source_color sampler in sRGB, as the template decodes COLOR itself (sky.glsl:250)', () => {
    const sky = skyOf(
      'shader_type sky;\nuniform sampler2D tint : source_color;\nvoid sky() { COLOR = texture(tint, SKY_COORDS).rgb; }'
    );
    const tint = sky.parameters.get('tint')!;
    tint.set(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    expect((tint as unknown as { value: { value: THREE.Texture } }).value.value.colorSpace).toBe(
      THREE.NoColorSpace
    );
    expect(fragmentOf(sky)).toMatch(/srgb_to_linear\( nodeVar/);
    disposeCubemapSky(sky);
  });
});
