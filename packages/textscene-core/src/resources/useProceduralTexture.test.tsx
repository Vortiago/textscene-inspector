import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Component, StrictMode, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { act, render, renderHook } from '@testing-library/react';
import { loadedValue } from './reading/reading.testkit';
import { EditableProvider } from '@textscene/dev-kit';
import { openScene } from '../scene/openScene';
import { useSceneLoader } from '../r3f/sceneResourcePipeline';
import { FakeWorker } from '../workers/fakeWorker.testkit';
import { fakeJobRunner } from '../workers/fakeJobRunner.testkit';
import { WorkerJobRunner } from '../workers/WorkerJobRunner';
import { loadWorkerJobs } from '../workers/loadWorkerJobs';
import { JobRecorder } from '../r3f/frameProfile/jobRecorder';
import { HierarchyProvider } from '../r3f/contexts/HierarchyContext';
import { ResourceLoaderProvider } from './ResourceLoaderContext';
import { createPendingProbe } from './testing/pendingProbe';
import { createFakeResourceLoader, withJobRunner } from './testing/createFakeResourceLoader';
import { resetProceduralTextures, type JobRunner } from './textures/proceduralBuilds';
import { proceduralTexture2D, proceduralTexture3D } from './textures/resolveProceduralTexture';
import { texture2DSourceAt } from './textures/texture2d/texture2DSource.testkit';
import { TEXTURE_3D } from './textures/texture3d/kind';
import * as lazyModule from './useLazyModule';
import { useProceduralTexture, useProceduralTexturePins, type ProceduralSlot } from './useProceduralTexture';
import type { ProceduralTextureLookup } from './textures/proceduralBuilds';

/** The cache exposes no pin counter, so the two entry points are wrapped, calling through. */
const traffic = vi.hoisted(() => ({ pinned: [] as string[], unpinned: [] as string[] }));

vi.mock('./textures/proceduralTextureCache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./textures/proceduralTextureCache')>();
  return {
    ...actual,
    pinProceduralTexture: (key: string) => {
      traffic.pinned.push(key);
      actual.pinProceduralTexture(key);
    },
    unpinProceduralTexture: (key: string) => {
      traffic.unpinned.push(key);
      actual.unpinProceduralTexture(key);
    },
  };
});

/** Two gradients over one Gradient. */
const SCENE = `[sub_resource type="Gradient" id="Gradient_a"]
colors = PackedColorArray(1, 1, 1, 1, 0, 0, 0, 1)

[sub_resource type="GradientTexture2D" id="GradientTexture2D_a"]
gradient = SubResource("Gradient_a")
width = 8
height = 8

[sub_resource type="GradientTexture2D" id="GradientTexture2D_b"]
gradient = SubResource("Gradient_a")
width = 4
height = 4
`;

/** The lookup of the Texture2D `ref` names in tables written as `sceneText`, freshly decoded. */
function lookupOf(ref: string, sceneText = SCENE): ProceduralTextureLookup | null {
  return proceduralTexture2D(texture2DSourceAt(ref, sceneText));
}

function strict({ children }: { children: ReactNode }) {
  return <StrictMode>{children}</StrictMode>;
}

beforeEach(() => {
  traffic.pinned.length = 0;
  traffic.unpinned.length = 0;
  resetProceduralTextures();
});

afterEach(() => {
  resetProceduralTextures();
});

