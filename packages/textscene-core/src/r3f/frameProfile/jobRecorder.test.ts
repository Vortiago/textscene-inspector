import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { FakeWorker } from '../../workers/fakeWorker.testkit';
import { WORKER_JOBS } from '../../workers/jobs';
import { WorkerJobRunner } from '../../workers/WorkerJobRunner';
import { NOISE_PIXEL_CASES } from '../../resources/textures/noisetexture2d/pixelCases.testkit';
import { noiseTexture2D } from '../../resources/textures/noisetexture2d/resolveNoiseTexture';
import { godotTextureFilterState } from '../../resources/textures/godotTextureFilter';
import { releaseView, textureView } from '../../resources/textures/textureView';
import { HOLD_TEXTURE, type HoldableTexture } from '../../resources/textures/textureHold';
import { decodeAtlasTexture } from '../../resources/textures/atlastexture/decode';
import { resolveAtlasTexture } from '../../resources/textures/atlastexture/resolveAtlasTexture';
import { topDownTexture } from '../../resources/textures/topDownTexture';
import { texelOrigin } from '../../resources/textures/texelOrigin';
import { setup as animatedTexture } from '../../resources/textures/animatedtexture/animatedTexture.testkit';
import {
  proceduralBuild,
  resetProceduralTextures,
  type ProceduralBuildPlan,
} from '../../resources/textures/proceduralBuilds';
import { cpuOnlyRenderer, manualClock } from './frameProfile.testkit';
import { JobRecorder, type JobView } from './jobRecorder';
import { jobScene, noiseSheet } from './jobRecorder.testkit';
import { pageEnvironment, servePageEnvironment } from '../../utils/pageEnvironment';
import { testRenderer } from '../../testing/recordingWebGL';
import { countTextureUploads } from './textureUploads';

const field = NOISE_PIXEL_CASES[0]!;
const plan: ProceduralBuildPlan<'noise-texture-2d'> = {
  contentKey: 'res://never-store.tres',
  job: 'noise-texture-2d',
  input: field,
  buildsAtOnce: true,
  wrap({ levels }) {
    const base = levels[0]!;
    const texture = new THREE.DataTexture(base.data, base.width, base.height);
    texture.mipmaps = levels;
    return texture;
  },
};

function pending() {
  const lookup = proceduralBuild('NoiseTexture2D', plan);
  if (lookup?.status !== 'pending') throw new Error('expected an unbuilt image');
  return lookup;
}

function sampler(view: JobView) {
  const renderer = cpuOnlyRenderer();
  const gl = renderer.getContext();
  const unit = 0x84c0;
  Object.assign(gl, { TEXTURE0: unit });
  const bind = vi.fn();
  let current: WebGLProgram | undefined;
  const useProgram = (program: WebGLProgram) => {
    const changed = current !== program;
    current = program;
    return changed;
  };
  Object.assign(renderer, { state: { bindTexture: bind, useProgram } });
  const restore = view.uploads.bind(renderer);
  const storage = {} as WebGLTexture;
  const object = new THREE.Object3D();
  const material = new THREE.MeshBasicMaterial();
  const select = (target = storage, slot = 0) => renderer.state.bindTexture(0, target, unit + slot);
  return {
    select,
    useProgram,
    restore,
    bind,
    renderer,
    draw(frame: number, revision: number | null, calls = 1, replayed = false) {
      view.begin(frame);
      view.uploads.begin(0, object, material);
      select();
      view.uploads.end(calls, replayed);
      if (revision !== null) view.drawn(revision);
    },
  };
}

afterEach(() => {
  resetProceduralTextures();
  vi.restoreAllMocks();
});

describe('the job clock in a render worker', () => {
  it('records builds and texture uploads relative to the page that requested them', async () => {
    const { renderer } = await testRenderer();
    const offset = 10000;
    const timeOrigin = performance.timeOrigin - offset;
    servePageEnvironment({ ...pageEnvironment(), timeOrigin });
    try {
      const before = performance.now() + offset;
      const recorder = new JobRecorder(() => 1);
      const view = recorder.view();
      const { sheet, drop } = noiseSheet(view);
      const unbind = view.uploads.bind(renderer);
      const stop = countTextureUploads(
        renderer.getContext() as WebGL2RenderingContext,
        () => {},
        () => view.uploads
      );
      try {
        renderer.initTexture(sheet);
      } finally {
        stop();
        unbind();
        drop();
        sheet.dispose();
      }
      const report = recorder.snapshot(true);
      expect(report.timeOrigin).toBe(timeOrigin);
      expect(report.startMs).toBeGreaterThanOrEqual(before);
      expect(report.jobs[0]!.queuedMs).toBeGreaterThanOrEqual(report.startMs);
      expect(report.uploads?.[0]?.atMs).toBeGreaterThanOrEqual(report.jobs[0]!.queuedMs);
      expect(report.uploads?.[0]?.atMs).toBeLessThanOrEqual(report.endMs);
      expect(report.endMs).toBeLessThanOrEqual(performance.now() + offset);
    } finally {
      servePageEnvironment(null);
    }
  });
});

