import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as imagePixels from '../../resources/formats/image/imagePixels';
import { imageSize } from '../../resources/formats/image/imagePixels';
import { texture2DPlaceholder } from '../../resources/textures/texture2DPlaceholder';
import { decodeAtlasTexture } from '../../resources/textures/atlastexture/decode';
import { resolveAtlasTexture } from '../../resources/textures/atlastexture/resolveAtlasTexture';
import type { AtlasSourceModel } from '../../resources/tileset/types';
import { createPendingProbe } from '../../resources/testing/pendingProbe';
import { ResourceLoader } from '../../resources/ResourceLoader';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { inThreadJobRunner } from '../../workers/WorkerJobRunner';
import { topDownTexture } from '../../resources/textures/topDownTexture';
import { ErrorBoundary } from '@textscene/utils/ErrorBoundary';
import { useRuntimeAtlasTexture, type RuntimeAtlas } from './paddedAtlasTexture';
import { JobRecorder, type JobView } from '../frameProfile/jobRecorder';
import { noiseSheet } from '../frameProfile/jobRecorder.testkit';
import { HierarchyProvider } from '../contexts/HierarchyContext';

const SOURCE: AtlasSourceModel = {
  texture: null,
  margins: { x: 0, y: 0 },
  separation: { x: 0, y: 0 },
  textureRegionSize: { x: 2, y: 2 },
  usesTexturePadding: true,
  tiles: new Map([['0:0', { sizeInAtlas: { x: 1, y: 1 }, alternatives: new Map() }]]),
};

function textureOf(): THREE.DataTexture {
  return new THREE.DataTexture(new Uint8Array(2 * 2 * 4).fill(255), 2, 2);
}

const slotOf = (texture: THREE.Texture) => ({ texture });

function mountRecorded(jobs: JobView, texture: THREE.Texture) {
  const value = { sceneGraph: null, panelId: 'atlas', jobs };
  return renderHook((source: THREE.Texture) => useRuntimeAtlasTexture(slotOf(source), SOURCE), {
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
  const hook = renderHook(() => useRuntimeAtlasTexture(slotOf(texture), source));
  await vi.waitFor(() => expect(hook.result.current).not.toBe('building'));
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

describe('useRuntimeAtlasTexture', () => {
  it.each([false, true])(
    'links the sampled padded output to the noise sheet with crop = %s',
    async (crop) => {
      let revision = 2;
      const recorder = new JobRecorder(() => revision);
      const left = recorder.view();
      const right = recorder.view();
      const { sheet, drop } = noiseSheet(left);
      const releaseRight = right.hold(sheet)!;
      const source = crop
        ? resolveAtlasTexture(decodeAtlasTexture({ region: 'Rect2(1, 1, 2, 2)' }), sheet)!.texture
        : sheet;
      const first = mountRecorded(left, source);
      const second = mountRecorded(right, source);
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
      renderHook(() => useRuntimeAtlasTexture(slotOf(texture), SOURCE), {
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

  it('starts a fresh recording without bringing a settled atlas from the previous one', async () => {
    const texture = textureOf();
    const first = new JobRecorder(() => 1);
    let value = { sceneGraph: null, panelId: 'atlas', jobs: first.view() };
    const hook = renderHook(() => useRuntimeAtlasTexture(slotOf(texture), SOURCE), {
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
      return renderHook(() => useRuntimeAtlasTexture(slotOf(texture), SOURCE), {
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

    const { result } = renderHook(() => useRuntimeAtlasTexture(slotOf(textureOf()), SOURCE));

    expect([result.current, read.mock.calls.length]).toEqual(['building', 0]);
  });

  it('reads no pixels for a copy released before its build starts', async () => {
    const read = vi.spyOn(imagePixels, 'readImagePixels');
    const hook = renderHook(() => useRuntimeAtlasTexture(slotOf(textureOf()), SOURCE));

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
      useRuntimeAtlasTexture(slotOf(texture), { ...SOURCE, usesTexturePadding: false })
    );

    expect(result.current).toBe(texture);
  });

  it('gives the placeholder for a texture with no image, as Godot pads an empty one', () => {
    const { result } = renderHook(() =>
      useRuntimeAtlasTexture({ texture: textureOf(), hasNoImage: true }, SOURCE)
    );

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
    const released = renderHook(() => useRuntimeAtlasTexture(slotOf(texture), SOURCE));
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
    const hook = renderHook(() => useRuntimeAtlasTexture(slotOf(texture), SOURCE), { wrapper });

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
    const released = renderHook(() => useRuntimeAtlasTexture(slotOf(texture), SOURCE));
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
    const hook = renderHook(() => useRuntimeAtlasTexture(slotOf(texture), SOURCE), { wrapper });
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