describe('useProceduralTexture', () => {
  it('rasterises the gradient the lookup gives', () => {
    const lookup = lookupOf('SubResource("GradientTexture2D_a")');
    const { result } = renderHook(() => useProceduralTexture(lookup));

    expect(result.current).toMatchObject({ claimed: true });
    expect(result.current.texture).toBeInstanceOf(THREE.DataTexture);
    expect((result.current.texture as THREE.DataTexture).image.width).toBe(8);
  });

  it('pins the texture while mounted and releases it on unmount', () => {
    const lookup = lookupOf('SubResource("GradientTexture2D_a")');
    const key = lookup!.key;
    const { unmount } = renderHook(() => useProceduralTexture(lookup));

    expect(traffic.pinned).toEqual([key]);
    expect(traffic.unpinned).toEqual([]);

    unmount();
    expect(traffic.unpinned).toEqual([key]);
  });

  it('leaves the slot unclaimed and pins nothing with no lookup', () => {
    const { result, unmount } = renderHook(() => useProceduralTexture(null));
    expect(result.current).toEqual({ texture: null, claimed: false, building: false });
    unmount();

    expect(traffic.pinned).toEqual([]);
    expect(traffic.unpinned).toEqual([]);
  });

  it('holds one pin across re-renders of the same lookup', () => {
    const lookup = lookupOf('SubResource("GradientTexture2D_a")');
    const { rerender } = renderHook(() => useProceduralTexture(lookup));

    rerender();
    rerender();

    // Re-pinning per render would cycle the count through zero, flushing
    // disposals a pinned replace deliberately deferred.
    expect(traffic.pinned).toHaveLength(1);
    expect(traffic.unpinned).toEqual([]);
  });

  it('moves the pin when the lookup changes', () => {
    const a = lookupOf('SubResource("GradientTexture2D_a")');
    const b = lookupOf('SubResource("GradientTexture2D_b")');
    const [keyA, keyB] = [a!.key, b!.key];
    const { rerender } = renderHook(
      ({ lookup }: { lookup: ProceduralTextureLookup | null }) => useProceduralTexture(lookup),
      { initialProps: { lookup: a } }
    );

    rerender({ lookup: b });

    expect(traffic.pinned).toEqual([keyA, keyB]);
    expect(traffic.unpinned).toEqual([keyA]);
  });

  it('leaves no pin behind after a StrictMode mount/unmount cycle', () => {
    const lookup = lookupOf('SubResource("GradientTexture2D_a")');
    const { unmount } = renderHook(() => useProceduralTexture(lookup), { wrapper: strict });
    unmount();

    // StrictMode's extra mount doubles the traffic; what matters is that every
    // pin is matched, or the entry outlives its consumer and never evicts.
    expect(traffic.pinned.length).toBeGreaterThan(0);
    expect(traffic.unpinned.sort()).toEqual(traffic.pinned.sort());
  });
});

describe('useProceduralTexturePins', () => {
  it('pins every key while mounted and releases them all on unmount', () => {
    const { unmount } = renderHook(() => useProceduralTexturePins(['s:one', 's:two']));

    expect(traffic.pinned).toEqual(['s:one', 's:two']);

    unmount();
    expect(traffic.unpinned).toEqual(['s:one', 's:two']);
  });

  it('pins nothing for an empty key list', () => {
    const { unmount } = renderHook(() => useProceduralTexturePins([]));
    unmount();

    expect(traffic.pinned).toEqual([]);
    expect(traffic.unpinned).toEqual([]);
  });

  it('ignores a rebuilt array carrying the same keys', () => {
    // Callers assemble this array in a memo whose identity turns over for
    // reasons that have nothing to do with which textures are held.
    const { rerender } = renderHook(({ keys }: { keys: string[] }) => useProceduralTexturePins(keys), {
      initialProps: { keys: ['s:one'] },
    });

    rerender({ keys: ['s:one'] });

    expect(traffic.pinned).toEqual(['s:one']);
    expect(traffic.unpinned).toEqual([]);
  });

  it('re-pins when the key set actually changes', () => {
    const { rerender } = renderHook(({ keys }: { keys: string[] }) => useProceduralTexturePins(keys), {
      initialProps: { keys: ['s:one'] },
    });

    rerender({ keys: ['s:one', 's:two'] });

    expect(traffic.pinned).toEqual(['s:one', 's:one', 's:two']);
    expect(traffic.unpinned).toEqual(['s:one']);
  });
});

