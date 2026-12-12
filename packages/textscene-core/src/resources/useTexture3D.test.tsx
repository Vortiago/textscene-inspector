import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { renderHook, waitFor } from '@testing-library/react';
import { useLayoutEffect, type ReactNode } from 'react';
import { parseTresFile } from '../parser/parsedResource';
import type { TscnExternalResource, TscnInternalResource } from '../parser/types';
import { ResourceLoaderProvider } from './ResourceLoaderContext';
import { createFakeResourceLoader, withJobRunner } from './testing/createFakeResourceLoader';
import { fakeJobRunner } from '../workers/fakeJobRunner.testkit';
import { loadWorkerJobs } from '../workers/loadWorkerJobs';
import { resetProceduralTextures } from './textures/proceduralBuilds';
import { useTexture3DState } from './useTexture3D';
import { referenceIn } from './reading/scopedReference.testkit';

const NOISE_TEXTURE: TscnInternalResource[] = [
  { id: 'noise', type: 'FastNoiseLite', data: {} },
  {
    id: 'volume',
    type: 'NoiseTexture3D',
    data: { noise: 'SubResource("noise")', width: '2', height: '2', depth: '2' },
  },
];

const IMAGE: TscnExternalResource[] = [
  { id: '1', type: 'CompressedTexture3D', path: 'res://fog/density.png' },
];
const NOISE_TRES = `[gd_resource type="NoiseTexture3D" format=3]

[sub_resource type="FastNoiseLite" id="FastNoiseLite_huop3"]

[resource]
width = 2
height = 2
depth = 2
noise = SubResource("FastNoiseLite_huop3")
`;

const TEXT_RESOURCE: TscnExternalResource[] = [
  { id: '1', type: 'NoiseTexture3D', path: 'res://fog/noise.tres' },
];

function withLoader() {
  const fake = createFakeResourceLoader();
  return {
    fake,
    wrapper: function Wrapper({ children }: { children: ReactNode }) {
      return <ResourceLoaderProvider loader={fake.loader}>{children}</ResourceLoaderProvider>;
    },
  };
}

describe('useTexture3DState', () => {
  it('loads an ExtResource image through the texture3d bus', () => {
    const { fake, wrapper } = withLoader();
    const texture = new THREE.Data3DTexture(new Uint8Array(8), 1, 2, 1);
    fake.textures3D.seed('res://fog/density.png', texture);

    const { result } = renderHook(() => useTexture3DState(referenceIn('ExtResource("1")', IMAGE, [])), {
      wrapper,
    });

    expect(result.current.texture).toBe(texture);
  });

  it('builds an inline NoiseTexture3D with no file round trip', async () => {
    const { fake, wrapper } = withLoader();
    const request = vi.fn();
    fake.textures3D.setRequestImpl(request);

    const { result } = renderHook(
      () => useTexture3DState(referenceIn('SubResource("volume")', [], NOISE_TEXTURE)),
      { wrapper }
    );
    await waitFor(() => expect(result.current.texture).toBeInstanceOf(THREE.Data3DTexture));
    expect(request).not.toHaveBeenCalled();
  });

  it('holds an inline NoiseTexture3D on its first commit, with no job', async () => {
    await loadWorkerJobs();
    resetProceduralTextures();
    const { runner, runs } = fakeJobRunner();
    const loader = withJobRunner(createFakeResourceLoader(), runner);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ResourceLoaderProvider loader={loader}>{children}</ResourceLoaderProvider>
    );
    const committed: (THREE.Texture | null)[] = [];

    renderHook(
      () => {
        const { texture } = useTexture3DState(referenceIn('SubResource("volume")', [], NOISE_TEXTURE));
        useLayoutEffect(() => {
          committed.push(texture);
        });
      },
      { wrapper }
    );

    expect(committed[0]).toBeInstanceOf(THREE.Data3DTexture);
    expect(runs).toHaveLength(0);
  });

  it('builds a NoiseTexture3D saved as its own .tres, with no request to the texture3d bus', async () => {
    const { fake, wrapper } = withLoader();
    const request = vi.fn();
    fake.textures3D.setRequestImpl(request);
    fake.resources.seed('res://fog/noise.tres', parseTresFile(NOISE_TRES));

    const { result } = renderHook(
      () => useTexture3DState(referenceIn('ExtResource("1")', TEXT_RESOURCE, [])),
      {
        wrapper,
      }
    );
    await waitFor(() => expect(result.current.texture).toBeInstanceOf(THREE.Data3DTexture));
    expect(request).not.toHaveBeenCalled();
  });

  it('stacks an ImageTexture3D .tres from its saved images', () => {
    const { fake, wrapper } = withLoader();
    fake.resources.seed(
      'res://fog/noise.tres',
      parseTresFile(`[gd_resource type="ImageTexture3D" format=3]

[sub_resource type="Image" id="Image_a"]
data = {
"data": PackedByteArray(63),
"format": "Lum8",
"height": 1,
"mipmaps": false,
"width": 1
}

[resource]
_images = Array[Image]([SubResource("Image_a")])
`)
    );

    const { result } = renderHook(
      () => useTexture3DState(referenceIn('ExtResource("1")', TEXT_RESOURCE, [])),
      {
        wrapper,
      }
    );

    expect(result.current.texture?.image).toMatchObject({ width: 1, height: 1, depth: 1 });
  });

  it('holds nothing for a .tres of a type the previewer cannot build (edge case)', () => {
    const { fake, wrapper } = withLoader();
    fake.resources.seed(
      'res://fog/noise.tres',
      parseTresFile('[gd_resource type="CompressedTexture3D" format=3]\n\n[resource]\n')
    );

    const { result } = renderHook(
      () => useTexture3DState(referenceIn('ExtResource("1")', TEXT_RESOURCE, [])),
      {
        wrapper,
      }
    );

    expect(result.current.texture).toBeNull();
  });

  it('holds nothing for no reference', () => {
    const { wrapper } = withLoader();
    const { result } = renderHook(() => useTexture3DState(referenceIn(undefined, [], [])), {
      wrapper,
    });
    expect(result.current.texture).toBeNull();
  });
});