describe('job recording across shared resources', () => {
  it.each(
    ['worker', 'in-thread'].flatMap((path) =>
      ['one view', 'two views', 'two recorders'].map((scope) => ({ path, scope }))
    )
  )('keeps synchronous pixels and their uploads during rebuild ($path, $scope)', async ({ path, scope }) => {
    const a = new JobRecorder(() => 1).view();
    const b =
      scope === 'one view' ? a : (scope === 'two views' ? a.recorder : new JobRecorder(() => 1)).view();
    const worker = new FakeWorker();
    const runner = new WorkerJobRunner(path === 'worker' ? { createWorker: () => worker } : {});
    const lookup = (generateMipmaps: boolean) =>
      noiseTexture2D({
        form: 'noise',
        texture: { ...field.tex, generateMipmaps },
        sources: { noise: field.noise, colorRamp: field.colorRamp },
      })!;
    const base = lookup(false);
    const full = lookup(true);
    if (base.status !== 'pending' || full.status !== 'pending') throw new Error('expected cold noise');
    const rebuild = base.start(runner, a);
    const shared = base.start(runner, a);
    const chain = full.start(runner, a);
    const first = base.buildNow!(WORKER_JOBS, b) as THREE.DataTexture;
    const unpin = (first as HoldableTexture)[HOLD_TEXTURE]!();
    const drop = b.hold(first, {})!;
    const origin = texelOrigin(first.image.data!.buffer);
    const submit = (view: JobView, source: THREE.Texture, filter: number) => {
      const texture = textureView(source, {
        colorSpace: THREE.SRGBColorSpace,
        filter: godotTextureFilterState(filter),
      });
      const data = (texture as THREE.DataTexture).image.data!;
      const now = performance.now();
      const owner = view.upload(data.buffer, data.byteLength, now, now);
      releaseView(texture);
      expect(owner).not.toBeNull();
      return owner!;
    };
    try {
      const firstUse = submit(b, first, 1);
      const drawFirst = () => {
        b.begin(1);
        b.sample(firstUse);
        b.drawn(1);
      };
      if (scope === 'two recorders') drawFirst();
      if (path === 'worker') {
        await vi.waitFor(() => expect(worker.held).toHaveLength(1));
        worker.respond();
      }
      const landed = (await rebuild.settled) as THREE.DataTexture;
      const secondSlot = {};
      rebuild.interest!.delivered(landed, secondSlot);
      const release = a.hold(landed, secondSlot)!;
      expect(texelOrigin(first.image.data!.buffer)).toBe(origin);
      expect(await shared.settled).toBe(landed);
      expect(((await chain.settled) as THREE.DataTexture).image.data).toBe(landed.image.data);
      expect(landed.image.data).not.toBe(first.image.data);
      expect(landed.image.data).toEqual(first.image.data);
      expect(base.buildNow!(WORKER_JOBS, b)).toBe(landed);
      expect(submit(b, first, 0)).toBe(firstUse);
      if (scope !== 'two recorders') drawFirst();
      const secondUse = submit(a, landed, 1);
      expect(secondUse.firstFrame).toBeNull();
      a.begin(2);
      a.sample(secondUse);
      a.drawn(1);
      release();
      const sync = b.recorder.snapshot().jobs.at(-1)!;
      const rebuilt = a.recorder.snapshot().jobs[0]!;
      expect(sync).toMatchObject({
        attempts: [{ path: 'sync' }],
        deliveries: [{ uploads: 2, uploadBytes: 4488, firstFrame: 1 }],
      });
      expect(rebuilt).toMatchObject({
        attempts: [{ path }],
        deliveries: [{ uploads: 1, uploadBytes: 2244, firstFrame: 2 }],
      });
    } finally {
      drop();
      unpin();
      rebuild.release();
      shared.release();
      chain.release();
      runner.dispose();
    }
  });

  it('only instruments shareable work while at least one scene is recording', async () => {
    const left = jobScene().scene;
    const right = jobScene().scene;
    const runner = new WorkerJobRunner();
    const run = vi.spyOn(runner, 'run');
    const check = async (active: boolean) => {
      const build = pending().start(runner);
      expect(!!run.mock.lastCall![3]).toBe(active);
      const texture = (await build.settled)! as THREE.DataTexture;
      expect(!!texelOrigin(texture.image.data!.buffer)).toBe(active);
      build.release();
      resetProceduralTextures();
    };
    await Promise.all([left.recordJobs(), left.recordJobs(false)]);
    await check(false);
    await Promise.all([left.recordJobs(), left.recordJobs(), right.recordJobs()]);
    await left.recordJobs();
    await check(true);
    const sync = pending().buildNow!(WORKER_JOBS) as THREE.DataTexture;
    expect(texelOrigin(sync.image.data!.buffer)).toBeUndefined();
    expect(left.jobs()?.jobs).toEqual([]);
    resetProceduralTextures();
    await left.recordJobs(false);
    await left.recordJobs(false);
    await check(true);
    const restart = right.recordJobs();
    right.dispose();
    await restart;
    await check(false);
    runner.dispose();
  });

  it('keeps timing after the initiator stops, excluding a same-tick restart', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(42);
    const first = jobScene(),
      second = jobScene(),
      reset = jobScene();
    await Promise.all([first.scene.recordJobs(), second.scene.recordJobs(), reset.scene.recordJobs()]);
    const runner = new WorkerJobRunner();
    const started = pending().start(runner, first.view());
    const id = first.scene.jobs()!.jobs[0]!.id;
    await first.scene.recordJobs(false);
    await reset.scene.recordJobs();
    const joined = pending().start(runner, second.view());
    const late = pending().start(runner, reset.view());
    started.release();
    const texture = (await joined.settled)!;
    joined.interest!.delivered(texture);
    late.interest!.delivered(texture);
    expect(first.scene.jobs()).toBeNull();
    expect(second.scene.jobs()).toMatchObject({
      jobs: [{ id, queuedMs: 42, appliedMs: 42, deliveries: [{ requestedMs: 42, deliveredMs: 42 }] }],
    });
    expect(reset.scene.jobs()).toMatchObject({ startMs: 42, jobs: [], overflow: 0 });
    joined.release();
    late.release();
    runner.dispose();
  });

  it('counts a shared cancellation independently even when the initiating recorder is full', async () => {
    const first = jobScene(),
      second = jobScene();
    await Promise.all([first.scene.recordJobs(), second.scene.recordJobs()]);
    const full = first.view();
    for (let i = 0; i < 512; i++) full.create('noise-texture-2d', field);
    const worker = new FakeWorker();
    let ready!: (worker: FakeWorker) => void;
    const createWorker = vi.fn(() => new Promise<FakeWorker>((resolve) => (ready = resolve)));
    const runner = new WorkerJobRunner({ createWorker });
    const started = pending().start(runner, full);
    await vi.waitFor(() => expect(createWorker).toHaveBeenCalledOnce());
    const joined = pending().start(runner, second.view());
    expect(second.scene.jobs()!.jobs[0]?.attempts).toMatchObject([{ path: 'worker', postedMs: null }]);
    ready(worker);
    await vi.waitFor(() => expect(worker.held).toHaveLength(1));
    joined.release();
    await Promise.resolve();
    expect(worker.terminated).toBe(false);
    expect(second.scene.jobs()!.jobs).toMatchObject([
      { outcome: 'pending', deliveries: [{ staleMs: expect.any(Number), deliveredMs: null }] },
    ]);
    started.release();
    expect(await joined.settled).toBeNull();
    expect(worker.terminated).toBe(true);
    expect(first.scene.jobs()).toMatchObject({ overflow: 1, summary: { jobs: 512 } });
    expect(second.scene.jobs()).toMatchObject({
      overflow: 0,
      summary: { jobs: 1, cancelled: 1, discarded: 1 },
    });
    runner.dispose();
  });

  it.each(['worker', 'in-thread'])(
    'counts only the scene joining an unrecorded %s build after dispatch',
    async (path) => {
      const { scene, view } = jobScene();
      const unrelated = jobScene();
      await Promise.all([scene.recordJobs(), unrelated.scene.recordJobs()]);
      const worker = new FakeWorker();
      const runner = new WorkerJobRunner(path === 'worker' ? { createWorker: () => worker } : {});
      const first = pending().start(runner);
      if (path === 'worker') await vi.waitFor(() => expect(worker.held).toHaveLength(1));
      expect(scene.jobs()?.jobs).toEqual([]);
      const joining = view();
      const requested = performance.now();
      const second = pending().start(runner, joining);
      first.release();
      const job = scene.jobs()!.jobs[0]!;
      expect(job).toMatchObject({
        queueDepth: 0,
        outcome: 'pending',
        attempts: [{ path }],
        deliveries: [{ view: joining.id, revision: scene.revision(), deliveredMs: null }],
      });
      expect(job.queuedMs).toBeLessThanOrEqual(requested);
      expect(job.deliveries[0]!.requestedMs).toBeGreaterThanOrEqual(requested);
      if (path === 'worker') worker.respond();
      const built = (await second.settled)! as THREE.DataTexture;
      expect(await first.settled).toBe(built);
      second.interest!.delivered(built);
      const release = joining.hold(built)!;
      second.release();
      const data = built.image.data!;
      const now = performance.now();
      const owner = joining.upload(data.buffer, data.byteLength, now, now)!;
      joining.begin(4);
      joining.sample(owner);
      joining.drawn(scene.revision());
      release();
      expect(scene.jobs(true)).toMatchObject({
        overflow: 0,
        jobs: [
          {
            id: job.id,
            outcome: 'success',
            appliedMs: expect.any(Number),
            attempts: [{ path, executionMs: expect.any(Number) }],
            deliveries: [{ view: joining.id, firstFrame: 4, staleMs: null, uploads: 1 }],
          },
        ],
        uploads: [{ view: joining.id, bytes: data.byteLength }],
      });
      expect(unrelated.view().hold(built)).toBeUndefined();
      expect(unrelated.scene.jobs(true)).toMatchObject({ jobs: [], uploads: [], overflow: 0 });
      runner.dispose();
    }
  );

  it('counts one synchronous first image, including work at time zero, then reuses its cache entry', () => {
    const clock = manualClock();
    const recorder = new JobRecorder(() => 3, { ...clock, timeOrigin: 500 });
    const view = recorder.view();
    const lookup = pending();
    const built = lookup.buildNow!(WORKER_JOBS, view);
    expect(lookup.buildNow!(WORKER_JOBS, view)).toBe(built);
    expect(proceduralBuild('NoiseTexture2D', plan)?.status).toBe('ready');
    const sample = recorder.snapshot();
    expect(sample).toMatchObject({
      version: 1,
      timeOrigin: 500,
      startMs: 0,
      endMs: 0,
      revision: 3,
      overflow: 0,
      summary: { jobs: 1, attempts: 1, peak: 1, executionMs: 0 },
      jobs: [
        {
          queuedMs: 0,
          appliedMs: 0,
          attempts: [{ path: 'sync', workers: 0, executionMs: 0 }],
          deliveries: [{ revision: 3, requestedMs: 0, deliveredMs: 0 }],
        },
      ],
    });
    expect(JSON.stringify(sample)).not.toMatch(/res:|levels|pixels/);
    expect(sample.uploads).toBeUndefined();
    sample.jobs[0]!.attempts[0]!.executionMs = 50;
    sample.jobs[0]!.deliveries.length = 0;
    expect(recorder.snapshot().summary.executionMs).toBe(0);
    expect(recorder.snapshot().jobs[0]!.deliveries).toHaveLength(1);
  });

  it('keeps one delivery per view and revision, marking stale only after the last pending holder leaves', async () => {
    let revision = 2;
    const clock = manualClock();
    const recorder = new JobRecorder(() => revision, { ...clock, timeOrigin: performance.timeOrigin });
    const left = recorder.view(),
      right = recorder.view();
    const worker = new FakeWorker();
    const runner = new WorkerJobRunner({ createWorker: () => worker });
    const first = pending().start(runner, left);
    const duplicate = pending().start(runner, left);
    const shared = pending().start(runner, right);
    clock.advance(2);
    first.release();
    await Promise.resolve();
    expect(recorder.snapshot().jobs[0]!.deliveries[0]!.staleMs).toBeNull();
    revision++;
    const newer = pending().start(runner, left);
    duplicate.release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(worker.held).toHaveLength(1);
    clock.advance(5);
    worker.respond();
    const built = (await newer.settled)!;
    expect(await shared.settled).toBe(built);
    newer.interest!.delivered(built);
    shared.interest!.delivered(built);
    const releaseLeft = left.hold(built)!;
    const releaseRight = right.hold(built)!;
    newer.release();
    shared.release();
    await Promise.resolve();
    const report = recorder.snapshot();
    expect(report.summary).toMatchObject({ jobs: 1, attempts: 1, stale: 1, discarded: 0 });
    expect(report.jobs[0]!.deliveries).toMatchObject([
      { view: left.id, revision: 2, requestedMs: 0, staleMs: 2, deliveredMs: null },
      { view: right.id, revision: 2, requestedMs: 0, staleMs: null, deliveredMs: 7 },
      { view: left.id, revision: 3, requestedMs: 2, staleMs: null, deliveredMs: 7 },
    ]);
    releaseRight();
    await Promise.resolve();
    expect(recorder.snapshot().summary).toMatchObject({ stale: 2, discarded: 0 });
    releaseLeft();
    await Promise.resolve();
    expect(recorder.snapshot().summary).toMatchObject({ stale: 3, discarded: 1 });
  });

  it.each(['first', 'second', 'only'])(
    'recovers a cached image after the %s recorder leaves before application',
    async (order) => {
      let revision = 1;
      const returning = new JobRecorder(() => revision).view();
      const staying = order === 'only' ? undefined : new JobRecorder(() => 1).view();
      const unrelated = new JobRecorder(() => 1).view();
      const worker = new FakeWorker();
      const runner = new WorkerJobRunner({ createWorker: () => worker });
      const started = order === 'second' && pending().start(runner, staying);
      const left = pending().start(runner, returning);
      const right = started || pending().start(runner, staying);
      await vi.waitFor(() => expect(worker.held).toHaveLength(1));
      revision++;
      left.release();
      await Promise.resolve();
      worker.respond();
      const sheet = (await right.settled)!;
      // A crop can land before even the remaining holder commits.
      const crop = resolveAtlasTexture(decodeAtlasTexture({ region: 'Rect2(2, 2, 8, 4)' }), sheet)!
        .texture as THREE.DataTexture;
      right.interest?.delivered(sheet);
      const drop = staying?.hold(sheet);
      right.release();
      expect(returning.recorder.snapshot().summary).toMatchObject({ discarded: 1, stale: 1 });
      revision++;
      const cached = proceduralBuild('NoiseTexture2D', plan);
      if (cached?.status !== 'ready') throw new Error('expected the cached image');
      expect(cached.texture).toBe(sheet);
      const release = returning.hold(cached.texture);
      expect(release).toBeDefined();
      const pixels = crop.image.data!;
      const owner = returning.upload(pixels.buffer, pixels.byteLength, performance.now(), performance.now());
      expect(owner?.revision).toBe(3);
      returning.begin(8);
      returning.sample(owner!);
      returning.drawn(revision);
      release!();
      drop?.();
      await Promise.resolve();
      const report = returning.recorder.snapshot(true);
      expect(report.summary).toMatchObject({ jobs: 1, attempts: 1, discarded: 0, stale: 1, uploads: 1 });
      expect(report.jobs[0]!.deliveries).toMatchObject([
        { revision: 1, deliveredMs: null, staleMs: expect.any(Number), firstFrame: null },
        { revision: 3, staleMs: null, firstFrame: 8, uploads: 1 },
      ]);
      expect(report.uploads).toMatchObject([{ view: returning.id, delivery: 1, revision: 3 }]);
      for (const other of [unrelated, new JobRecorder(() => revision).view()]) {
        expect(other.hold(sheet)).toBeUndefined();
        expect(other.hold(crop)).toBeUndefined();
        expect(other.recorder.snapshot().jobs).toEqual([]);
      }
    }
  );

  it('excludes a shared build started before the recording, even at the same clock tick', async () => {
    const clock = { ...manualClock(), timeOrigin: 1 };
    const active = new JobRecorder(() => 2, clock);
    const worker = new FakeWorker();
    const runner = new WorkerJobRunner({ createWorker: () => worker });
    const started = pending().start(runner, active.view());
    const restarted = new JobRecorder(() => 2, clock);
    const view = restarted.view();
    const joined = pending().start(runner, view);
    started.release();
    await vi.waitFor(() => expect(worker.held).toHaveLength(1));
    worker.respond();
    const texture = (await joined.settled)!;
    joined.interest!.delivered(texture);
    joined.release();
    expect(view.hold(texture)).toBeUndefined();
    expect(active.snapshot().summary.jobs).toBe(1);
    expect(restarted.snapshot(true)).toMatchObject({ jobs: [], uploads: [], overflow: 0 });
  });

  it('keeps the sync request when React commits the first holder in a later task', async () => {
    const clock = manualClock();
    const recorder = new JobRecorder(() => 2, { ...clock, timeOrigin: 500 });
    const view = recorder.view();
    const texture = pending().buildNow!(WORKER_JOBS, view) as THREE.DataTexture;
    clock.advance(4);
    await Promise.resolve();
    expect(recorder.snapshot().summary.stale).toBe(0);
    clock.advance(7);
    const release = view.hold(texture)!;
    const use = view.upload(texture.image.data!.buffer, 4, 11, 11)!;
    clock.advance(2);
    view.begin(1);
    view.sample(use);
    view.drawn(2);
    release();
    await Promise.resolve();
    expect(recorder.snapshot().jobs[0]!.deliveries).toMatchObject([
      { requestedMs: 0, deliveredMs: 0, staleMs: null, frameMs: 13 },
    ]);
  });

  it.each([3, 5])('keeps abandoned uploads when a cached image returns at revision %i', async (restored) => {
    let revision = 3;
    const clock = manualClock();
    const recorder = new JobRecorder(() => revision, { ...clock, timeOrigin: 500 });
    const view = recorder.view();
    const texture = pending().buildNow!(WORKER_JOBS, view) as THREE.DataTexture;
    const release = view.hold(texture)!;
    release();
    const retained = view.hold(texture)!;
    await Promise.resolve();
    const submit = () => view.upload(texture.image.data!.buffer, 4, clock.now(), clock.now());
    clock.advance(5);
    for (let i = 0; i < 3; i++) submit();
    retained();
    await Promise.resolve();
    expect(recorder.snapshot().summary).toMatchObject({ jobs: 1, stale: 1, discarded: 1, uploads: 3 });
    revision = restored;
    clock.advance(3000);
    const drop = view.hold(texture)!;
    const use = submit()!;
    for (let i = 1; i < 20; i++) expect(submit()).toBe(use);
    clock.advance(15);
    view.begin(9);
    view.sample(use);
    view.drawn(revision);
    drop();
    await Promise.resolve();
    revision++;
    expect(view.hold(texture)).toBeUndefined();
    expect(submit()).toBe(use);
    const report = recorder.snapshot(true);
    expect(report.summary).toMatchObject({ jobs: 1, attempts: 1, stale: 1, discarded: 0, uploads: 24 });
    expect(report.jobs[0]!.deliveries).toMatchObject([
      { index: 0, revision: 3, requestedMs: 0, staleMs: 5, uploads: 3, frameMs: null },
      { index: 1, revision: restored, requestedMs: 3005, staleMs: null, uploads: 21, frameMs: 3020 },
    ]);
    expect(report.uploads!.map((event) => event.delivery)).toEqual([
      ...Array(3).fill(0),
      ...Array(21).fill(1),
    ]);
  });

  it.each([3, 5])('credits a resident texture only on its return draw at revision %i', async (restored) => {
    let revision = 3;
    const clock = manualClock();
    const recorder = new JobRecorder(() => revision, { ...clock, timeOrigin: 500 });
    const view = recorder.view();
    const { select, draw, restore } = sampler(view);
    const texture = pending().buildNow!(WORKER_JOBS, view) as THREE.DataTexture;
    const slot = {};
    const release = view.hold(texture, slot)!;
    select();
    const { data, width, height } = texture.image;
    const half = (width * height) >> 1;
    view.uploads.submit(data, half, 1, 2);
    view.uploads.submit(data, width * height - half, 3, 4);
    clock.advance(5);
    release();
    await Promise.resolve();
    expect(recorder.snapshot().summary).toMatchObject({ discarded: 1, stale: 1, uploads: 2 });
    draw(6, revision);
    revision = restored;
    clock.advance(10);
    const first = view.hold(texture, restored === 3 ? slot : {})!;
    const second = view.hold(texture, {})!;
    first();
    await Promise.resolve();
    draw(7, revision, 0);
    expect(recorder.snapshot().jobs[0]!.deliveries[1]!.frameMs).toBeNull();
    draw(8, null);
    const report = view.frameSnapshot(true);
    clock.advance(2);
    view.drawn(revision);
    second();
    await Promise.resolve();
    expect(report).toEqual(recorder.snapshot(true));
    expect(report.summary).toMatchObject({
      jobs: 1,
      discarded: 0,
      stale: 1,
      uploads: 2,
      uploadBytes: data!.byteLength,
    });
    expect(report.jobs[0]!.deliveries).toMatchObject([
      { revision: 3, staleMs: 5, uploads: 2, frameMs: null },
      { revision, requestedMs: 15, staleMs: null, uploads: 0, firstFrame: 8, frameMs: 17, uploadDelivery: 0 },
    ]);
    expect(report.uploads!.map((event) => event.delivery)).toEqual([0, 0]);
    revision++;
    expect(view.hold(texture, slot)).toBeUndefined();
    draw(9, revision);
    restore();
    expect(recorder.snapshot().jobs).toEqual(report.jobs);
  });

  it('keeps the latest submission on a resumed or replaced texture and isolates each view', async () => {
    const recorder = new JobRecorder(() => 1);
    const view = recorder.view();
    const other = recorder.view();
    const { select, draw, restore } = sampler(view);
    const texture = pending().buildNow!(WORKER_JOBS, view) as THREE.DataTexture;
    const drop = view.hold(texture)!;
    select();
    const pixels = texture.image.data!;
    view.uploads.submit(pixels, 1, 0, 1);
    drop();
    await Promise.resolve();
    const release = view.hold(texture)!;
    const stop = other.hold(texture)!;
    const isolated = sampler(other);
    isolated.draw(1, 1);
    isolated.restore();
    view.uploads.submit(new Uint8Array(4), 1, 1, 2);
    draw(2, 1);
    expect(recorder.snapshot().jobs[0]!.deliveries.map((use) => use.firstFrame)).toEqual([null, null, null]);
    select();
    view.uploads.submit(pixels, 1, 2, 3);
    draw(3, 1);
    restore();
    release();
    stop();
    await Promise.resolve();
    const report = recorder.snapshot(true);
    expect(report.jobs[0]!.deliveries).toMatchObject([
      { view: view.id, firstFrame: null, uploads: 1 },
      { view: view.id, firstFrame: 3, uploads: 1 },
      { view: other.id, firstFrame: null, uploads: 0 },
    ]);
    expect(report.jobs[0]!.deliveries[1]!.uploadDelivery).toBeUndefined();
    expect(report.uploads!.map((event) => event.delivery)).toEqual([0, 1]);
  });

  it.each([
    ['reuse', true],
    ['replay', true],
    ['other unit', true],
    ['skipped again', false],
    ['material', false],
    ['version', false],
    ['program', false],
    ['frame', false],
    ['another texture', false],
    ['outside draw', false],
    ['overwritten pixels', false],
    ['released', false],
    ['restored', false],
  ] as const)('tracks a direct sampler bound by a skipped draw on %s', async (action, shown) => {
    const recorder = new JobRecorder(() => 1);
    const view = recorder.view();
    const texture = pending().buildNow!(WORKER_JOBS, view) as THREE.DataTexture;
    const release = view.hold(texture)!;
    const { select, restore, renderer, useProgram } = sampler(view);
    const other = {} as WebGLTexture;
    const material = new THREE.MeshBasicMaterial();
    const program = {} as WebGLProgram;
    const begin = (drawn = material, active = program) => {
      view.uploads.begin(0, new THREE.Object3D(), drawn);
      renderer.state.useProgram(active);
    };
    select();
    view.uploads.submit(texture.image.data, 1, 0, 1);
    view.begin(3);
    begin();
    select();
    view.uploads.end(0, false);
    begin();
    view.uploads.end(0, false);
    expect(view.frameSnapshot(false).jobs[0]!.deliveries[0]!.firstFrame).toBeNull();

    if (action === 'version') material.needsUpdate = true;
    if (action === 'frame') view.begin(4);
    if (action === 'outside draw') select(other);
    if (action === 'overwritten pixels') view.uploads.submit(new Uint8Array(4), 1, 2, 3);
    if (action === 'restored') renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    if (action === 'released') {
      release();
      await Promise.resolve();
    }
    begin(
      action === 'material' ? new THREE.MeshBasicMaterial() : material,
      action === 'program' ? {} : program
    );
    if (action === 'another texture') select(other);
    if (action === 'other unit') select(other, 1);
    const replayed = action === 'replay';
    view.uploads.end(replayed || action === 'skipped again' ? 0 : 1, replayed);
    view.drawn(1);
    expect(recorder.snapshot().jobs[0]!.deliveries[0]).toMatchObject({
      uploads: 1,
      firstFrame: shown ? 3 : null,
    });
    restore();
    expect(renderer.state.useProgram).toBe(useProgram);
    if (action !== 'released') release();
  });

  it('reuses an atlas binding only for consecutive draws of the same program in one frame', () => {
    const recorder = new JobRecorder(() => 1);
    const view = recorder.view();
    const texture = pending().buildNow!(WORKER_JOBS, view) as THREE.DataTexture;
    const release = view.hold(texture)!;
    const { select, restore } = sampler(view);
    const material = new THREE.MeshBasicMaterial();
    const object = new THREE.Object3D();
    const atlas = { __webglTexture: {} as WebGLTexture };
    const submit = (action: 'bind' | 'overwrite' | 'reuse') => {
      view.uploads.atlasDraw(object, material);
      if (action !== 'bind')
        view.uploads.include(view.uploads.source(texture.image.data!.buffer), atlas, 'light-atlas');
      view.uploads.begin(0, object, material);
      if (action !== 'reuse') select(atlas.__webglTexture);
      if (action === 'overwrite') select();
      view.uploads.end(1, false);
    };
    view.begin(1);
    submit('overwrite');
    submit('reuse');
    submit('bind');
    material.needsUpdate = true;
    submit('reuse');
    submit('bind');
    view.drawn(1);
    view.begin(2);
    submit('reuse');
    view.drawn(1);
    const delivery = () => recorder.snapshot().jobs[0]!.deliveries[0]!;
    expect(delivery().firstFrame).toBeNull();
    view.begin(3);
    submit('bind');
    submit('reuse');
    view.drawn(1);
    expect(delivery()).toMatchObject({ firstFrame: 3, frameSource: 'light-atlas', uploads: 0 });
    restore();
    release();
  });

  it.each([true, false])('prefers the direct draw in its view with atlasFirst = %s', async (atlasFirst) => {
    const recorder = new JobRecorder(() => 1);
    const direct = recorder.view();
    const atlas = recorder.view();
    const texture = pending().buildNow!(WORKER_JOBS, direct) as THREE.DataTexture;
    const { buffer } = texture.image.data!;
    const old = direct.hold(texture)!;
    const uploaded = direct.upload(buffer, 4, 0, 1)!;
    old();
    await Promise.resolve();
    const release = direct.hold(texture)!;
    const stop = atlas.hold(texture)!;
    const separate = new JobRecorder(() => 1).view();
    expect(separate.atlasSource(buffer)).toBeUndefined();
    expect(recorder.view().atlasSource(buffer)).toBeUndefined();
    expect(direct.atlasSource(buffer)).toBe(uploaded);
    direct.begin(2);
    direct.sample(uploaded, atlasFirst ? 'light-atlas' : undefined);
    direct.sample(uploaded, atlasFirst ? undefined : 'light-atlas');
    direct.drawn(1);
    atlas.begin(3);
    atlas.sample(atlas.atlasSource(buffer)!, 'light-atlas');
    atlas.drawn(1);
    release();
    stop();
    await Promise.resolve();
    const report = recorder.snapshot(true);
    const uses = report.jobs[0]!.deliveries;
    expect(uses).toMatchObject([
      { view: direct.id, firstFrame: null, uploads: 1 },
      { view: direct.id, firstFrame: 2, uploads: 0, uploadDelivery: 0 },
      { view: atlas.id, firstFrame: 3, uploads: 0, frameSource: 'light-atlas' },
    ]);
    expect(uses[1]!.frameSource).toBeUndefined();
    expect(uses[2]!.uploadDelivery).toBeUndefined();
    expect(report.summary).toMatchObject({ uploads: 1, uploadBytes: 4, discarded: 0 });
  });

  it('keeps using a live holder when a later request for the same pending build goes stale', async () => {
    let revision = 1;
    const recorder = new JobRecorder(() => revision);
    const view = recorder.view();
    const trace = view.create('noise-texture-3d', {})!;
    const left = view.interest();
    left.start(trace);
    revision++;
    const right = view.interest();
    right.start(trace);
    const image = new Uint8Array(8);
    const texture = new THREE.Data3DTexture(image, 2, 2, 2);
    left.delivered(texture);
    right.delivered(texture);
    right.release();
    await Promise.resolve();
    expect(view.upload(image.buffer, 8, 0, 1)?.revision).toBe(1);
    revision++;
    const late = view.interest();
    late.start(trace);
    late.delivered(texture);
    expect(recorder.snapshot().jobs[0]!.deliveries).toMatchObject([
      { revision: 1, uploads: 1, staleMs: null },
      { revision: 2, uploads: 0, staleMs: expect.any(Number) },
    ]);
    left.release();
    late.release();
  });

  it('preserves slot ownership when two commits arrive in reverse request order', async () => {
    let revision = 1;
    const clock = manualClock();
    const recorder = new JobRecorder(() => revision, { ...clock, timeOrigin: 500 });
    const view = recorder.view();
    const trace = view.create('noise-texture-3d', {})!;
    const first = view.interest();
    const firstSlot = {};
    first.start(trace);
    clock.advance(2);
    revision++;
    const second = view.interest();
    const secondSlot = {};
    second.start(trace);
    const image = new Uint8Array(8);
    const texture = new THREE.Data3DTexture(image, 2, 2, 2);
    clock.advance(3);
    first.delivered(texture, firstSlot);
    second.delivered(texture, secondSlot);
    await Promise.resolve();
    second.release();
    const dropSecond = view.hold(texture, secondSlot)!;
    await Promise.resolve();
    first.release();
    const dropFirst = view.hold(texture, firstSlot)!;
    await Promise.resolve();
    const owner = view.upload(image.buffer, 8, 5, 6)!;
    clock.advance(2);
    dropFirst();
    await Promise.resolve();
    view.begin(8);
    view.sample(owner);
    const report = view.frameSnapshot(true);
    clock.advance(1);
    view.drawn(revision);
    dropSecond();
    await Promise.resolve();
    expect(report.jobs[0]!.deliveries).toMatchObject([
      { requestedMs: 0, revision: 1, staleMs: 7, uploads: 1, frameMs: null },
      { requestedMs: 2, revision: 2, staleMs: null, uploads: 0, uploadDelivery: 0, frameMs: 8 },
    ]);
    expect(report).toEqual(recorder.snapshot(true));
  });

  it.each([false, true])('the draw holds just its own request with padding = %s', async (padded) => {
    let revision = 1;
    const recorder = new JobRecorder(() => revision);
    const view = recorder.view();
    const sheet = new THREE.DataTexture(new Uint8Array(16), 2, 2);
    const noise = view.create('noise-texture-2d', {})!;
    const first = view.interest();
    first.start(noise);
    revision++;
    const second = view.interest();
    second.start(noise);
    const left = {};
    const right = {};
    first.delivered(sheet, left);
    second.delivered(sheet, right);
    let texture: THREE.Texture = topDownTexture(sheet);
    if (padded) {
      const trace = view.create('padded-atlas', { pixels: texture.image }, texture)!;
      texture = new THREE.DataTexture(new Uint8Array(64), 4, 4);
      view.delivered(texture, trace, undefined, right);
    }
    const release = view.holdDraw(texture, right)!;
    expect(recorder.view().holdDraw(texture, right)).toBeUndefined();
    first.release();
    second.release();
    await Promise.resolve();
    expect(view.holdDraw(sheet, left)).toBeUndefined();
    expect(recorder.snapshot().jobs[0]!.deliveries).toMatchObject([
      { revision: 1, staleMs: expect.any(Number) },
      { revision: 2, staleMs: null },
    ]);
    release();
    await Promise.resolve();
    expect(view.holdDraw(texture, right)).toBeUndefined();
    expect(recorder.snapshot().summary).toMatchObject({ jobs: padded ? 2 : 1, uploads: 0 });
    expect(recorder.snapshot().jobs.every((job) => job.deliveries.every((d) => d.staleMs !== null))).toBe(
      true
    );
  });

  it('binds all mip levels separately for two scenes that joined a single build', async () => {
    const recorders = [new JobRecorder(() => 4), new JobRecorder(() => 6)];
    const views = recorders.map((recorder) => recorder.view());
    const runner = new WorkerJobRunner();
    const handles = views.map((view) => pending().start(runner, view));
    const textures = await Promise.all(handles.map((h) => h.settled));
    expect(textures[0]).toBe(textures[1]);
    const levels = WORKER_JOBS['noise-texture-2d'].run(field).levels;
    const total = levels.reduce((sum, level) => sum + level.data.byteLength, 0);
    for (const [index, view] of views.entries()) {
      const handle = handles[index]!;
      const built = textures[index]!;
      handle.interest!.delivered(built);
      handle.release();
      const { select, draw, restore } = sampler(view);
      select();
      for (const { data, width, height } of (built as THREE.DataTexture).mipmaps as typeof levels)
        view.uploads.submit(data, width * height, 30, 31);
      draw(index + 3, view.recorder.revision());
      restore();
      const sample = view.recorder.snapshot(true);
      expect(sample.uploads).toHaveLength(levels.length);
      expect(sample.summary).toMatchObject({
        jobs: 1,
        attempts: 1,
        uploads: levels.length,
        uploadBytes: total,
      });
      expect(sample.jobs[0]!.deliveries).toMatchObject([
        { view: view.id, firstFrame: index + 3, uploadCpuMs: levels.length },
      ]);
    }
    expect(recorders[0]!.snapshot().jobs[0]!.id).toBe(recorders[1]!.snapshot().jobs[0]!.id);
  });

  it('tracks a cached crop across two recorders without exposing either job to a later one', async () => {
    const views = [new JobRecorder(() => 1).view(), new JobRecorder(() => 2).view()];
    const runner = new WorkerJobRunner();
    const handles = views.map((view) => pending().start(runner, view));
    const atlas = decodeAtlasTexture({ region: 'Rect2(2, 2, 8, 4)' });
    let previous: THREE.Texture | undefined;
    for (const [i, view] of views.entries()) {
      const handle = handles[i]!;
      const sheet = (await handle.settled)! as THREE.DataTexture;
      handle.interest!.delivered(sheet);
      const crop = resolveAtlasTexture(atlas, sheet)!.texture;
      if (previous) expect(crop).toBe(previous);
      previous = crop;
      const { select, restore, draw } = sampler(view);
      select();
      const shown = i ? topDownTexture(crop) : crop;
      const levels = shown.mipmaps as { data: Uint8Array; width: number; height: number }[];
      expect(levels).toHaveLength(4);
      for (const { data, width, height } of levels) view.uploads.submit(data, width * height, 30, 31);
      draw(i + 1, i + 1);
      select({} as WebGLTexture);
      view.uploads.submit(sheet.image.data, sheet.image.width * sheet.image.height, 32, 33);
      select({} as WebGLTexture);
      view.uploads.submit(new Uint8Array(levels[0]!.data), 32, 34, 35);
      restore();
      handle.release();
      const report = view.recorder.snapshot(true);
      expect(report.uploads!.map((event) => event.bytes)).toEqual([128, 32, 8, 4, 33 * 17 * 4]);
      expect(report.jobs[0]!.deliveries).toMatchObject([
        { view: view.id, firstFrame: i + 1, uploads: 5, staleMs: null },
      ]);
      const restarted = new JobRecorder(() => 3).view();
      expect(restarted.hold(crop)).toBeUndefined();
      expect(restarted.upload(levels[0]!.data.buffer, 128, 36, 37)).toBeNull();
      expect(restarted.recorder.snapshot().jobs).toEqual([]);
    }
  });

  it('follows replacement texels through a refilled shader copy and frozen animated frame', () => {
    const recorder = new JobRecorder(() => 1);
    const view = recorder.view();
    const source = new THREE.DataTexture(new Uint8Array(16), 2, 2);
    const first = view.create('noise-texture-2d', {})!;
    view.delivered(source, first);
    const copy = topDownTexture(source) as THREE.DataTexture;
    const before = copy.image.data!.buffer;
    const second = view.create('noise-texture-2d', {})!;
    source.image.data = new Uint8Array(16);
    source.needsUpdate = true;
    view.delivered(source, second);
    expect(topDownTexture(source)).toBe(copy);
    expect(recorder.source(before)).toBe(first);
    expect(recorder.source(copy.image.data!.buffer)).toBe(second);
    const { players, player, gl } = animatedTexture('pause = true');
    player.setImage(0, { rid: source, size: { width: 2, height: 2 } });
    const release = players.retain(player, { drawBase: true });
    const stop = players.holdAtlas(player.proxy);
    players.draw(gl, 0, true);
    const frozen = player.atlas.currentPixels as THREE.DataTexture;
    expect(frozen.image.data).not.toBe(source.image.data);
    expect(recorder.source(frozen.image.data!.buffer)).toBe(second);
    stop();
    release();
  });

  it('counts measured work discarded after a reply without retaining a view as a callback', async () => {
    const clock = manualClock();
    const recorder = new JobRecorder(() => 1, { ...clock, timeOrigin: 50 });
    const interest = recorder.view().interest();
    const trace = recorder.create('noise-texture-3d', {})!;
    interest.start(trace);
    trace.start('in-thread', 0);
    clock.advance(4);
    trace.execute();
    clock.advance(9);
    trace.finish('success', { texels: new Uint8Array(1) });
    interest.release();
    await Promise.resolve();
    expect(recorder.snapshot().summary).toMatchObject({
      stale: 1,
      discarded: 1,
      discardedMs: 9,
      discardedInFlightMs: 13,
      discardedUnmeasured: 0,
    });
  });

  it('charges the sampled texture only and waits for a real draw and a reported view frame', () => {
    const recorder = new JobRecorder(() => 2);
    const view = recorder.view();
    const image = new Uint8Array(8);
    const trace = view.create('noise-texture-3d', {})!;
    const request = view.interest();
    request.start(trace);
    request.delivered(new THREE.Data3DTexture(image, 2, 2, 2));
    const { select, restore, draw, renderer, bind } = sampler(view);
    select();
    view.uploads.submit(image, 8, 20, 23);
    select({} as WebGLTexture);
    view.uploads.submit(new Uint8Array(128), 32, 25, 29);
    draw(1, null);
    view.begin(2);
    view.drawn(2);
    draw(3, 2, 0);
    const report = recorder.snapshot(true);
    expect(report.summary).toMatchObject({ uploads: 1, uploadBytes: 8 });
    expect(report.uploads).toEqual([
      { job: trace.record.id, delivery: 0, view: view.id, revision: 2, atMs: 20, bytes: 8, cpuMs: 3 },
    ]);
    expect(report.jobs[0]!.deliveries[0]).toMatchObject({ firstFrame: null, frameMs: null, uploadCpuMs: 3 });
    draw(4, 3, 0, true);
    draw(5, 4);
    expect(recorder.snapshot().jobs[0]!.deliveries[0]).toMatchObject({ firstFrame: 4, frameRevision: 3 });
    restore();
    expect(renderer.state.bindTexture).toBe(bind);
  });

  it('bounds jobs, view requests and detailed uploads independently, reporting dropped entries', () => {
    const recorder = new JobRecorder(() => 0);
    const view = recorder.view();
    const trace = view.create('noise-texture-2d', {})!;
    const use = recorder.request(trace, view.id, 0, 0)!;
    for (let i = 0; i < 512; i++) {
      view.create('noise-texture-2d', {});
      recorder.request(trace, view.id, i + 1, i);
    }
    for (let i = 0; i < 4097; i++) recorder.upload(trace.record.id, use, 1, i, i);
    const report = recorder.snapshot(true);
    expect(report.overflow).toBe(3);
    expect(report.jobs).toHaveLength(512);
    expect(report.jobs[0]!.deliveries).toHaveLength(512);
    expect(report.summary.uploadBytes).toBe(4097);
    expect(report.uploads).toHaveLength(4096);
  });
});