/** A 4x4 NoiseTexture2D whose FastNoiseLite seed is its whole content, beside a gradient. */
function noiseScene(seed: number): string {
  return `[sub_resource type="FastNoiseLite" id="FastNoiseLite_a"]
seed = ${seed}
frequency = 0.05

[sub_resource type="NoiseTexture2D" id="NoiseTexture2D_a"]
noise = SubResource("FastNoiseLite_a")
width = 4
height = 4

[sub_resource type="NoiseTexture3D" id="NoiseTexture3D_a"]
noise = SubResource("FastNoiseLite_a")
width = 4
height = 3
depth = 2

${SCENE}`;
}

const NOISE = 'SubResource("NoiseTexture2D_a")';
const GRADIENT = 'SubResource("GradientTexture2D_a")';

/** The noise and the gradient lookups of a scene, each decoded once, as a slot's memo keeps them. */
function lookupsOf(sceneText: string) {
  return [lookupOf(NOISE, sceneText), lookupOf(GRADIENT, sceneText)] as const;
}

/** Lets microtasks, promise callbacks and the resulting renders run. */
async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** A loader whose job runner the test drives, a wrapper that provides it, and the count of its view. */
function withRunner(runner: JobRunner, strictMode = false) {
  const fake = createFakeResourceLoader();
  const loader = withJobRunner(fake, runner);
  const { Probe, pending, work } = createPendingProbe();
  const wrapper = ({ children }: { children: ReactNode }) => {
    const provided = (
      <ResourceLoaderProvider loader={loader}>
        <Probe />
        {children}
      </ResourceLoaderProvider>
    );
    return strictMode ? <StrictMode>{provided}</StrictMode> : provided;
  };
  return { pending, wrapper, textures: () => work().textures };
}

function renderSlots(runner: JobRunner, sceneText: string, strictMode = false) {
  const { pending, wrapper } = withRunner(runner, strictMode);
  const hook = renderHook(
    ({ lookups }: { lookups: ReturnType<typeof lookupsOf> }) => [
      useProceduralTexture(lookups[0]),
      useProceduralTexture(lookups[1]),
    ],
    { initialProps: { lookups: lookupsOf(sceneText) }, wrapper }
  );
  return { ...hook, pending, rerender: (next: string) => hook.rerender({ lookups: lookupsOf(next) }) };
}

/** Slots whose noise showed its first image, then an edit to `seed` that rebuilds it in the worker. */
function renderEdited(runner: JobRunner, seed = 2, strictMode = false) {
  const slots = renderSlots(runner, noiseScene(1), strictMode);
  const first = slots.result.current[0]?.texture;
  slots.rerender(noiseScene(seed));
  return { ...slots, first };
}

