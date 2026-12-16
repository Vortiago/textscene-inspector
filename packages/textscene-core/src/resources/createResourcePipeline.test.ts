/** createResourcePipeline wires a host ResourceProvider in: FileEventBus, then ResourceLoader, then setProvider. */
import { describe, it, expect, vi } from 'vitest';
import { NOISE_PIXEL_CASES } from './textures/noisetexture2d/pixelCases.testkit';
import { FakeWorker } from '../workers/fakeWorker.testkit';
import { createResourcePipeline } from './createResourcePipeline';
import { ResourceLoader } from './ResourceLoader';
import type { ResourceProvider } from './ResourceProvider';
import { containsInstancedMesh, instancedGlbProvider, loadInstancedGlb } from './formats/glb/testing/loadGlb';

const fakeProvider: ResourceProvider = {
  loadResource: async () => null,
};

describe('createResourcePipeline', () => {
  it('returns the given provider and a ResourceLoader', () => {
    const { provider, loader } = createResourcePipeline(fakeProvider);

    expect(provider).toBe(fakeProvider);
    expect(loader).toBeInstanceOf(ResourceLoader);
  });

  it('loads a scene through the given provider', async () => {
    const loadResource = vi.fn(async () => null);
    const { loader } = createResourcePipeline({ loadResource });

    loader.scenes.request('res://level.tscn');

    await vi.waitFor(() => expect(loadResource).toHaveBeenCalledWith('res://level.tscn', 'PackedScene'));
  });

  it('builds a loader with its processor accessors ready', () => {
    const { loader } = createResourcePipeline(fakeProvider);

    expect(loader.textures).toBeDefined();
    expect(loader.scenes).toBeDefined();
  });

  it('hands gltfExtensions to the loader', async () => {
    const { loader } = createResourcePipeline(instancedGlbProvider(), { gltfExtensions: 'three-loader' });
    expect(containsInstancedMesh(await loadInstancedGlb(loader))).toBe(true);
  });

  it('gives the loader a job runner that starts the host worker on its first job, not before', async () => {
    const [pixelCase] = NOISE_PIXEL_CASES;
    if (!pixelCase) throw new Error('expected a noise pixel case');
    const worker = new FakeWorker();
    const createWorker = vi.fn(() => worker);
    const { loader } = createResourcePipeline(fakeProvider, { createWorker });
    expect(createWorker).not.toHaveBeenCalled();

    const job = loader.jobRunner.run('noise-texture-2d', pixelCase);
    await vi.waitFor(() => expect(worker.held).toHaveLength(1));
    worker.respond();
    await job;
    expect(createWorker).toHaveBeenCalledTimes(1);
  });

  it('runs jobs in-thread when the host gives no worker', async () => {
    const [pixelCase] = NOISE_PIXEL_CASES;
    if (!pixelCase) throw new Error('expected a noise pixel case');
    const { loader } = createResourcePipeline(fakeProvider);

    const { levels } = await loader.jobRunner.run('noise-texture-2d', pixelCase);
    expect(levels[0]?.data.length).toBe(pixelCase.tex.width * pixelCase.tex.height * 4);
  });
});
