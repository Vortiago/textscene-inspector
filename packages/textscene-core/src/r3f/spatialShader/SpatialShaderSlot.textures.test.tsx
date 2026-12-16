import { act } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { referenceIn } from '../../resources/reading/scopedReference.testkit';
import { topDownTexture } from '../../resources/textures/topDownTexture';
import { sharedDefaultTexture } from '../../shaders/uniforms/defaultTextures';
import { watchSampler } from '../shaderTextures/samplerBinding.testkit';
import { SpatialShaderSlot } from './SpatialShaderSlot';

vi.mock('../../shaders/nodesHandler.js', () => ({ installNodesHandler: () => {} }));
vi.mock('../directionalShadow/storedDepthRead.js', () => ({ decideStoredDepthRead: () => 'fetched' }));

it('restores a spatial sampler hint when a save removes the texture parameter', async () => {
  const fake = createFakeResourceLoader();
  const path = 'res://paint.png';
  const paint = new THREE.DataTexture(new Uint8Array([100, 50, 10, 255]), 1, 1);
  fake.textures.seed(path, paint);
  const source = referenceIn('ExtResource("1")', [{ id: '1', type: 'Texture2D', path }], []);
  const shader = {
    code: `shader_type spatial;
      uniform sampler2D paint : hint_default_black;
      void fragment() { ALBEDO = texture(paint, UV).rgb; }`,
    file: 'res://paint.gdshader',
    parameters: {},
  };
  const scene = (assigned: boolean) => (
    <ResourceLoaderProvider loader={fake.loader}>
      <mesh>
        <boxGeometry />
        <SpatialShaderSlot
          source={{ shader: { ...shader, textures: assigned ? { paint: source } : {} }, renderPriority: 0 }}
        />
      </mesh>
    </ResourceLoaderProvider>
  );
  const { bound } = watchSampler('paint');
  const renderer = await ReactThreeTestRenderer.create(scene(true));
  try {
    await act(async () => {
      await import('./spatialSurface');
    });
    await vi.waitFor(() => expect(bound().image).toBe(topDownTexture(paint).image));
    const dispose = vi.spyOn(bound(), 'dispose');
    await renderer.update(scene(false));
    expect(bound()).toBe(sharedDefaultTexture('flat', 'black'));
    expect(dispose).toHaveBeenCalledOnce();
    await renderer.update(scene(true));
    expect(bound().image).toBe(topDownTexture(paint).image);
  } finally {
    await renderer.unmount();
    vi.restoreAllMocks();
  }
});