describe('useProceduralTexture with a NoiseTexture2D', () => {
  beforeAll(async () => {
    await loadWorkerJobs();
  });

  it('builds the first image on the calling thread, with no job', () => {
    const { runner, runs } = fakeJobRunner();
    const { result } = renderSlots(runner, noiseScene(1));

    expect(result.current[0]).toMatchObject({ claimed: true, building: false });
    expect(result.current[0]?.texture).toBeInstanceOf(THREE.DataTexture);
    expect(runs).toHaveLength(0);
  });

  it('is building while the job table that builds its first image loads', () => {
    const loading = vi.spyOn(lazyModule, 'useLazyModuleState').mockReturnValue('loading');
    const { result } = renderSlots(fakeJobRunner().runner, noiseScene(1));
    loading.mockRestore();

    expect(result.current[0]).toMatchObject({ texture: null, building: true });
  });

  it('builds a first image too large for one frame in the worker, drawing nothing until it lands', async () => {
    const { runner, runs } = fakeJobRunner();
    const large = noiseScene(1).replace('width = 4\nheight = 4', 'width = 512\nheight = 512');
    const { result } = renderSlots(runner, large);
    await flush();

    expect(result.current[0]).toEqual({ texture: null, claimed: true, building: true });
    expect(runs).toHaveLength(1);
  });

  it('builds the first small image immediately when a larger one never landed', async () => {
    const { runner, runs } = fakeJobRunner();
    const large = noiseScene(1).replace('width = 4\nheight = 4', 'width = 512\nheight = 512');
    const { result, rerender } = renderSlots(runner, large);
    await flush();
    expect(result.current[0]?.texture).toBeNull();
    rerender(noiseScene(2));
    expect(result.current[0]?.texture).toBeInstanceOf(THREE.DataTexture);
    await flush();
    expect(runs).toHaveLength(1);
    expect(runs[0]?.signal?.aborted).toBe(true);
  });

  it('keeps the old texture while an edit rebuilds in the worker', async () => {
    const { runner } = fakeJobRunner();
    const { result, first } = renderEdited(runner);
    await flush();

    expect(result.current[0]).toEqual({ texture: first, claimed: true, building: true });
  });

  it.each([true, false])(
    'lets the final holder across providers decide cancellation (survives = %s)',
    async (survives) => {
      const workers: FakeWorker[] = [];
      vi.stubGlobal(
        'Worker',
        class extends FakeWorker {
          constructor() {
            super();
            workers.push(this);
          }
        }
      );
      const mount = () => {
        const provider = new EditableProvider();
        const scene = openScene({
          provider,
          source: '[gd_scene format=3]\n[node name="Root" type="Node2D"]',
        });
        const hook = renderHook(
          ({ seed }) => useProceduralTexture(useMemo(() => lookupOf(NOISE, noiseScene(seed)), [seed])),
          {
            initialProps: { seed: 7 },
            wrapper: function SceneLoader({ children }) {
              return (
                <ResourceLoaderProvider loader={useSceneLoader(scene)}>{children}</ResourceLoaderProvider>
              );
            },
          }
        );
        hook.rerender({ seed: 8 });
        return { ...hook, provider, scene };
      };
      const left = mount();
      const right = mount();
      try {
        const previous = right.result.current.texture;
        expect(previous).toBeInstanceOf(THREE.DataTexture);
        await vi.waitFor(() => expect(workers[0]?.held).toHaveLength(1));
        expect(workers).toHaveLength(1);
        left.unmount();
        left.scene.dispose();
        if (!survives) right.unmount();
        await flush();
        expect(left.provider.watcherCount()).toBe(0);
        expect(right.provider.watcherCount()).toBe(Number(survives));
        expect(workers[0]!.terminated).toBe(!survives);
        if (survives) {
          expect(right.result.current).toMatchObject({ building: true, texture: previous });
          await act(async () => workers[0]!.respond());
          expect(right.result.current.building).toBe(false);
          const fresh = lookupOf(NOISE, noiseScene(8));
          expect(fresh?.status === 'ready' && fresh.texture).toBe(right.result.current.texture);
          expect(right.result.current.texture).not.toBe(previous);
        }
      } finally {
        left.unmount();
        right.unmount();
        left.scene.dispose();
        right.scene.dispose();
        vi.unstubAllGlobals();
      }
      expect(workers[0]!.terminated).toBe(true);
    }
  );

  it('counts a pending rebuild as a pending load of its view', async () => {
    const { runner } = fakeJobRunner();
    const { pending } = renderEdited(runner);
    await flush();

    expect(pending()).toBe(1);
  });

  it('shows the rebuilt texture once it lands, stops counting it and unpins the old one', async () => {
    const { runner, runs } = fakeJobRunner();
    const pinnedBefore = () => traffic.pinned.find((key) => key.startsWith('NoiseTexture2D:'));
    const { result, pending, first } = renderEdited(runner);
    await flush();
    runs[0]?.complete();
    await flush();

    expect(result.current[0]?.texture).toBeInstanceOf(THREE.DataTexture);
    expect(result.current[0]?.texture).not.toBe(first);
    expect(pending()).toBe(0);
    expect(traffic.unpinned).toContain(pinnedBefore());
  });

  it('keeps the texture work counted until the commit that shows the rebuilt texture', async () => {
    const { runner, runs } = fakeJobRunner();
    const { wrapper, textures } = withRunner(runner);
    // Marked at commit, in a layout effect: `result.current` updates later, in a passive effect.
    let shown: THREE.Texture | null | undefined;
    const hook = renderHook(
      ({ lookup }: { lookup: ProceduralTextureLookup | null }) => {
        const slot = useProceduralTexture(lookup);
        useLayoutEffect(() => {
          shown = slot.texture;
        });
        return slot;
      },
      { initialProps: { lookup: lookupOf(NOISE, noiseScene(1)) }, wrapper }
    );
    const first = shown;
    hook.rerender({ lookup: lookupOf(NOISE, noiseScene(2)) });
    await flush();
    const countsBeforeShown: number[] = [];
    const unsubscribe = textures().subscribe(() => {
      if (shown === first) countsBeforeShown.push(textures().pending());
    });
    runs[0]?.complete();
    await flush();
    unsubscribe();

    expect(shown).not.toBe(first);
    expect(countsBeforeShown).not.toContain(0);
    expect(textures().pending()).toBe(0);
  });

  it('reuses the texture across a new decode that leaves the noise unchanged', () => {
    const { runner, runs } = fakeJobRunner();
    const { result, first } = renderEdited(runner, 1);

    expect(result.current[0]).toEqual({ texture: first, claimed: true, building: false });
    expect(runs).toHaveLength(0);
  });

  it.each([false, true])(
    'keeps a first image pinned through a competing rebuild and another edit (mipmaps = %s)',
    async (mipmaps) => {
      const { runner, runs } = fakeJobRunner();
      const scene = (seed: number) =>
        noiseScene(seed).replace('width = 4', `generate_mipmaps = ${mipmaps}\nwidth = 4`);
      const a = renderSlots(runner, scene(1));
      a.rerender(scene(2));
      const b = renderSlots(runner, scene(2));
      const first = b.result.current[0]!.texture!;
      const dispose = vi.spyOn(first, 'dispose');
      runs[0]!.complete();
      await flush();
      const second = a.result.current[0]!.texture;
      expect(second).not.toBe(first);
      a.unmount();
      b.rerender(scene(2));
      expect(b.result.current[0]!.texture).toBe(first);
      b.rerender(scene(3));
      expect(b.result.current[0]!.texture).toBe(first);
      expect(dispose).not.toHaveBeenCalled();
      b.rerender(scene(2));
      await flush();
      expect(runs[1]!.signal?.aborted).toBe(true);
      expect(b.result.current[0]!.texture).toBe(first);
      expect(dispose).not.toHaveBeenCalled();
      b.unmount();
      expect(dispose).toHaveBeenCalledOnce();
      expect(runs).toHaveLength(2);
    }
  );

  it('cancels a rebuild that a later edit supersedes, and never shows its result', async () => {
    const { runner, runs } = fakeJobRunner();
    const { result, rerender } = renderEdited(runner);
    await flush();
    rerender(noiseScene(3));
    await flush();

    expect(runs[0]?.signal?.aborted).toBe(true);
    runs[1]?.complete();
    await flush();
    const shown = result.current[0]?.texture;
    runs[0]?.complete();
    await flush();
    expect(result.current[0]?.texture).toBe(shown);
  });

  it('starts one rebuild under StrictMode, and keeps it running', async () => {
    const { runner, runs } = fakeJobRunner();
    renderEdited(runner, 2, true);
    await flush();

    expect(runs).toHaveLength(1);
    expect(runs[0]?.signal?.aborted).toBe(false);
  });

  it('cancels the rebuild and releases every pin on unmount', async () => {
    const { runner, runs } = fakeJobRunner();
    const { unmount } = renderEdited(runner);
    await flush();
    unmount();
    await flush();

    expect(runs[0]?.signal?.aborted).toBe(true);
    expect([...traffic.unpinned].sort()).toEqual([...traffic.pinned].sort());
  });

  it('draws nothing for a rebuild that cannot allocate, and does not retry it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runner, runs } = fakeJobRunner();
    const { result } = renderEdited(runner);
    await flush();
    runs[0]?.reject(new RangeError('Array buffer allocation failed'));
    await flush();

    expect(result.current[0]).toEqual({ texture: null, claimed: true, building: false });
    expect(runs).toHaveLength(1);
    warn.mockRestore();
  });

  it('hands any other rebuild failure to the error boundary', async () => {
    const { runner, runs } = fakeJobRunner();
    const { wrapper } = withRunner(runner);
    const caught: unknown[] = [];
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    function Consumer({ seed }: { seed: number }): null {
      useProceduralTexture(useMemo(() => lookupOf(NOISE, noiseScene(seed)), [seed]));
      return null;
    }
    const view = (seed: number) => (
      <Catch onError={(e) => caught.push(e)}>
        <Consumer seed={seed} />
      </Catch>
    );
    const { rerender } = render(view(1), { wrapper });
    rerender(view(2));
    await flush();
    runs[0]?.reject(new TypeError('bad noise input'));
    await flush();

    expect(caught[0]).toBeInstanceOf(TypeError);
    error.mockRestore();
  });

  it('builds in-thread outside a loader provider', async () => {
    const lookup = lookupOf(NOISE, noiseScene(1));
    const { result } = renderHook(() => [useProceduralTexture(lookup)]);
    await flush();

    const [slot] = result.current as ProceduralSlot[];
    expect(slot?.texture).toBeInstanceOf(THREE.DataTexture);
  });
});

