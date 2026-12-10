import * as THREE from 'three';
import { expect, it } from 'vitest';
import { materialProgramInputs, type ProgramShader } from '../materialProgramInputs';
import { viewportSamplersUserData } from './godotMipmapBias';
import { FrameBindings, TextureProxyViews } from '../../resources/textures/animatedtexture/proxy';
import { mipmappedTexture } from '../testing/mipmapBiasUniform';

it('reads a moving flowmap strength from alpha alongside mip bias, and static repacked strength from blue', () => {
  const program = (anisotropyMap: THREE.Texture) =>
    materialProgramInputs({
      props: {
        anisotropy: 1,
        anisotropyMap,
        userData: viewportSamplersUserData(),
      },
    });
  const sampler = new TextureProxyViews(new FrameBindings()).proxy;
  const moving = program(sampler);
  const fixed = program(mipmappedTexture());
  expect(moving.key).not.toBe(fixed.key);
  for (const [state, channel] of [
    [moving, 'rga'],
    [fixed, 'rgb'],
  ] as const) {
    const shader: ProgramShader = {
      vertexShader: '',
      fragmentShader: '#include <lights_physical_fragment>',
      uniforms: {},
    };
    state.props.onBeforeCompile!.call(new THREE.MeshPhysicalMaterial(), shader);
    expect(shader.fragmentShader).toContain(
      'godotMipmapBiased( anisotropyMap, vAnisotropyMapUv ).' + channel
    );
    expect(shader.uniforms.godotMipmapBias).toBeDefined();
  }
});
