import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useLayoutEffect, type ReactNode } from 'react';
import { parseTresFile } from '../parser/parsedResource';
import type { TscnExternalResource, TscnInternalResource } from '../parser/types';
import { ResourceLoaderProvider } from './ResourceLoaderContext';
import { createFakeResourceLoader, withJobRunner } from './testing/createFakeResourceLoader';
import { fakeJobRunner } from '../workers/fakeJobRunner.testkit';
import { FakeWorker } from '../workers/fakeWorker.testkit';
import { WorkerJobRunner } from '../workers/WorkerJobRunner';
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

function volume(id: string, seed: number, size = '24', sourceFile = 'res://fog.tscn') {
  return referenceIn(
    `SubResource("${id}")`,
    [],
    [
      { id: 'noise', type: 'FastNoiseLite', data: { seed: String(seed), fractal_type: '0' } },
      {
        id,
        sourceFile,
        type: 'NoiseTexture3D',
        data: { noise: 'SubResource("noise")', width: size, height: size, depth: size },
      },
    ]
  );
}

async function mountWorkerVolume(initialProps: ReturnType<typeof volume>) {
  await loadWorkerJobs();
  resetProceduralTextures();
  const workers: FakeWorker[] = [];
  const runner = new WorkerJobRunner({
    width: 1,
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  const loader = withJobRunner(createFakeResourceLoader(), runner);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ResourceLoaderProvider loader={loader}>{children}</ResourceLoaderProvider>
  );
  const hook = renderHook(useTexture3DState, { initialProps, wrapper });
  return { ...hook, workers, runner };
}

async function mountVolume() {
  const hook = await mountWorkerVolume(volume('a', 1));
  expect(hook.result.current.texture).toBeInstanceOf(THREE.Data3DTexture);
  expect(hook.workers).toHaveLength(0);
  return hook;
}

describe('useTexture3DState', () => {
  it('shares the top-first RGBA checkerboard for absent and null noise, with no mipmaps', () => {
    const { wrapper } = withLoader();
    const empty = (data: Record<string, string>) =>
      referenceIn('SubResource("volume")', [], [{ id: 'volume', type: 'NoiseTexture3D', data }]);
    const { result, rerender } = renderHook(useTexture3DState, { wrapper, initialProps: empty({}) });
    const volume = result.current.texture!;
    expect(result.current).toMatchObject({ isMissing: false, isArriving: false });
    expect(volume).toBeInstanceOf(THREE.Data3DTexture);
    expect(volume.format).toBe(THREE.RGBAFormat);
    expect(volume.generateMipmaps).toBe(false);
    expect(volume.image).toMatchObject({ width: 4, height: 4, depth: 4 });
    const texels = Array.from(volume.image.data as Uint8Array);
    const magenta = [255, 0, 255, 255];
    const black = [0, 0, 0, 255];
    const row = [magenta, black, magenta, black];
    const odd = [black, magenta, black, magenta];
    const slice = [row, odd, row, odd];
    const rotated = [odd, row, odd, row];
    expect(texels).toEqual([slice, rotated, slice, rotated].flat(3));
    rerender(empty({ noise: 'null', depth: '24' }));
    expect(result.current.texture).toBe(volume);
    rerender(empty({ noise: 'SubResource("missing")' }));
    expect(result.current).toEqual({ texture: null, isMissing: true, isArriving: false });
  });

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

  it('keeps its own last volume while a seed edit rebuilds', async () => {
    const { result, rerender, workers, runner } = await mountVolume();
    const first = result.current.texture!;
    rerender(volume('a', 87));
    await waitFor(() => expect(workers[0]?.held).toHaveLength(1));
    expect(result.current.isArriving).toBe(true);
    expect(result.current.texture).toBe(first);
    await act(async () => workers[0]!.respond());
    expect(result.current.isArriving).toBe(false);
    expect(result.current.texture?.image.data).toHaveLength(24 ** 3);
    expect(result.current.texture?.image.data).not.toEqual(first.image.data);
    runner.dispose();
  });

  it('builds a small replacement volume synchronously and shares identical pixels', async () => {
    const { result, rerender, workers, runner } = await mountVolume();
    const first = result.current.texture!;
    rerender(volume('b', 87));
    expect(result.current.isArriving).toBe(false);
    const replacement = result.current.texture!;
    expect(replacement.image.data).toHaveLength(24 ** 3);
    expect(replacement.image.data).not.toEqual(first.image.data);
    rerender(volume('c', 87));
    expect(result.current.texture).toBe(replacement);
    expect(workers).toHaveLength(0);
    runner.dispose();
  });

  it('joins a pending small rebuild when reassigned to the same pixels', async () => {
    const { result, rerender, workers, runner } = await mountVolume();
    rerender(volume('a', 87));
    await waitFor(() => expect(workers[0]?.held).toHaveLength(1));
    rerender(volume('b', 87));
    expect(result.current.texture).toBeNull();
    expect(result.current.isArriving).toBe(true);
    await act(async () => workers[0]!.respond());
    expect(workers[0]!.terminated).toBe(false);
    expect(result.current.texture?.image.data).toHaveLength(24 ** 3);
    expect(result.current.isArriving).toBe(false);
    runner.dispose();
  });

  it('joins a build started while a replacement was waiting for the job table', async () => {
    const { rerender, workers, runner, result } = await mountVolume();
    const state = vi.spyOn(loadWorkerJobs, 'state').mockReturnValueOnce('loading');
    const other = renderHook(useTexture3DState, {
      initialProps: volume('b', 1),
      wrapper: withLoader().wrapper,
    });
    state.mockRestore();
    expect(other.result.current.texture).toBe(result.current.texture);
    other.rerender(volume('c', 87));
    expect(other.result.current.texture).toBeNull();
    rerender(volume('a', 87));
    await waitFor(() => expect(workers[0]?.held).toHaveLength(1));
    expect(other.result.current.isArriving).toBe(true);
    expect(other.result.current.texture).toBeNull();
    await act(async () => workers[0]!.respond());
    expect(other.result.current.texture).toBe(result.current.texture);
    runner.dispose();
  });

  it.each([
    ['id', volume('b', 87, '48')],
    ['declaring file', volume('a', 87, '48', 'res://other.tscn')],
  ] as const)('clears the old volume on a changed %s and ignores a late reply', async (_, next) => {
    const { result, rerender, workers, runner, unmount } = await mountVolume();
    rerender(next);
    await waitFor(() => expect(workers[0]?.held).toHaveLength(1));
    expect(result.current.isArriving).toBe(true);
    expect(result.current.texture).toBeNull();
    const latest = volume('c', 100, '48');
    rerender(latest);
    await waitFor(() => expect(workers[1]?.held).toHaveLength(1));
    expect(workers[0]!.terminated).toBe(true);
    expect(result.current.isArriving).toBe(true);
    expect(result.current.texture).toBeNull();
    await act(async () => workers[1]!.respond());
    const shown = result.current.texture!;
    expect(result.current.isArriving).toBe(false);
    expect(shown.image.data).toHaveLength(48 ** 3);
    await act(async () => workers[0]!.respond());
    expect(result.current.texture).toBe(shown);
    unmount();
    runner.dispose();
    const fresh = await mountWorkerVolume(latest);
    await waitFor(() => expect(fresh.workers[0]?.held).toHaveLength(1));
    expect(fresh.result.current.texture).toBeNull();
    await act(async () => fresh.workers[0]!.respond());
    expect(fresh.result.current.texture).toBeInstanceOf(THREE.Data3DTexture);
    expect(fresh.result.current.isArriving).toBe(false);
    expect(shown.image.data).toEqual(fresh.result.current.texture?.image.data);
    fresh.unmount();
    fresh.runner.dispose();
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