describe('released procedural textures during recording', () => {
  beforeAll(async () => {
    await loadWorkerJobs();
  });

  it.each(['neither', 'older', 'newer'])(
    'hands each pending revision to its own slot when %s leaves before submission',
    async (leaving) => {
      let revision = 1;
      let now = 3;
      const recorder = new JobRecorder(() => revision, {
        now: () => now,
        timeOrigin: performance.timeOrigin,
      });
      const jobs = recorder.view();
      const value = { sceneGraph: null, panelId: 'shared', jobs };
      const worker = new FakeWorker();
      const { wrapper: Loader } = withRunner(new WorkerJobRunner({ createWorker: () => worker }), true);
      const mount = () => {
        const pending = lookupOf(NOISE, noiseScene(2));
        if (pending?.status !== 'pending') throw new Error('expected a pending image');
        const lookup = { ...pending, buildNow: null };
        return renderHook(() => useProceduralTexture(lookup), {
          wrapper: ({ children }) => (
            <Loader>
              <HierarchyProvider value={value}>{children}</HierarchyProvider>
            </Loader>
          ),
        });
      };
      const older = mount();
      revision++;
      now = 5;
      const newer = mount();
      await flush();
      expect(worker.held).toHaveLength(1);
      now = 10;
      worker.respond();
      await flush();
      const texture = older.result.current.texture as THREE.DataTexture;
      expect(newer.result.current.texture).toBe(texture);
      revision++;
      older.rerender();
      newer.rerender();
      await flush();
      expect(recorder.snapshot().jobs[0]!.deliveries).toMatchObject([
        { requestedMs: 3, revision: 1, deliveredMs: 10, staleMs: null },
        { requestedMs: 5, revision: 2, deliveredMs: 10, staleMs: null },
      ]);
      now = 11;
      if (leaving === 'older') older.unmount();
      if (leaving === 'newer') newer.unmount();
      await flush();
      const owner = jobs.upload(texture.image.data!.buffer, 4, 12, 13)!;
      expect(owner.revision).toBe(leaving === 'older' ? 2 : 1);
      jobs.begin(9);
      jobs.sample(owner);
      now = 15;
      jobs.drawn(revision);
      if (leaving !== 'older') older.unmount();
      if (leaving !== 'newer') newer.unmount();
      await flush();
      const report = recorder.snapshot(true);
      expect(report.summary).toMatchObject({
        jobs: 1,
        attempts: 1,
        stale: leaving === 'neither' ? 0 : 1,
        discarded: 0,
        uploads: 1,
        uploadBytes: 4,
      });
      expect(report.jobs[0]!.deliveries).toMatchObject([
        { staleMs: leaving === 'older' ? 11 : null, frameMs: leaving === 'older' ? null : 15 },
        { staleMs: leaving === 'newer' ? 11 : null, frameMs: leaving === 'newer' ? null : 15 },
      ]);
      expect(report.uploads).toMatchObject([{ delivery: owner.index, revision: owner.revision }]);
    }
  );

  it('keeps a partially submitted image live until its last holder leaves before a draw', async () => {
    const recorder = new JobRecorder(() => 5);
    const jobs = recorder.view();
    const value = { sceneGraph: null, panelId: 'edit', jobs };
    const mount = () => {
      const lookup = lookupOf(NOISE, noiseScene(1));
      return renderHook(() => useProceduralTexture(lookup), {
        wrapper: ({ children }) => <HierarchyProvider value={value}>{children}</HierarchyProvider>,
      });
    };
    const left = mount();
    const right = mount();
    const texture = left.result.current.texture as THREE.DataTexture;
    expect(right.result.current.texture).toBe(texture);
    const now = performance.now();
    const use = jobs.upload(texture.image.data!.buffer, 4, now, now)!;
    expect(use.uploads).toBe(1);
    left.unmount();
    await flush();
    expect(recorder.snapshot().summary).toMatchObject({ jobs: 1, discarded: 0, stale: 0 });
    right.unmount();
    await flush();
    expect(recorder.snapshot().summary).toMatchObject({ jobs: 1, discarded: 1, stale: 1 });
    expect(use.staleMs).toBeGreaterThanOrEqual(now);
    expect(use.firstFrame).toBeNull();
  });

  it('marks a superseded volume before any upload, while keeping the next image live', async () => {
    const recorder = new JobRecorder(() => 2);
    const value = { sceneGraph: null, panelId: 'edit', jobs: recorder.view() };
    const volume = (seed: number) =>
      proceduralTexture3D(loadedValue(TEXTURE_3D, 'SubResource("NoiseTexture3D_a")', noiseScene(seed)));
    const hook = renderHook(({ lookup }) => useProceduralTexture(lookup), {
      initialProps: { lookup: volume(1) },
      wrapper: ({ children }) => <HierarchyProvider value={value}>{children}</HierarchyProvider>,
    });
    const first = hook.result.current.texture;
    hook.rerender({ lookup: volume(2) });
    expect(hook.result.current.texture).toBe(first);
    expect(recorder.snapshot().summary.discarded).toBe(0);
    await flush();
    expect(hook.result.current.texture).not.toBe(first);
    expect(recorder.snapshot().summary).toMatchObject({ jobs: 2, discarded: 1, stale: 1, uploads: 0 });
    expect(recorder.snapshot().jobs[0]!.deliveries[0]).toMatchObject({
      deliveredMs: expect.any(Number),
      staleMs: expect.any(Number),
      firstFrame: null,
    });
  });
});

describe('useProceduralTexture with a NoiseTexture3D', () => {
  it('builds the volume', async () => {
    const lookup = proceduralTexture3D(
      loadedValue(TEXTURE_3D, 'SubResource("NoiseTexture3D_a")', noiseScene(1))
    );
    const { result } = renderHook(() => useProceduralTexture(lookup));
    await flush();

    expect(result.current.texture).toBeInstanceOf(THREE.Data3DTexture);
  });
});

class Catch extends Component<
  { onError: (error: unknown) => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(error: unknown): void {
    this.props.onError(error);
  }
  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
