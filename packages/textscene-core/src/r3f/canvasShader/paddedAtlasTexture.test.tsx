import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as imagePixels from '../../resources/formats/image/imagePixels';
import { imageSize } from '../../resources/formats/image/imagePixels';
import { texture2DPlaceholder } from '../../resources/textures/texture2DPlaceholder';
import {
  frame,
  setup as animatedTexture,
} from '../../resources/textures/animatedtexture/animatedTexture.testkit';
import { decodeAtlasTexture } from '../../resources/textures/atlastexture/decode';
import { resolveAtlasTexture } from '../../resources/textures/atlastexture/resolveAtlasTexture';
import { defaultTileData, type AtlasSourceModel, type AtlasTileModel } from '../../resources/tileset/types';
import { createPendingProbe } from '../../resources/testing/pendingProbe';
import { tileTextureAt } from '../../resources/tileset/testing/tileTexture';
import { referenceIn } from '../../resources/reading/scopedReference.testkit';
import { parseTresFile, type ParsedResource } from '../../parser/parsedResource';
import { useTexture2D } from '../../resources/useTexture2D';
import { resetProceduralTextures } from '../../resources/textures/proceduralBuilds';
import { ResourceLoader } from '../../resources/ResourceLoader';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { FakeWorker } from '../../workers/fakeWorker.testkit';
import { loadWorkerJobs } from '../../workers/loadWorkerJobs';
import { inThreadJobRunner } from '../../workers/resourceJobs';
import { topDownTexture } from '../../resources/textures/topDownTexture';
import { ErrorBoundary } from '@textscene/utils/ErrorBoundary';
import { useRuntimeAtlasTexture, type RuntimeAtlas } from './paddedAtlasTexture';
import { useAtlasDrawOfImage, useAtlasOfImage } from './paddedAtlasTexture.testkit';
import { JobRecorder, type JobView } from '../frameProfile/jobRecorder';
import { jobScene, noiseSheet } from '../frameProfile/jobRecorder.testkit';
import { HierarchyProvider } from '../contexts/HierarchyContext';

const SOURCE: AtlasSourceModel = {
  texture: null,
  margins: { x: 0, y: 0 },
  separation: { x: 0, y: 0 },
  textureRegionSize: { x: 2, y: 2 },
  usesTexturePadding: true,
  tiles: new Map([['0:0', { sizeInAtlas: { x: 1, y: 1 }, animation: null, alternatives: new Map() }]]),
};

function textureOf(): THREE.DataTexture {
  return new THREE.DataTexture(new Uint8Array(2 * 2 * 4).fill(255), 2, 2);
}

const slotOf = (texture: THREE.Texture) => ({ texture });

function mountRecorded(jobs: JobView, texture: THREE.Texture) {
  const value = { sceneGraph: null, panelId: 'atlas', jobs };
  return renderHook((source: THREE.Texture) => useAtlasOfImage(slotOf(source), SOURCE), {
    initialProps: texture,
    wrapper: ({ children }) => <HierarchyProvider value={value}>{children}</HierarchyProvider>,
  });
}

function submit(jobs: JobView, texture: THREE.Texture) {
  const data = (texture as THREE.DataTexture).image.data!;
  const now = performance.now();
  return jobs.upload(data.buffer, data.byteLength, now, now)!;
}

/** The release disposes in a microtask, so a test waits one out. */
const flushMicrotasks = () => Promise.resolve();

async function builtCopy(texture: THREE.Texture, source = SOURCE) {
  const hook = renderHook(() => useAtlasOfImage(slotOf(texture), source));
  await waitFor(() => expect(hook.result.current).not.toBe('building'));
  return hook;
}

/** The texture a built hook gives, which a test that expects one reads. */
function textureIn(result: { current: RuntimeAtlas }): THREE.Texture {
  if (!(result.current instanceof THREE.Texture))
    throw new Error(`expected a texture, got ${result.current}`);
  return result.current;
}

afterEach(() => {
  vi.restoreAllMocks();
});

function noiseAtlas(
  seed: number,
  file = 'res://room.tscn',
  id = 'tiles',
  width = 4,
  height = 4
): AtlasSourceModel {
  const texture = tileTextureAt(`SubResource("${id}")`, [
    { id: 'field', sourceFile: file, type: 'FastNoiseLite', data: { seed: String(seed), fractal_type: '0' } },
    {
      id,
      sourceFile: file,
      type: 'NoiseTexture2D',
      data: {
        noise: 'SubResource("field")',
        width: String(width),
        height: String(height),
        generate_mipmaps: 'false',
      },
    },
  ]);
  return { ...SOURCE, texture };
}

function wrapped(source: AtlasSourceModel, id: string, region?: string): AtlasSourceModel {
  const { ref, resources } = source.texture!;
  const texture = referenceIn(`SubResource("${id}")`, resources.externalResources, [
    ...resources.internalResources,
    region
      ? { id, type: 'AtlasTexture', data: { atlas: ref!, region } }
      : { id, type: 'CanvasTexture', data: { diffuse_texture: ref! } },
  ]);
  return { ...source, texture };
}

const canvas = (source: AtlasSourceModel) => wrapped(source, 'canvas');
const region = (source: AtlasSourceModel, x = 0) => wrapped(source, 'region', `Rect2(${x},0,4,4)`);
const chain = (source: AtlasSourceModel) => canvas(region(wrapped(source, 'sheet')));
const largeSheet = (seed: number, file?: string, id?: string) => noiseAtlas(seed, file, id, 384, 384);

describe('a procedural tile atlas during live edits', () => {
  afterEach(resetProceduralTextures);

  it.each([
    ['opening', 'noise', ['noise-texture-2d', 'padded-atlas']],
    ['noise', 'noise', ['padded-atlas']],
    ['opening', 'padding', ['padded-atlas']],
    ['padding', 'padding', []],
    ['opening', 'cache', []],
  ] as const)('records the second scene from %s when it joins during %s', async (start, join, kinds) => {
    const first = jobScene();
    const second = jobScene();
    const worker = new FakeWorker();
    const respond = async (job: string) => {
      await vi.waitFor(() => expect(worker.held[0]).toMatchObject({ job }));
      await act(async () => worker.respond());
    };
    const mount = (scene: typeof first.scene, jobs?: JobView) => {
      const loader = new ResourceLoader(undefined, { createWorker: () => worker });
      const source = noiseAtlas(159, scene.rootScenePath, 'tiles', 384, 384);
      source.textureRegionSize = { x: 192, y: 192 };
      const value = { sceneGraph: null, panelId: 'tiles', jobs, scene };
      return renderHook(() => useAtlasOfImage(useTexture2D(source.texture), source), {
        wrapper: ({ children }) => (
          <ResourceLoaderProvider loader={loader}>
            <HierarchyProvider value={value}>{children}</HierarchyProvider>
          </ResourceLoaderProvider>
        ),
      });
    };
    if (start === 'opening') await second.scene.recordJobs();
    const left = mount(first.scene);
    await vi.waitFor(() => expect(worker.held[0]).toMatchObject({ job: 'noise-texture-2d' }));
    if (start === 'noise') await second.scene.recordJobs();
    if (join !== 'noise') {
      await respond('noise-texture-2d');
      await vi.waitFor(() => expect(worker.held[0]).toMatchObject({ job: 'padded-atlas' }));
      if (start === 'padding') await second.scene.recordJobs();
      if (join === 'cache') await respond('padded-atlas');
    }
    expect(second.scene.jobs()?.jobs).toEqual([]);
    const view = second.view();
    const right = mount(second.scene, view);
    if (join === 'noise') await respond('noise-texture-2d');
    if (join !== 'cache') await respond('padded-atlas');
    await waitFor(() => expect(right.result.current).toBeInstanceOf(THREE.DataTexture));
    expect(right.result.current).toBe(left.result.current);
    const owner = submit(view, textureIn(right.result));
    if (!kinds.length) expect(owner).toBeNull();
    else {
      expect(owner).toBeTruthy();
      view.begin(3);
      view.sample(owner);
      view.drawn(second.scene.revision());
    }
    expect(first.scene.jobs()).toBeNull();
    const report = second.scene.jobs(true)!;
    expect(report.jobs.map((job) => job.kind)).toEqual(kinds);
    expect(report.overflow).toBe(0);
    for (const job of report.jobs) {
      expect(job.deliveries).toMatchObject([
        { view: view.id, firstFrame: 3, uploads: job.kind === 'padded-atlas' ? 1 : 0 },
      ]);
    }
    if (kinds.length === 2) expect(report.jobs[0]!.deliveries[0]!.frameJob).toBe(report.jobs[1]!.id);
    left.unmount();
    right.unmount();
  });

  async function openAtlas(
    initialProps = noiseAtlas(1),
    initialNoise: 'sync' | 'worker' = 'sync',
    files?: Record<string, ParsedResource>
  ) {
    await loadWorkerJobs();
    let worker: FakeWorker;
    const loader = new ResourceLoader(undefined, { createWorker: () => (worker = new FakeWorker()) });
    if (files) {
      vi.spyOn(loader.resources, 'getCached').mockImplementation((path) => files[path] ?? null);
      vi.spyOn(loader.loadOutcomes, 'getCached').mockReturnValue(null);
    }
    let revision = 1;
    const recorder = new JobRecorder(() => revision);
    const value = { sceneGraph: null, panelId: 'tiles', jobs: recorder.view() };
    const { Probe, work } = createPendingProbe();
    const hook = renderHook((source) => useAtlasOfImage(useTexture2D(source.texture), source), {
      initialProps,
      wrapper: ({ children }) => (
        <ResourceLoaderProvider loader={loader}>
          <HierarchyProvider value={value}>
            <Probe />
            {children}
          </HierarchyProvider>
        </ResourceLoaderProvider>
      ),
    });
    const waiting = (job: string) =>
      vi.waitFor(() => {
        expect(worker?.terminated).toBe(false);
        expect(worker.held[0]).toMatchObject({ job });
        return worker;
      });
    const respond = async (from = worker) => act(async () => from.respond());
    if (initialNoise === 'worker') {
      await waiting('noise-texture-2d');
      await respond();
    }
    await waiting('padded-atlas');
    await respond();
    const first = textureIn(hook.result) as THREE.DataTexture;
    const edit = (source: AtlasSourceModel) => {
      revision++;
      hook.rerender(source);
    };
    return {
      ...hook,
      first,
      edit,
      waiting,
      respond,
      recorder,
      view: value.jobs,
      pending: () => work().textures.pending(),
    };
  }

  it.each([
    ['CanvasTexture', canvas],
    ['AtlasTexture', region],
    ['CanvasTexture over AtlasTexture over CanvasTexture', chain],
  ] as const)('keeps the completed %s until the replacement has padding', async (_, wrap) => {
    const { first, result, edit, waiting, respond, recorder, view } = await openAtlas(wrap(noiseAtlas(20)));
    const pads = () => recorder.snapshot().jobs.filter((job) => job.kind === 'padded-atlas');
    edit(wrap(noiseAtlas(20)));
    await act(async () => new Promise<void>((resolve) => setTimeout(resolve)));
    expect(result.current).toBe(first);
    expect(pads()).toHaveLength(1);
    view.begin(1);
    view.sample(submit(view, first));
    view.drawn(2);
    edit(wrap(noiseAtlas(21)));
    await waiting('noise-texture-2d');
    await act(async () => new Promise<void>((resolve) => setTimeout(resolve)));
    expect(result.current).toBe(first);
    expect(pads()).toHaveLength(1);
    await respond();
    await waiting('padded-atlas');
    expect(result.current).toBe(first);
    await respond();
    const latest = textureIn(result) as THREE.DataTexture;
    expect(latest.image.data).not.toEqual(first.image.data);
    expect(pads()).toHaveLength(2);
    view.begin(2);
    view.sample(submit(view, latest));
    view.drawn(3);
    const { jobs } = recorder.snapshot();
    for (const [i, revision] of [1, 3].entries()) {
      const frame = { revision, firstFrame: i + 1, frameRevision: i + 2 };
      const pad = jobs[2 * i + 1]!;
      expect(pad.deliveries).toMatchObject([{ ...frame, uploads: 1 }]);
      expect(jobs[2 * i]!.deliveries).toMatchObject([
        { ...frame, frameSource: 'padded-atlas', frameJob: pad.id, uploads: 0 },
      ]);
    }
  });

  it.each([
    ['resource', largeSheet(20), largeSheet(21, 'res://room.tscn', 'another')],
    ['file', largeSheet(20), largeSheet(21, 'res://garden.tscn')],
    ['diffuse reference', canvas(largeSheet(20)), canvas(largeSheet(21, 'res://room.tscn', 'other'))],
    ['inner file', chain(largeSheet(20)), chain(largeSheet(21, 'res://garden.tscn'))],
    ['atlas region', region(largeSheet(20)), region(largeSheet(21), 1)],
  ] as const)('drops the previous tiles when the %s changes', async (_, original, next) => {
    const { result, edit, waiting, respond, first } = await openAtlas(original, 'worker');
    edit(next);
    await waiting('noise-texture-2d');
    expect(result.current).toBe('building');
    await respond();
    await waiting('padded-atlas');
    expect(result.current).toBe('building');
    await respond();
    expect(textureIn(result)).toBeInstanceOf(THREE.DataTexture);
    expect(imageSize(textureIn(result).image)).toEqual(imageSize(first.image));
  });

  it('distinguishes two .tres sheets at the same ExtResource literal', async () => {
    const sheet = (path: string) =>
      region({
        ...SOURCE,
        texture: referenceIn('ExtResource("tex")', [{ id: 'tex', type: 'Texture2D', path }], []),
      });
    const noise = (seed: number) =>
      parseTresFile(`[gd_resource type="NoiseTexture2D" format=3]
[sub_resource type="FastNoiseLite" id="field"]
seed = ${seed}
fractal_type = 0
[resource]
noise = SubResource("field")
width = 384
height = 384
generate_mipmaps = false
`);
    const { result, edit, waiting, respond } = await openAtlas(sheet('res://first.tres'), 'worker', {
      'res://first.tres': noise(20),
      'res://second.tres': noise(21),
    });
    edit(sheet('res://second.tres'));
    await waiting('noise-texture-2d');
    expect(result.current).toBe('building');
    await respond();
    await waiting('padded-atlas');
    expect(result.current).toBe('building');
    await respond();
    expect(textureIn(result)).toBeInstanceOf(THREE.DataTexture);
    expect(imageSize(textureIn(result).image)).toEqual({ width: 8, height: 8 });
  });

  it('keeps the wrapped image on a cached revert, then releases it when the sheet disappears', async () => {
    const { first, result, edit, waiting, respond } = await openAtlas(chain(noiseAtlas(20)));
    edit(chain(noiseAtlas(21)));
    await waiting('noise-texture-2d');
    await respond();
    await waiting('padded-atlas');
    await respond();
    const latest = textureIn(result);
    expect(latest).not.toBe(first);
    edit(chain(noiseAtlas(20)));
    const pending = await waiting('padded-atlas');
    expect(result.current).toBe(latest);
    const dispose = vi.spyOn(latest, 'dispose');
    edit(chain({ ...SOURCE, texture: tileTextureAt('SubResource("tiles")') }));
    await act(flushMicrotasks);
    expect(result.current).toBe('building');
    expect(dispose).toHaveBeenCalledOnce();
    expect(pending.terminated).toBe(true);
  });

  it.each([noiseAtlas, (seed: number) => chain(noiseAtlas(seed))])(
    'credits the hidden sheet first revealed during padding %#',
    async (atlas) => {
      const { result, first, edit, waiting, respond, recorder, view, pending } = await openAtlas(atlas(1));
      const old = submit(view, first);
      const requested = recorder.snapshot().jobs.map((job) => job.deliveries[0]!.requestedMs);
      const dispose = vi.spyOn(first, 'dispose');
      edit(atlas(2));
      await waiting('noise-texture-2d');
      expect(result.current).toBe(first);
      await respond();
      await waiting('padded-atlas');
      expect(result.current).toBe(first);
      expect(dispose).not.toHaveBeenCalled();
      expect(pending()).toBeGreaterThan(0);
      edit(atlas(2));
      await flushMicrotasks();
      view.begin(1);
      view.sample(old);
      view.drawn(3);
      const hidden = recorder.snapshot();
      expect(hidden.summary).toMatchObject({ discarded: 0, uploads: 1 });
      expect(hidden.jobs.map((job) => job.deliveries)).toMatchObject([
        [
          {
            revision: 1,
            requestedMs: requested[0],
            firstFrame: 1,
            frameRevision: 3,
            frameSource: 'padded-atlas',
            frameJob: hidden.jobs[1]!.id,
            uploads: 0,
          },
        ],
        [{ revision: 1, requestedMs: requested[1], firstFrame: 1, frameRevision: 3, uploads: 1 }],
        [{ firstFrame: null }],
        [
          { revision: 2, firstFrame: null, staleMs: expect.any(Number) },
          { revision: 3, firstFrame: null, staleMs: null },
        ],
      ]);
      expect(hidden.jobs.at(-1)!.deliveries.every((delivery) => delivery.deliveredMs === null)).toBe(true);
      await respond();
      const latest = textureIn(result) as THREE.DataTexture;
      expect(latest.image.data).not.toEqual(first.image.data);
      expect(dispose).toHaveBeenCalledTimes(1);
      expect(pending()).toBe(0);
      view.begin(2);
      view.sample(submit(view, latest));
      view.drawn(3);
      expect(recorder.snapshot().jobs.map((job) => job.deliveries.at(-1)?.firstFrame)).toEqual([1, 1, 2, 2]);
    }
  );

  it('discards the hidden pair only once the layer leaves during padding', async () => {
    const { first, edit, waiting, respond, recorder, view, unmount } = await openAtlas();
    submit(view, first);
    edit(noiseAtlas(2));
    await waiting('noise-texture-2d');
    await respond();
    await waiting('padded-atlas');
    expect(recorder.snapshot().summary.discarded).toBe(0);
    unmount();
    await flushMicrotasks();
    const { jobs, summary } = recorder.snapshot();
    expect(summary).toMatchObject({ discarded: 4, cancelled: 1, uploads: 1 });
    expect(jobs.every((job) => job.deliveries[0]!.firstFrame === null)).toBe(true);
  });

  it.each(['wider', 'higher', 'added', 'moved', 'same'])(
    'checks %s cells once while noise and padding are pending',
    async (change) => {
      const { first, result, edit, waiting, respond, recorder, view } = await openAtlas();
      const old = submit(view, first);
      const source = structuredClone(SOURCE);
      const tile = source.tiles.get('0:0')!;
      if (change === 'moved') source.tiles.delete('0:0');
      if (change === 'added' || change === 'moved') source.tiles.set('1:0', tile);
      if (change === 'wider') tile.sizeInAtlas.x = 2;
      if (change === 'higher') tile.sizeInAtlas.y = 2;
      const next = { ...noiseAtlas(2), tiles: source.tiles };
      const entries = vi.spyOn(next.tiles, 'entries');
      const expected = change === 'same' ? first : 'building';
      edit(next);
      await waiting('noise-texture-2d');
      expect(result.current).toBe(expected);
      await respond();
      await waiting('padded-atlas');
      for (let i = 0; i < 5; i++) edit(next);
      expect(result.current).toBe(expected);
      expect(entries.mock.calls.length).toBeLessThanOrEqual(1);
      if (change === 'same') {
        view.begin(1);
        view.sample(old);
        view.drawn(7);
      }
      await respond();
      const latest = textureIn(result);
      expect(latest).not.toBe(first);
      view.begin(2);
      view.sample(submit(view, latest));
      view.drawn(7);
      const frame = change === 'same' ? 1 : null;
      expect(recorder.snapshot().jobs.map((job) => job.deliveries[0]!.firstFrame)).toEqual([
        frame,
        frame,
        2,
        2,
      ]);
    }
  );

  it('keeps the completed image when another save supersedes the pending padding', async () => {
    const { result, first, edit, waiting, respond, unmount } = await openAtlas();
    edit(noiseAtlas(2));
    await waiting('noise-texture-2d');
    await respond();
    await waiting('padded-atlas');
    edit(noiseAtlas(3));
    await waiting('noise-texture-2d');
    expect(result.current).toBe(first);
    await respond();
    const latest = await waiting('padded-atlas');
    expect(result.current).toBe(first);
    const dispose = vi.spyOn(first, 'dispose');
    unmount();
    await flushMicrotasks();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(latest.terminated).toBe(true);
  });

  it('holds across cached reverts and ignores a cancelled reply while its replacement is pending', async () => {
    const { result, first, edit, waiting, respond, recorder } = await openAtlas();
    edit(noiseAtlas(2));
    await waiting('noise-texture-2d');
    await respond();
    const old = await waiting('padded-atlas');
    edit(noiseAtlas(1));
    await act(flushMicrotasks);
    expect(old.terminated).toBe(true);
    expect(result.current).toBe(first);

    edit(noiseAtlas(2));
    await waiting('padded-atlas');
    await respond(old);
    expect(recorder.snapshot().jobs.at(-2)).toMatchObject({ outcome: 'cancelled', staleReplies: 1 });
    expect(result.current).toBe(first);
    await respond();
    const latest = textureIn(result);
    expect(latest).not.toBe(first);

    edit(noiseAtlas(1));
    await waiting('padded-atlas');
    expect(result.current).toBe(latest);
    await respond();
    expect((textureIn(result) as THREE.DataTexture).image.data).toEqual(first.image.data);
  });

  it.each([
    ['resource', noiseAtlas(2, 'res://room.tscn', 'another')],
    ['file', noiseAtlas(2, 'res://garden.tscn')],
  ] as const)(
    'builds a small replacement %s immediately but waits for its own padding',
    async (_, source) => {
      const { result, edit, waiting, respond, recorder, first } = await openAtlas();
      edit(source);
      expect(result.current).toBe('building');
      expect(recorder.snapshot().jobs.at(-1)).toMatchObject({
        kind: 'noise-texture-2d',
        attempts: [{ path: 'sync', outcome: 'success' }],
      });
      await waiting('padded-atlas');
      expect(result.current).toBe('building');
      await respond();
      const latest = textureIn(result) as THREE.DataTexture;
      expect(latest).toBeInstanceOf(THREE.DataTexture);
      expect(imageSize(latest.image)).toEqual({ width: 8, height: 8 });
      expect(latest.image.data).not.toEqual(first.image.data);
    }
  );

  it.each([
    ['image size', noiseAtlas(2, 'res://room.tscn', 'tiles', 5)],
    ['grid', { ...noiseAtlas(2), margins: { x: 1, y: 0 } }],
  ] as const)('does not bridge a change of %s', async (_, source) => {
    const { result, edit, waiting, respond } = await openAtlas();
    edit(source);
    await waiting('noise-texture-2d');
    await respond();
    await waiting('padded-atlas');
    expect(result.current).toBe('building');
    await respond();
    expect(result.current).toBeInstanceOf(THREE.DataTexture);
  });
});

describe('useRuntimeAtlasTexture', () => {
  it('pads the selected AnimatedTexture image once across tile runs and player updates', async () => {
    const { players, player, gl } = animatedTexture();
    const first = frame(128, 4);
    const second = frame(255, 4);
    player.setImage(0, first);
    player.setImage(1, second);
    const release = players.retain(player, { drawBase: false });
    const slot = { texture: player.proxy, animated: player };
    const animation = { columns: 0, separation: { x: 0, y: 0 }, speed: 1, mode: 0, durations: [1, 1] };
    const tile = { ...SOURCE.tiles.get('0:0')!, animation };
    const source = { ...SOURCE, textureRegionSize: { x: 2, y: 1 }, tiles: new Map([['0:0', tile]]) };
    const jobs = vi.spyOn(inThreadJobRunner, 'run');
    const mount = () => renderHook(() => useRuntimeAtlasTexture(slot, source, first.size).texture);
    try {
      players.draw(gl, 0, true);
      const { result, rerender } = mount();
      await waitFor(() => expect(result.current).not.toBe('building'));
      const padded = textureIn(result) as THREE.DataTexture;
      expect(imageSize(padded.image)).toEqual({ width: 8, height: 3 });
      expect(padded.image.data![7 * 4]).toBe(128);

      players.draw(gl, 0.3, true);
      expect(player.getImage()).toBe(second.rid);
      rerender();
      expect(result.current).toBe(padded);
      expect(mount().result.current).toBe(padded);
      expect(jobs).toHaveBeenCalledTimes(1);
    } finally {
      release();
    }
  });

  it('uses the placeholder without a worker job when the AnimatedTexture has no image', async () => {
    const { player } = animatedTexture();
    const slot = { texture: player.proxy, animated: player, getImage: () => null };
    const jobs = vi.spyOn(inThreadJobRunner, 'run');
    const { result } = renderHook(() => useRuntimeAtlasTexture(slot, SOURCE, player.size));
    // A copy starts its job one task after the effect.
    await act(async () => new Promise<void>((resolve) => setTimeout(resolve)));
    expect(result.current.texture).toBe(texture2DPlaceholder());
    expect(jobs).not.toHaveBeenCalled();
  });

  it('keeps the live AnimatedTexture for an unpadded source', () => {
    const { player } = animatedTexture();
    const snapshot = vi.spyOn(player, 'snapshot');
    const slot = { texture: player.proxy, animated: player };
    const source = { ...SOURCE, usesTexturePadding: false };
    const { result } = renderHook(() => useRuntimeAtlasTexture(slot, source, player.size));
    expect(result.current.texture).toBe(player.proxy);
    expect(snapshot).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'links the sampled padded output to the noise sheet with crop = %s',
    async (crop) => {
      let revision = 1;
      const recorder = new JobRecorder(() => revision);
      const left = recorder.view();
      const right = recorder.view();
      const { sheet, drop: leave } = noiseSheet(left);
      leave();
      await flushMicrotasks();
      revision++;
      const releaseRight = right.hold(sheet)!;
      const drop = left.hold(sheet)!;
      const source = (atlas: string) =>
        crop
          ? resolveAtlasTexture(decodeAtlasTexture({ atlas, region: 'Rect2(1, 1, 2, 2)' }), sheet)!.texture
          : sheet;
      const first = mountRecorded(left, source('SubResource("left")'));
      const second = mountRecorded(right, source('SubResource("right")'));
      await waitFor(() => expect(first.result.current).toBeInstanceOf(THREE.DataTexture));
      expect(second.result.current).toBe(first.result.current);
      const built = textureIn(first.result);
      const padded = submit(left, built);
      left.begin(2);
      left.sample(padded);
      left.begin(3);
      left.drawn(revision);
      expect(recorder.snapshot().jobs[0]!.deliveries.every((use) => use.firstFrame === null)).toBe(true);
      drop();
      await flushMicrotasks();
      revision++;
      const again = left.hold(sheet)!;
      left.begin(4);
      left.sample(padded);
      const report = left.frameSnapshot(true);
      left.drawn(revision);
      await flushMicrotasks();
      expect(report.jobs).toEqual(recorder.snapshot().jobs);
      expect(report.jobs[0]!.deliveries).toMatchObject([
        { view: left.id, firstFrame: null, staleMs: expect.any(Number) },
        { view: right.id, firstFrame: null, staleMs: null },
        {
          view: left.id,
          revision: 2,
          firstFrame: 4,
          frameRevision: 3,
          frameJob: report.jobs[1]!.id,
          frameSource: 'padded-atlas',
          uploads: 0,
        },
      ]);
      expect(report.jobs[1]!.deliveries).toMatchObject([
        { view: left.id, firstFrame: 4, uploads: 1 },
        { view: right.id, firstFrame: null, uploads: 0 },
      ]);
      expect(report.summary).toMatchObject({ uploads: 1, uploadBytes: crop ? 64 : 256, discarded: 0 });
      expect(report.uploads).toMatchObject([{ job: report.jobs[1]!.id }]);
      again();
      releaseRight();
      first.unmount();
      second.unmount();
    }
  );

  it.each(['before', 'after', 'earlier frame'])('prefers direct sampling %s padding', async (order) => {
    const jobs = new JobRecorder(() => 1).view();
    const { sheet, drop } = noiseSheet(jobs);
    const hook = mountRecorded(jobs, sheet);
    await waitFor(() => expect(hook.result.current).toBeInstanceOf(THREE.DataTexture));
    const direct = submit(jobs, sheet);
    const padded = submit(jobs, textureIn(hook.result));
    jobs.begin(1);
    if (order !== 'after') jobs.sample(direct);
    if (order === 'earlier frame') {
      jobs.drawn(1);
      jobs.begin(2);
    }
    jobs.sample(padded);
    if (order === 'after') jobs.sample(direct);
    jobs.drawn(1);
    expect(direct.firstFrame).toBe(1);
    expect(direct.frameSource).toBeUndefined();
    expect(direct.frameJob).toBeUndefined();
    expect(padded.firstFrame).toBe(order === 'earlier frame' ? 2 : 1);
    expect(jobs.recorder.snapshot().summary).toMatchObject({ uploads: 2, uploadBytes: 320 });
    drop();
    hook.unmount();
  });

  it('skips aborted and replaced sheets while the padded holder changes', async () => {
    const jobs = new JobRecorder(() => 1).view();
    const first = noiseSheet(jobs);
    const aborted = mountRecorded(jobs, first.sheet);
    aborted.unmount();
    await flushMicrotasks();
    const hook = mountRecorded(jobs, first.sheet);
    await waitFor(() => expect(hook.result.current).toBeInstanceOf(THREE.DataTexture));
    const old = submit(jobs, textureIn(hook.result));
    const next = noiseSheet(jobs);
    hook.rerender(next.sheet);
    await waitFor(() => expect(hook.result.current).toBeInstanceOf(THREE.DataTexture));
    const fresh = submit(jobs, textureIn(hook.result));
    jobs.begin(3);
    jobs.sample(old);
    jobs.sample(fresh);
    jobs.drawn(1);
    const report = jobs.recorder.snapshot();
    expect(report.jobs).toHaveLength(4);
    expect(report.jobs.map((job) => job.deliveries[0]!.firstFrame)).toEqual([null, null, 3, 3]);
    expect(report.jobs[2]!.deliveries[0]!.frameJob).toBe(report.jobs[3]!.id);
    first.drop();
    next.drop();
    hook.unmount();
  });

  it.each([0, 1])('keeps the matching request when atlas slot %i leaves after delivery', async (removed) => {
    const texture = textureOf();
    let revision = 4;
    const recorder = new JobRecorder(() => revision);
    const jobs = recorder.view();
    const value = { sceneGraph: null, panelId: 'atlas', jobs };
    const mount = () =>
      renderHook(() => useAtlasOfImage(slotOf(texture), SOURCE), {
        wrapper: ({ children }) => <HierarchyProvider value={value}>{children}</HierarchyProvider>,
      });
    const first = mount();
    revision++;
    const second = mount();
    await waitFor(() => expect(second.result.current).toBeInstanceOf(THREE.DataTexture));
    const built = textureIn(first.result) as THREE.DataTexture;
    expect(second.result.current).toBe(built);
    const slots = [first, second];
    slots[removed]!.unmount();
    await flushMicrotasks();
    const now = performance.now();
    const owner = jobs.upload(built.image.data!.buffer, 64, now, now)!;
    expect(owner.index).toBe(1 - removed);
    expect(recorder.snapshot().summary).toMatchObject({ jobs: 1, stale: 1, discarded: 0, uploads: 1 });
    slots[1 - removed]!.unmount();
    await flushMicrotasks();
    expect(recorder.snapshot().summary).toMatchObject({ stale: 2, discarded: 1 });
  });

  it('shares a crop across distinct wrappers without moving a draw or its delivery to another slot', async () => {
    resetProceduralTextures();
    await loadWorkerJobs();
    let revision = 1;
    const jobs = new JobRecorder(() => revision).view();
    const value = { sceneGraph: null, panelId: 'atlas', jobs };
    const source = (name: string) => region(wrapped(noiseAtlas(1), name));
    const mount = (name: string) =>
      renderHook((atlas) => useAtlasDrawOfImage(useTexture2D(atlas.texture), atlas), {
        initialProps: source(name),
        wrapper: ({ children }) => <HierarchyProvider value={value}>{children}</HierarchyProvider>,
      });
    const left = mount('left');
    revision++;
    const right = mount('right');
    await waitFor(() => expect(left.result.current.texture).toBeInstanceOf(THREE.DataTexture));
    const { texture, drawKey } = right.result.current;
    expect(texture).toBe(left.result.current.texture);
    const first = left.result.current.drawKey;
    revision++;
    left.rerender(source('different'));
    expect(left.result.current.texture).toBe(texture);
    expect(left.result.current.drawKey).not.toBe(first);
    expect(right.result.current.drawKey).toBe(drawKey);
    left.unmount();
    await flushMicrotasks();
    const use = submit(jobs, texture as THREE.Texture);
    expect(use.revision).toBe(2);
    jobs.begin(4);
    jobs.sample(use);
    jobs.drawn(revision);
    right.unmount();
    expect(jobs.recorder.snapshot().jobs[1]?.deliveries).toMatchObject([
      { revision: 1, staleMs: expect.any(Number), firstFrame: null },
      { revision: 2, staleMs: null, firstFrame: 4 },
    ]);
    resetProceduralTextures();
  });

  it('starts a fresh recording without bringing a settled atlas from the previous one', async () => {
    const texture = textureOf();
    const first = new JobRecorder(() => 1);
    let value = { sceneGraph: null, panelId: 'atlas', jobs: first.view() };
    const hook = renderHook(() => useAtlasOfImage(slotOf(texture), SOURCE), {
      wrapper: ({ children }) => <HierarchyProvider value={value}>{children}</HierarchyProvider>,
    });
    await waitFor(() => expect(hook.result.current).toBeInstanceOf(THREE.DataTexture));
    expect(first.snapshot().summary.jobs).toBe(1);
    const cached = hook.result.current;
    const next = new JobRecorder(() => 1);
    value = { ...value, jobs: next.view() };
    hook.rerender();
    await act(flushMicrotasks);
    expect(hook.result.current).toBe(cached);
    expect(next.snapshot().jobs).toEqual([]);
    texture.needsUpdate = true;
    hook.rerender();
    await waitFor(() => expect(hook.result.current).not.toBe(cached));
    expect(next.snapshot().summary).toMatchObject({ jobs: 1, stale: 0 });
  });

  it('keeps the atlas request time and revision across delayed readback in two sharing views', async () => {
    const texture = textureOf();
    let tick = 3,
      revision = 7;
    const recorder = new JobRecorder(() => revision, { now: () => tick, timeOrigin: performance.timeOrigin });
    const mount = () => {
      const value = { sceneGraph: null, panelId: 'atlas', jobs: recorder.view() };
      return renderHook(() => useAtlasOfImage(slotOf(texture), SOURCE), {
        wrapper: ({ children }) => <HierarchyProvider value={value}>{children}</HierarchyProvider>,
      });
    };
    const left = mount();
    tick = 4;
    revision = 8;
    const right = mount();
    tick = 12;
    await vi.waitFor(() => expect(right.result.current).toBeInstanceOf(THREE.DataTexture));
    expect(left.result.current).toBe(right.result.current);
    expect(recorder.snapshot().jobs).toMatchObject([
      {
        kind: 'padded-atlas',
        inputBytes: 16,
        queuedMs: 12,
        appliedMs: 12,
        outputBytes: 64,
        deliveries: [
          { revision: 7, requestedMs: 3, deliveredMs: 12 },
          { revision: 8, requestedMs: 4, deliveredMs: 12 },
        ],
      },
    ]);
  });

  it('reads no pixels in the render that asks for the padded copy', () => {
    const read = vi.spyOn(imagePixels, 'readImagePixels');

    const { result } = renderHook(() => useAtlasOfImage(slotOf(textureOf()), SOURCE));

    expect([result.current, read.mock.calls.length]).toEqual(['building', 0]);
  });

  it('reads no pixels for a copy released before its build starts', async () => {
    const read = vi.spyOn(imagePixels, 'readImagePixels');
    const hook = renderHook(() => useAtlasOfImage(slotOf(textureOf()), SOURCE));

    hook.unmount();
    await new Promise((settle) => setTimeout(settle));

    expect(read).not.toHaveBeenCalled();
  });

  it('gives the padded copy once it is built, one texel of border around each tile', async () => {
    const { result } = await builtCopy(textureOf());

    expect(imageSize(textureIn(result).image)).toEqual({ width: 4, height: 4 });
  });

  it('pads a half-float texture in half floats, keeping a value above 1', async () => {
    const two = 0x4000;
    const texels = new Uint16Array(2 * 2 * 4).fill(two);
    const halfFloats = new THREE.DataTexture(texels, 2, 2, THREE.RGBAFormat, THREE.HalfFloatType);
    const { result } = await builtCopy(halfFloats);

    const padded = textureIn(result) as THREE.DataTexture;
    expect([padded.type, (padded.image.data as Uint16Array)[0]]).toEqual([THREE.HalfFloatType, two]);
  });

  it('gives no atlas for a half-float texture of fewer than four channels', async () => {
    const texels = new Uint16Array(2 * 2 * 4).fill(0x4000);
    const red = new THREE.DataTexture(texels, 2, 2, THREE.RedFormat, THREE.HalfFloatType);

    const { result } = await builtCopy(red);

    expect(result.current).toBe('unreadable');
  });

  it('gives the padded copy top row first, so the shader samples it without a turned copy', async () => {
    const { result } = await builtCopy(textureOf());

    expect(topDownTexture(textureIn(result))).toBe(result.current);
  });

  it('gives the texture itself for a source with no padding', () => {
    const texture = textureOf();

    const { result } = renderHook(() =>
      useAtlasOfImage(slotOf(texture), { ...SOURCE, usesTexturePadding: false })
    );

    expect(result.current).toBe(texture);
  });

  it('gives the placeholder for a texture with no image, as Godot pads an empty one', () => {
    const { result } = renderHook(() => useAtlasOfImage({ texture: textureOf(), hasNoImage: true }, SOURCE));

    expect(result.current).toBe(texture2DPlaceholder());
  });

  it('gives no atlas for a texture whose pixels cannot be read', async () => {
    vi.spyOn(imagePixels, 'readImagePixels').mockReturnValue(undefined);

    const { result } = await builtCopy(textureOf());

    expect(result.current).toBe('unreadable');
  });

  it('pads a texture whose pixels become readable at its next version', async () => {
    const texture = textureOf();
    vi.spyOn(imagePixels, 'readImagePixels').mockReturnValueOnce(undefined);
    const hook = await builtCopy(texture);

    texture.needsUpdate = true;
    hook.rerender();

    await vi.waitFor(() => expect(hook.result.current).toBeInstanceOf(THREE.DataTexture));
  });

  it('shares one padded copy between the runs of a source', async () => {
    const texture = textureOf();

    const first = await builtCopy(texture);
    const second = await builtCopy(texture);

    expect(second.result.current).toBe(first.result.current);
  });

  it('keeps one build across differently styled sources and releases it with the last layer', async () => {
    const texture = textureOf();
    let land: (padded: imagePixels.ImagePixels) => void = () => {};
    const run = vi
      .spyOn(inThreadJobRunner, 'run')
      .mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));
    const layers = Array.from({ length: 16 }, (_, index) => {
      const source = structuredClone(SOURCE);
      source.tiles.get('0:0')!.alternatives.set(0, { ...defaultTileData(), zIndex: index });
      return renderHook(() => useAtlasOfImage(slotOf(texture), source));
    });
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    layers.shift()!.unmount();
    await act(flushMicrotasks);
    expect(run.mock.calls[0]![2]?.aborted).toBe(false);
    await act(async () => land({ data: new Uint8Array(64), width: 4, height: 4 }));
    const shown = textureIn(layers[0]!.result);
    const dispose = vi.spyOn(shown, 'dispose');
    for (const layer of layers) {
      expect(layer.result.current).toBe(shown);
      layer.unmount();
    }
    const replacement = await builtCopy(texture, structuredClone(SOURCE));
    expect(replacement.result.current).toBe(shown);
    expect(run).toHaveBeenCalledTimes(1);
    expect(dispose).not.toHaveBeenCalled();
    replacement.unmount();
    await flushMicrotasks();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('compares the replacement model once and keeps the finished texture across unrelated edits', async () => {
    const texture = textureOf();
    const run = vi.spyOn(inThreadJobRunner, 'run');
    const hook = renderHook((source) => useAtlasOfImage(slotOf(texture), source), {
      initialProps: SOURCE,
    });
    await waitFor(() => expect(hook.result.current).toBeInstanceOf(THREE.DataTexture));
    const shown = textureIn(hook.result);
    const replacement = structuredClone(SOURCE);
    const entries = vi.spyOn(replacement.tiles, 'entries');
    for (let i = 0; i < 10; i++) hook.rerender(replacement);
    await act(async () => new Promise<void>((resolve) => setTimeout(resolve)));
    expect(entries).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(hook.result.current).toBe(shown);
  });

  it('retries a read that failed before an equivalent source arrived', async () => {
    const texture = textureOf();
    vi.spyOn(imagePixels, 'readImagePixels').mockReturnValueOnce(undefined);
    const first = await builtCopy(texture);
    expect(first.result.current).toBe('unreadable');
    const next = await builtCopy(texture, structuredClone(SOURCE));
    expect(next.result.current).toBeInstanceOf(THREE.DataTexture);
  });

  it('reads only the latest image if the input changes between commit and readback', async () => {
    const texture = textureOf();
    const run = vi.spyOn(inThreadJobRunner, 'run');
    const hook = renderHook(() => useAtlasOfImage(slotOf(texture), SOURCE));
    texture.image = { data: new Uint8Array(32).fill(57), width: 4, height: 2 };
    await waitFor(() => expect(hook.result.current).toBeInstanceOf(THREE.DataTexture));
    const padded = textureIn(hook.result) as THREE.DataTexture;
    expect([padded.image.width, padded.image.data![0]]).toEqual([8, 57]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('shares pixels across timing changes and rebuilds for each change of frame layout', async () => {
    const texture = new THREE.DataTexture(new Uint8Array(8 * 8 * 4).fill(255), 8, 8);
    const animation = { columns: 2, separation: { x: 0, y: 0 }, speed: 1, mode: 0, durations: [1, 2, 1] };
    const copy = async (changes: Partial<typeof animation>) => {
      const source = structuredClone(SOURCE);
      source.tiles.get('0:0')!.animation = { ...animation, ...changes };
      return textureIn((await builtCopy(texture, source)).result);
    };
    const original = await copy({});
    expect(await copy({ speed: 2, mode: 1, durations: [3, 2, 1] })).toBe(original);
    expect(await copy({ columns: 3 })).not.toBe(original);
    expect(await copy({ separation: { x: 1, y: 0 } })).not.toBe(original);
    expect(await copy({ separation: { x: 0, y: 1 } })).not.toBe(original);
    expect(await copy({ durations: [1, 2] })).not.toBe(original);
    const unchecked = structuredClone(SOURCE);
    unchecked.tiles.get('0:0')!.animation = animation;
    unchecked.tiles.get('0:0')!.frameReservation = 'unchecked';
    expect(textureIn((await builtCopy(texture, unchecked)).result)).not.toBe(original);
    expect(textureIn((await builtCopy(texture, SOURCE)).result)).not.toBe(original);
  });

  it('drops the previous pixels if placement is refused but the alternative remains', async () => {
    const texture = textureOf();
    const original = await builtCopy(texture, SOURCE);
    const refused = structuredClone(SOURCE);
    refused.tiles.get('0:0')!.frameReservation = 'refused';
    expect(textureIn((await builtCopy(texture, refused)).result)).not.toBe(textureIn(original.result));
  });

  it('distinguishes every grid and ordered tile input on the same texture', async () => {
    const texture = new THREE.DataTexture(
      Uint8Array.from({ length: 64 }, (_, i) => i),
      4,
      4
    );
    const source = structuredClone(SOURCE);
    const wide: AtlasTileModel = { sizeInAtlas: { x: 2, y: 1 }, animation: null, alternatives: new Map() };
    source.tiles.set('1:0', source.tiles.get('0:0')!);
    source.tiles.set('0:0', wide);
    const original = await builtCopy(texture, source);
    const shown = textureIn(original.result) as THREE.DataTexture;
    const run = vi.spyOn(inThreadJobRunner, 'run');
    const reordered = await builtCopy(texture, { ...source, tiles: new Map([...source.tiles].reverse()) });
    expect((textureIn(reordered.result) as THREE.DataTexture).image.data).not.toEqual(shown.image.data);
    const changes = [
      { margins: { x: 0, y: 1 } },
      { separation: { x: 1, y: 0 } },
      { textureRegionSize: { x: 1, y: 2 } },
      { tiles: new Map([['0:0', wide]]) },
      { tiles: new Map([...SOURCE.tiles, ['1:0', wide] as const]) },
      { tiles: new Map([...source.tiles, ['0:1', wide] as const]) },
      {
        tiles: new Map([
          ['0:0', wide],
          ['0:1', source.tiles.get('1:0')!],
        ]),
      },
    ];
    for (const change of changes) {
      const next = await builtCopy(texture, { ...source, ...change });
      expect(next.result.current).not.toBe(shown);
    }
    expect(run).toHaveBeenCalledTimes(changes.length + 1);
  });

  it('refreshes replaced pixels, dimensions, color space, orientation and version', async () => {
    const texture = textureOf();
    const hook = await builtCopy(texture);
    const run = vi.spyOn(inThreadJobRunner, 'run');
    const refresh = async () => {
      const shown = hook.result.current;
      hook.rerender();
      await waitFor(() => {
        expect(hook.result.current).toBeInstanceOf(THREE.DataTexture);
        expect(hook.result.current).not.toBe(shown);
      });
      return textureIn(hook.result) as THREE.DataTexture;
    };
    texture.image.data = new Uint8Array(32).fill(23);
    expect((await refresh()).image.data![0]).toBe(23);
    texture.image.width = 4;
    expect((await refresh()).image.width).toBe(8);
    texture.colorSpace = THREE.SRGBColorSpace;
    expect((await refresh()).colorSpace).toBe(THREE.SRGBColorSpace);
    texture.image.data![0] = 99;
    texture.flipY = true;
    expect((await refresh()).image.data![0]).toBe(99);
    texture.image.data![0] = 123;
    texture.needsUpdate = true;
    expect((await refresh()).image.data![0]).toBe(123);
    expect(run).toHaveBeenCalledTimes(5);
  });

  it('keeps the latest pixels when two older versions arrive late after an edit', async () => {
    const texture = textureOf();
    const hook = await builtCopy(texture);
    const shown = textureIn(hook.result);
    const pending: ((pixels: imagePixels.ImagePixels) => void)[] = [];
    const run = vi
      .spyOn(inThreadJobRunner, 'run')
      .mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
    for (let i = 1; i <= 3; i++) {
      texture.needsUpdate = true;
      hook.rerender();
      await vi.waitFor(() => expect(pending).toHaveLength(i));
      expect(hook.result.current).toBe(shown);
    }
    expect(run.mock.calls.map((call) => call[2]?.aborted)).toEqual([true, true, false]);
    const land = (i: number) =>
      act(async () => pending[i]!({ data: new Uint8Array(64).fill(i), width: 4, height: 4 }));
    await land(2);
    const latest = textureIn(hook.result) as THREE.DataTexture;
    expect(latest.image.data![0]).toBe(2);
    await land(0);
    await land(1);
    const twin = await builtCopy(texture, structuredClone(SOURCE));
    expect(hook.result.current).toBe(latest);
    expect(twin.result.current).toBe(latest);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('disposes the shared copy when its last run releases it', async () => {
    const texture = textureOf();
    const first = await builtCopy(texture);
    const second = await builtCopy(texture);
    const onDispose = vi.fn();
    textureIn(first.result).addEventListener('dispose', onDispose);

    first.unmount();
    await flushMicrotasks();
    const disposedWhileHeld = onDispose.mock.calls.length;
    second.unmount();
    await flushMicrotasks();

    expect(disposedWhileHeld).toBe(0);
    expect(onDispose).toHaveBeenCalledTimes(1);
  });

  it('keeps the next copy of a source when a released copy aborts after it is built', async () => {
    const texture = textureOf();
    let abortReleased: (error: unknown) => void = () => {};
    const run = vi
      .spyOn(inThreadJobRunner, 'run')
      .mockImplementationOnce(() => new Promise((_resolve, reject) => (abortReleased = reject)));
    const released = renderHook(() => useAtlasOfImage(slotOf(texture), SOURCE));
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    released.unmount();
    await flushMicrotasks();
    const next = await builtCopy(texture);

    abortReleased(new DOMException('The worker job was aborted', 'AbortError'));
    await new Promise((settle) => setTimeout(settle));
    next.rerender();

    expect(next.result.current).toBeInstanceOf(THREE.DataTexture);
  });

  it('builds again after its runner aborts the build while the run still asks for it', async () => {
    vi.spyOn(inThreadJobRunner, 'run').mockRejectedValueOnce(
      new DOMException('The worker job was aborted', 'AbortError')
    );
    const faults: Error[] = [];
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ErrorBoundary fallback={() => null} onError={(error) => faults.push(error)}>
        {children}
      </ErrorBoundary>
    );
    const texture = textureOf();
    const hook = renderHook(() => useAtlasOfImage(slotOf(texture), SOURCE), { wrapper });

    await vi.waitFor(() => expect(hook.result.current).toBeInstanceOf(THREE.DataTexture));
    expect(faults).toEqual([]);
  });

  it('shows no copy of another image size while the next version builds', async () => {
    const texture = textureOf();
    const hook = await builtCopy(texture);
    vi.spyOn(inThreadJobRunner, 'run').mockImplementationOnce(() => new Promise(() => {}));

    texture.image = { data: new Uint8Array(4 * 2 * 4).fill(255), width: 4, height: 2 };
    texture.needsUpdate = true;
    hook.rerender();

    expect(hook.result.current).toBe('building');
  });

  it('disposes a copy whose build lands after its last run released it', async () => {
    const texture = textureOf();
    let land: (padded: imagePixels.ImagePixels) => void = () => {};
    const run = vi
      .spyOn(inThreadJobRunner, 'run')
      .mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));
    const disposed = vi.spyOn(THREE.DataTexture.prototype, 'dispose');
    const released = renderHook(() => useAtlasOfImage(slotOf(texture), SOURCE));
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    released.unmount();
    await flushMicrotasks();

    land({ data: new Uint8Array(4 * 4 * 4), width: 4, height: 4 });
    await new Promise((settle) => setTimeout(settle));

    expect(disposed).toHaveBeenCalledTimes(1);
  });

  it('reads the pixels once for two padded sources of one texture that build together', async () => {
    const texture = textureOf();
    const read = vi.spyOn(imagePixels, 'readImagePixels');

    await Promise.all([builtCopy(texture), builtCopy(texture, { ...SOURCE, margins: { x: 1, y: 1 } })]);

    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps no read of the pixels once its builds land', async () => {
    const texture = textureOf();
    const read = vi.spyOn(imagePixels, 'readImagePixels');

    await builtCopy(texture);
    await builtCopy(texture, { ...SOURCE, margins: { x: 1, y: 1 } });

    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps the copy it showed while the next version builds, and disposes it once that lands', async () => {
    const texture = textureOf();
    const hook = await builtCopy(texture);
    const shown = textureIn(hook.result);
    const onDispose = vi.fn();
    shown.addEventListener('dispose', onDispose);
    let land: (padded: imagePixels.ImagePixels) => void = () => {};
    const run = vi
      .spyOn(inThreadJobRunner, 'run')
      .mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));

    texture.needsUpdate = true;
    hook.rerender();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    const whileBuilding = [hook.result.current, onDispose.mock.calls.length];
    land({ data: new Uint8Array(4 * 4 * 4), width: 4, height: 4 });
    await vi.waitFor(() => expect(hook.result.current).not.toBe(shown));
    await flushMicrotasks();

    expect(whileBuilding).toEqual([shown, 0]);
    expect(onDispose).toHaveBeenCalledTimes(1);
  });

  it('counts texture work until the commit that shows the copy', async () => {
    let land: (padded: imagePixels.ImagePixels) => void = () => {};
    const loader = new ResourceLoader();
    const run = vi
      .spyOn(loader.jobRunner, 'run')
      .mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));
    const { Probe, work } = createPendingProbe();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ResourceLoaderProvider loader={loader}>
        <Probe />
        {children}
      </ResourceLoaderProvider>
    );
    const texture = textureOf();
    const hook = renderHook(() => useAtlasOfImage(slotOf(texture), SOURCE), { wrapper });
    const textures = () => work().textures.pending();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    const whileBuilding = textures();

    land({ data: new Uint8Array(4 * 4 * 4), width: 4, height: 4 });
    await flushMicrotasks();
    const landedNotShown = [hook.result.current, textures()];
    await vi.waitFor(() => expect(hook.result.current).toBeInstanceOf(THREE.DataTexture));

    expect([whileBuilding, landedNotShown, textures()]).toEqual([1, ['building', 1], 0]);
  });
});
