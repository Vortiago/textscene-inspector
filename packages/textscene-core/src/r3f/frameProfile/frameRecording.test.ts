import { DEFAULT_QUALITY } from '@textscene/utils/viewShow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  drawsWithout,
  recordFrames,
  recordFramesThenDraws,
  startFrameCount,
  withFrameStep,
  type FrameProfile,
} from './frameProfile';
import type { FrameRecording } from './frameStats';
import {
  addDrawGpuTime,
  DrawSources,
  Recording,
  RecordingStalledError,
  timeEachBlit,
  timeEachDraw,
} from './frameRecording';
import { replayHooksOf } from '../../shaders/pipeline/passReplay';
import { JobRecorder, JobView } from './jobRecorder';
import { OverlaySeat } from '../SpaceAnchoredObject';
import { createViewStatusStore } from '../viewStatus/viewStatus';
import { runIssueUrl } from './runIssue/runIssue';
import {
  cpuOnlyRenderer,
  FRAME_INTERVAL_MS,
  FRAMES_PER_WINDOW,
  manualClock,
  startFrameProfile,
  timerContext,
} from './frameProfile.testkit';

/** Every profile a test starts, stopped after it so `recordFrames` reaches none of another test's. */
const started: FrameProfile[] = [];

afterEach(() => {
  for (const profile of started.splice(0)) profile.stop();
});

function timed(renderer: THREE.WebGLRenderer, now: () => number = () => 0): FrameProfile {
  const profile = startFrameProfile(renderer, () => {}, now);
  started.push(profile);
  return profile;
}

/** Runs `count` frames of `profile`, from frame `first`, each running `frame`. */
function runFrames(profile: FrameProfile, first: number, count: number, frame: () => void = () => {}): void {
  for (let index = first; index < first + count; index++) {
    profile.beginFrame(index * FRAME_INTERVAL_MS);
    frame();
    profile.endFrame();
  }
}

/** A renderer with a GPU timer whose draw calls each take `drawMs` of GPU time. */
function drawingRenderer(drawMs: number) {
  const gpu = timerContext();
  const renderer = gpu.renderer;
  renderer.renderBufferDirect = () => gpu.advanceGpu(drawMs);
  return { gpu, renderer };
}

const WHOLE_GEOMETRY: THREE.GeometryGroup = { start: 0, count: Infinity };

function draw(renderer: THREE.WebGLRenderer, object: THREE.Object3D, material: THREE.Material): void {
  const camera = new THREE.Camera();
  renderer.renderBufferDirect(
    camera,
    new THREE.Scene(),
    new THREE.BufferGeometry(),
    material,
    object,
    WHOLE_GEOMETRY
  );
}

function steady(ms: number) {
  return { medianMs: ms, lowMs: ms, highMs: ms };
}

function named<T extends THREE.Object3D | THREE.Material>(thing: T, name: string): T {
  thing.name = name;
  return thing;
}

describe('job recording in a frame profile', () => {
  it('continues the view frame sequence after replacing the stage and its renderer', async () => {
    const clock = manualClock();
    const recorder = new JobRecorder(() => 3, { ...clock, timeOrigin: 10 });
    const jobs = recorder.view();
    const stage = () => {
      const renderer = cpuOnlyRenderer();
      Object.assign(renderer, { state: { bindTexture: vi.fn() } });
      const profile = startFrameCount(renderer, () => {}, clock.now, undefined, jobs);
      started.push(profile);
      return profile;
    };
    const use = () => recorder.request(recorder.create('noise-texture-2d', {})!, jobs.id, 3, 0)!;
    const first = stage();
    const old = use();
    const joined = use();
    runFrames(first, 0, 1, () => jobs.sample(old));
    jobs.drawn(3);
    runFrames(first, 1, 1, () => jobs.sample(joined));
    const pending = jobs.frameSnapshot(false);
    first.stop();
    const next = stage();
    const current = use();
    runFrames(next, 0, 1, () => {
      jobs.sample(joined);
      jobs.sample(current);
    });
    clock.advance(1);
    jobs.drawn(3);
    expect([old.firstFrame, joined.firstFrame, current.firstFrame]).toEqual([1, 3, 3]);
    expect(joined.frameMs).toBe(current.frameMs);
    await Promise.resolve();
    expect(pending.jobs[1]!.deliveries[0]!.firstFrame).toBeNull();
  });

  it.each(['real', 'held', 'blank'])(
    'publishes a coherent job snapshot after a %s last draw',
    async (draw) => {
      const renderer = cpuOnlyRenderer();
      Object.assign(renderer, { state: { bindTexture: vi.fn() } });
      const clock = manualClock();
      const recorder = new JobRecorder(() => 3, { ...clock, timeOrigin: 10 });
      const jobs = recorder.view();
      const store = createViewStatusStore();
      const announcements: (number | null | undefined)[] = [];
      store.subscribe(() =>
        announcements.push(store.status().frame?.jobs?.jobs[0]?.deliveries[0]?.firstFrame)
      );
      const profile = startFrameCount(renderer, store.frameMeasured, clock.now, undefined, jobs);
      started.push(profile);
      profile.startTimings();
      const trace = recorder.create('noise-texture-2d', {})!;
      const use = recorder.request(trace, jobs.id, 3, 0)!;
      recorder.upload(trace.record.id, use, 4, 0, 0);
      runFrames(profile, 0, FRAMES_PER_WINDOW - 1);
      runFrames(profile, FRAMES_PER_WINDOW - 1, 1, () => {
        if (draw !== 'blank') jobs.sample(use);
      });
      clock.advance(2);
      if (draw !== 'held') jobs.drawn(3);
      recorder.create('noise-texture-3d', {});
      runFrames(profile, FRAMES_PER_WINDOW, 1, () => jobs.sample(use));
      jobs.drawn(3);
      await Promise.resolve();
      const report = store.status().frame!.jobs!;
      expect(announcements).toEqual([draw === 'real' ? FRAMES_PER_WINDOW : null]);
      expect(report.jobs).toHaveLength(1);
      expect(report.jobs[0]!.deliveries[0]!.firstFrame).toBe(announcements[0]);
      expect(report.endMs).toBe(draw === 'real' ? 2 : 0);
    }
  );

  it('counts uploads and draws once through a start, restart and stop inside a draw recording', async () => {
    const renderer = cpuOnlyRenderer();
    const gl = renderer.getContext();
    const upload = (gl.texSubImage2D = vi.fn());
    const bind = vi.fn();
    const direct = (renderer.renderBufferDirect = vi.fn());
    Object.assign(renderer, { state: { bindTexture: bind } });
    const profile = timed(renderer);
    const timedUpload = gl.texSubImage2D;
    const recorded = recordFrames({ frames: 4, draws: true });
    const first = new JobRecorder(() => 1).view();
    const next = new JobRecorder(() => 1).view();
    for (const [i, view] of [undefined, first, next, undefined].entries()) {
      profile.setJobs(view);
      expect(gl.texSubImage2D).toBe(timedUpload);
      runFrames(profile, i, 1, () => {
        const bytes = new Uint8Array(4);
        const interest = view?.interest();
        interest?.start(view?.create('noise-texture-2d', {}));
        interest?.delivered(new THREE.DataTexture(bytes, 1, 1));
        renderer.state.bindTexture(0, {} as WebGLTexture);
        gl.texSubImage2D(0, 0, 0, 0, 1, 1, 0, 0, bytes);
        draw(renderer, new THREE.Mesh(), new THREE.MeshBasicMaterial());
      });
    }
    expect((await recorded)[0]).toMatchObject({
      timings: { uploadsPerFrame: 1, uploadedTexelsPerFrame: 1 },
      draws: [{ callsPerFrame: 1 }],
    });
    expect(upload).toHaveBeenCalledTimes(4);
    expect(direct).toHaveBeenCalledTimes(4);
    expect(first.recorder.snapshot().summary.uploads).toBe(1);
    expect(next.recorder.snapshot().summary.uploads).toBe(1);
    expect(renderer.state.bindTexture).toBe(bind);
    expect(renderer.renderBufferDirect).toBe(direct);
    profile.stopTimings();
    expect(gl.texSubImage2D).toBe(upload);
    expect(replayHooksOf(renderer).brackets).toBeNull();
  });

  it.each([false, true])(
    'includes the last frame reported after the profiler with waitForGpu=%s',
    async (waitForGpu) => {
      const gpu = timerContext();
      const renderer = gpu.renderer;
      Object.assign(renderer, { state: { bindTexture: vi.fn() } });
      const clock = manualClock();
      const recorder = new JobRecorder(() => 3, { ...clock, timeOrigin: 10 });
      const jobs = recorder.view();
      const profile = startFrameCount(renderer, () => {}, clock.now, undefined, jobs);
      started.push(profile);
      profile.startTimings();
      const trace = recorder.create('noise-texture-2d', {})!;
      const use = recorder.request(trace, jobs.id, 3, 0)!;
      recorder.upload(trace.record.id, use, 4, 0, 0);
      const recorded = recordFrames({ frames: 2, waitForGpu });
      runFrames(profile, 0, 1);
      runFrames(profile, 1, 1, () => jobs.sample(use));
      clock.advance(2);
      jobs.drawn(3);
      recorder.create('noise-texture-3d', {});
      clock.advance(3);
      gpu.resolve();
      runFrames(profile, 2, 1);
      const report = (await recorded)[0]!.jobs!;
      expect(report.endMs).toBe(2);
      expect(report.jobs).toHaveLength(1);
      expect(report.jobs[0]!.deliveries).toMatchObject([{ firstFrame: 2, frameRevision: 3, frameMs: 2 }]);
    }
  );

  it('gives no credit for a final held frame even if a later draw succeeds before the GPU returns', async () => {
    const gpu = timerContext();
    const renderer = gpu.renderer;
    Object.assign(renderer, { state: { bindTexture: vi.fn() } });
    const recorder = new JobRecorder(() => 3);
    const jobs = recorder.view();
    const profile = startFrameCount(renderer, () => {}, undefined, undefined, jobs);
    started.push(profile);
    profile.startTimings();
    const trace = recorder.create('noise-texture-2d', {})!;
    const use = recorder.request(trace, jobs.id, 3, 0)!;
    const recorded = recordFrames({ frames: 2, waitForGpu: true });
    runFrames(profile, 0, 3, () => jobs.sample(use));
    jobs.drawn(3);
    gpu.resolve();
    runFrames(profile, 3, 1);
    const report = (await recorded)[0]!.jobs!;
    expect(report.jobs[0]!.deliveries[0]!.firstFrame).toBeNull();
    expect(recorder.snapshot().jobs[0]!.deliveries[0]!.firstFrame).toBe(3);
  });

  it('uses the new sampler state after WebGL restoration and releases every hook on stop', () => {
    const renderer = cpuOnlyRenderer();
    const gl = renderer.getContext();
    const upload = (gl.texSubImage2D = vi.fn());
    Object.assign(gl, { TEXTURE0: 0x84c0 });
    const storage = {} as WebGLTexture;
    const select = () => renderer.state.bindTexture(0, storage, gl.TEXTURE0);
    const original = { bindTexture: vi.fn() };
    const firstBind = original.bindTexture;
    Object.assign(renderer, { state: original });
    renderer.renderBufferDirect = () => {
      select();
      renderer.info.render.calls++;
    };
    const recorder = new JobRecorder(() => 3);
    const jobs = recorder.view();
    const profile = startFrameCount(renderer, () => {}, undefined, undefined, jobs);
    started.push(profile);
    const bind = vi.fn();
    Object.assign(renderer, { state: { bindTexture: bind } });
    const restored = () => renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    restored();
    restored();
    expect(original.bindTexture).toBe(firstBind);
    const image = new Uint8Array(4);
    const request = jobs.interest();
    request.start(jobs.create('noise-texture-2d', {}));
    request.delivered(new THREE.DataTexture(image, 1, 1));
    const submit = () => {
      select();
      gl.texSubImage2D(0, 0, 0, 0, 1, 1, 0, 0, image);
    };
    submit();
    runFrames(profile, 0, 1, () => draw(renderer, new THREE.Mesh(), new THREE.MeshBasicMaterial()));
    jobs.drawn(3);
    const first = recorder.snapshot().jobs[0]!.deliveries[0]!;
    expect(first).toMatchObject({ firstFrame: 1, uploads: 1, uploadBytes: 4 });
    expect(bind).toHaveBeenCalledTimes(2);
    restored();
    submit();
    expect(recorder.snapshot().jobs[0]!.deliveries[0]).toMatchObject({
      firstFrame: 1,
      uploads: 2,
      lastUploadAtFrameMs: first.lastUploadMs,
    });
    profile.stop();
    restored();
    expect(renderer.state.bindTexture).toBe(bind);
    expect(gl.texSubImage2D).toBe(upload);
  });

  it('keeps the replacement upload hook when the previous profile stops twice', () => {
    const renderer = cpuOnlyRenderer();
    const gl = renderer.getContext();
    gl.texSubImage2D = vi.fn();
    const original = gl.texSubImage2D;
    Object.assign(renderer, { state: { bindTexture: vi.fn() } });
    const recorder = new JobRecorder(() => 7);
    const mount = () => startFrameCount(renderer, () => {}, undefined, undefined, recorder.view());
    const first = mount(),
      second = mount();
    started.push(second);
    const replacement = gl.texSubImage2D;
    expect(replacement).not.toBe(original);
    first.stop();
    expect(gl.texSubImage2D).toBe(replacement);
    second.stop();
    expect(gl.texSubImage2D).toBe(original);
  });

  it('snapshots the scene timeline at the end of each recording and supplies events on request', async () => {
    const renderer = cpuOnlyRenderer();
    Object.assign(renderer, { state: { bindTexture: vi.fn() } });
    const recorder = new JobRecorder(() => 7);
    const profile = startFrameCount(renderer, () => {}, undefined, undefined, recorder.view());
    started.push(profile);
    profile.startTimings();
    const plain = recordFrames({ frames: 2 });
    const detailed = recordFrames({ frames: 3, jobEvents: true });
    runFrames(profile, 0, 2);
    recorder.create('noise-texture-3d', {});
    runFrames(profile, 2, 1);
    const first = (await plain)[0]!.jobs;
    expect(first).toMatchObject({ version: 1, jobs: [], revision: 7 });
    expect(first?.uploads).toBeUndefined();
    expect((await detailed)[0]!.jobs).toMatchObject({ summary: { jobs: 1 }, uploads: [] });
  });

  it('leaves draw and upload hooks untouched and constructs no job views or snapshots on ordinary frames', () => {
    const renderer = cpuOnlyRenderer();
    const gl = renderer.getContext();
    const upload = (gl.texSubImage2D = vi.fn());
    const bind = vi.fn();
    const draw = (renderer.renderBufferDirect = vi.fn());
    Object.assign(renderer, { state: { bindTexture: bind } });
    const view = vi.spyOn(JobRecorder.prototype, 'view');
    const snapshot = vi.spyOn(JobRecorder.prototype, 'snapshot');
    const begin = vi.spyOn(JobView.prototype, 'begin');
    try {
      const profile = startFrameCount(renderer, () => {});
      started.push(profile);
      runFrames(profile, 0, 90);
      expect(renderer.state.bindTexture).toBe(bind);
      expect(renderer.renderBufferDirect).toBe(draw);
      expect(gl.texSubImage2D).toBe(upload);
      expect(view).not.toHaveBeenCalled();
      expect(begin).not.toHaveBeenCalled();
      expect(snapshot).not.toHaveBeenCalled();
    } finally {
      view.mockRestore();
      snapshot.mockRestore();
      begin.mockRestore();
    }
  });
});

describe('recorded quality', () => {
  it('rejects mixed settings and lets the next run record the new settings', async () => {
    const profile = timed(cpuOnlyRenderer());
    profile.setQuality(DEFAULT_QUALITY);
    const first = recordFrames({ frames: 2 });
    runFrames(profile, 0, 1);
    const quality = { ...DEFAULT_QUALITY, shadows: false };
    profile.setQuality(quality);
    await expect(first).rejects.toThrow('Preview quality changed');
    const next = recordFrames({ frames: 2 });
    profile.setQuality({ ...quality });
    runFrames(profile, 1, 2);
    expect((await next)[0]!.device.quality).toEqual(quality);
  });
});

describe('recorded render resources', () => {
  it('observes only timed resources and follows a resize without changing the previous report', async () => {
    const renderer = cpuOnlyRenderer();
    const set = vi.fn();
    renderer.setRenderTarget = set;
    const profile = startFrameCount(renderer, () => {});
    started.push(profile);
    const target = new THREE.WebGLRenderTarget(8, 8);
    expect(renderer.setRenderTarget).toBe(set);
    profile.startTimings();
    renderer.setRenderTarget(target);
    const first = recordFrames({ frames: 2 });
    runFrames(profile, 0, 2);
    const second = recordFrames({ frames: 2 });
    target.setSize(16, 16);
    runFrames(profile, 2, 2, () => renderer.setRenderTarget(target));
    profile.stopTimings();

    expect((await first)[0]!.resources?.targetBytes).toBe(512);
    expect((await second)[0]!.resources?.targetBytes).toBe(2048);
    expect(renderer.setRenderTarget).toBe(set);
  });

  it('drops the previous inventory when Performance is restarted', async () => {
    const renderer = cpuOnlyRenderer();
    renderer.initRenderTarget = vi.fn();
    const profile = timed(renderer);
    renderer.initRenderTarget(new THREE.WebGLRenderTarget(10, 10));
    profile.stopTimings();
    profile.startTimings();
    const recorded = recordFrames({ frames: 2 });
    runFrames(profile, 0, 2);

    expect((await recorded)[0]!.resources).toEqual({
      targets: [],
      targetBytes: 0,
      programBuilds: [],
      nodeBuilds: [],
    });
  });
});

describe('CPU frame times', () => {
  it('uses the measured CPU clock only for the recordings that request samples', async () => {
    const clock = manualClock();
    const profile = timed(cpuOnlyRenderer(), clock.now);
    const tracked = recordFrames({ frames: 2, cpuFrames: true });
    const regular = recordFrames({ frames: 2 });
    clock.advance(100);
    runFrames(profile, 0, 1, () => clock.advance(3));
    clock.advance(12);
    runFrames(profile, 1, 1, () => clock.advance(2));
    runFrames(profile, 2, 1, () => clock.advance(9));
    expect((await tracked)[0]).toMatchObject({
      cpuMs: 2.5,
      cpuFrames: { startMs: [100, 115], durationMs: [3, 2] },
    });
    expect((await regular)[0]).not.toHaveProperty('cpuFrames');
  });
});

describe('saturated recordings', () => {
  function view(advance: (time: number) => void, canAdvance = () => true) {
    const clock = manualClock();
    const renderer = cpuOnlyRenderer();
    const profile = startFrameCount(renderer, () => {}, clock.now, {
      canAdvance,
      advance(time) {
        advance(time);
        clock.advance(2);
        renderer.info.render.calls++;
      },
    });
    profile.startTimings();
    started.push(profile);
    return {
      profile,
      clock,
      tick() {
        profile.beginFrame(clock.now());
        clock.advance(2);
        renderer.info.render.calls++;
        profile.endFrame();
      },
    };
  }

  it.each([1, 0, -1, 2.5, NaN, Infinity, 'false', null])(
    'rejects a bad count of %s before drawing',
    async (saturate) => {
      view(vi.fn());
      await expect(recordFrames({ saturate: saturate as number })).rejects.toThrow('got ' + String(saturate));
    }
  );

  it('requires a measured GPU time for an automatic count and suggests a fixed one', async () => {
    view(vi.fn());
    await expect(recordFrames({ saturate: true })).rejects.toThrow('saturate: 8');
  });

  it('uses the mean GPU time and display interval of each view, with a cap for cheap frames', async () => {
    function sample(cost: number) {
      const gpu = timerContext();
      const clock = manualClock();
      const draw = () => gpu.advanceGpu(cost);
      const profile = startFrameCount(gpu.renderer, () => {}, clock.now, {
        canAdvance: () => true,
        advance: draw,
      });
      profile.startTimings();
      started.push(profile);
      return async (ms = 20) => {
        gpu.resolve();
        profile.beginFrame(clock.now());
        draw();
        profile.endFrame();
        await Promise.resolve();
        clock.advance(ms);
      };
    }
    const front = sample(5);
    const back = sample(0.01);
    for (let i = 0; i < 26; i++) {
      await front();
      await back();
    }
    const result = recordFrames({ frames: 80, saturate: true });
    for (let i = 0; i < 61; i++) {
      await front();
      await back();
    }
    const [a, b] = await result;
    expect(a).toMatchObject({
      framesPerDisplayFrame: 8,
      frameMs: 2.5,
      displayTicks: 10,
      warmupFrames: 400,
      timings: { gpuBusyShare: 2 },
    });
    expect(b).toMatchObject({ framesPerDisplayFrame: 64, displayTicks: 2 });
    // The latest half-second includes the warm-up. Its 20 ms display interval still selects eight.
    const again = recordFrames({ frames: 8, saturate: true });
    for (let i = 0; i < 52; i++) {
      await front();
      await back();
    }
    expect((await again)[0]?.framesPerDisplayFrame).toBe(8);
  });

  it('joins the same count and rejects other counts even during warm-up', async () => {
    const live = view(vi.fn());
    const first = recordFrames({ frames: 6, saturate: 3 });
    live.tick();
    await Promise.resolve();
    await expect(recordFrames({ saturate: 8 })).rejects.toThrow(/3.*8/);
    const joined = recordFrames({ frames: 5, saturate: true });
    live.tick();
    await Promise.resolve();
    live.clock.advance(1000);
    for (let i = 0; i < 3; i++) {
      live.tick();
      await Promise.resolve();
    }
    expect((await first)[0]).toMatchObject({ frames: 6, framesPerDisplayFrame: 3, displayTicks: 2 });
    expect((await joined)[0]).toMatchObject({ frames: 5, framesPerDisplayFrame: 3, displayTicks: 2 });
  });

  it('draws four live frames per tick and stops partway through the last tick', async () => {
    const times: number[] = [];
    const lamp = view((time) => times.push(time));
    const recording = recordFrames({ frames: 6, saturate: 4, cpuFrames: true });
    lamp.tick();
    await Promise.resolve();
    lamp.clock.advance(992);
    for (let i = 0; i < 6; i++) {
      lamp.tick();
      await Promise.resolve();
      lamp.clock.advance(8);
    }
    const [report] = await recording;
    expect(times).toEqual([2, 4, 6, 1002, 1004, 1006, 1018]);
    expect(report).toMatchObject({
      mode: 'saturated',
      frames: 6,
      displayTicks: 2,
      framesPerDisplayFrame: 4,
      warmupFrames: 4,
      frameMs: 4,
      cpuFrames: { startMs: [1000, 1002, 1004, 1006, 1016, 1018], durationMs: [2, 2, 2, 2, 2, 2] },
      drawCallsPerFrame: 1,
      timings: { gpuSamples: 0, gpuBusyShare: null, gpuPending: 0, gpuDropped: 0 },
    });
    const normal = recordFrames({ frames: 2 });
    lamp.tick();
    lamp.clock.advance(18);
    lamp.tick();
    expect((await normal)[0]).toMatchObject({
      mode: 'display',
      displayTicks: 2,
      frameMs: 20,
      framesPerDisplayFrame: 1,
      warmupFrames: 0,
    });
    expect(times).toHaveLength(7);
  });

  it('advances each timed view only after both have closed the display frame', async () => {
    const calls: string[] = [];
    const first = view(() => calls.push('first'));
    const second = view(() => calls.push('second'));
    const result = recordFrames({ frames: 3, saturate: 3 });
    first.tick();
    second.tick();
    expect(calls).toEqual([]);
    await Promise.resolve();
    expect(calls).toEqual(['first', 'first', 'second', 'second']);
    calls.length = 0;
    first.clock.advance(1000);
    second.clock.advance(1000);
    first.tick();
    second.tick();
    const reports = await result;
    expect(calls).toEqual(['first', 'first', 'second', 'second']);
    expect(reports.map((report) => report.displayTicks)).toEqual([1, 1]);
  });

  it('uses the current scene and the extra frame clock for each GPU sample', async () => {
    const gpu = timerContext();
    const clock = manualClock();
    let next = 1;
    const render = () => {
      gpu.advanceGpu(next++);
      clock.advance(3);
    };
    const profile = startFrameCount(gpu.renderer, () => {}, clock.now, {
      canAdvance: () => true,
      advance: render,
    });
    profile.startTimings();
    started.push(profile);
    const report = recordFrames({ frames: 5, saturate: 4 });
    profile.beginFrame(0);
    render();
    profile.endFrame();
    await Promise.resolve();
    clock.advance(1000);
    next = 1;
    profile.beginFrame(0);
    render();
    profile.endFrame();
    await Promise.resolve();
    gpu.resolve();
    profile.beginFrame(10);
    render();
    profile.endFrame();
    expect(next).toBe(6);
    gpu.resolve();
    profile.beginFrame(clock.now());
    profile.endFrame();
    const [measured] = await report;
    expect(measured).toMatchObject({ frameMs: 3, displayTicks: 2, timings: { gpuSamples: 5, gpuMs: 3 } });
    expect(measured!.timings.gpuBusyShare).toBeCloseTo(1);
  });

  it('checks every view before it schedules any work', async () => {
    const draw = vi.fn();
    const first = view(draw);
    const inactive = view(draw, () => false);
    await expect(recordFrames({ frames: 2, saturate: 4 })).rejects.toThrow('active frame loop');
    inactive.profile.stop();
    const normal = recordFrames({ frames: 2 });
    first.tick();
    first.tick();
    await normal;
    expect(draw).not.toHaveBeenCalled();
  });

  it('attributes late queries to the display ticks they used', async () => {
    const gpu = timerContext();
    const clock = manualClock();
    const draw = () => {
      gpu.advanceGpu(1);
      clock.advance(2);
    };
    const profile = startFrameCount(gpu.renderer, () => {}, clock.now, {
      canAdvance: () => true,
      advance: draw,
    });
    profile.startTimings();
    started.push(profile);
    runFrames(profile, 0, 1, draw);
    const recorded = recordFrames({ frames: 64, saturate: 16 });
    profile.beginFrame(clock.now());
    draw();
    profile.endFrame();
    await Promise.resolve();
    clock.advance(1000);
    for (let i = 0; i < 4; i++) {
      if (i === 3) gpu.resolve();
      profile.beginFrame(clock.now());
      draw();
      profile.endFrame();
      await Promise.resolve();
    }
    gpu.resolve();
    runFrames(profile, 10, 1, draw);
    const [view] = await recorded;
    expect(view!.timings).toMatchObject({ gpuSamples: 64, gpuPending: 0, gpuDropped: 0, gpuMs: 1 });
  });

  async function submittedBurst() {
    const gpu = timerContext();
    const clock = manualClock();
    const draw = vi.fn(() => {
      gpu.advanceGpu(5);
      clock.advance(1);
    });
    const profile = startFrameCount(gpu.renderer, () => {}, clock.now, {
      canAdvance: () => true,
      advance: draw,
    });
    profile.startTimings();
    started.push(profile);
    const report = recordFrames({ frames: 120, saturate: 4 });
    for (let i = 0; i <= 30; i++) {
      profile.beginFrame(clock.now());
      draw();
      profile.endFrame();
      await Promise.resolve();
      clock.advance(i === 0 ? 1000 : 12);
    }
    return { gpu, draw, profile, report };
  }

  it('starts extra draws only on the next tick for requests from a frame subscriber', async () => {
    const draw = vi.fn();
    const live = view(draw);
    live.profile.beginFrame(0);
    const result = recordFrames({ frames: 2, saturate: 2 });
    live.profile.endFrame();
    await Promise.resolve();
    expect(draw).not.toHaveBeenCalled();
    live.tick();
    await Promise.resolve();
    expect(draw).toHaveBeenCalledTimes(1);
    live.clock.advance(1000);
    live.tick();
    expect((await result)[0]).toMatchObject({ frames: 2, warmupFrames: 2, displayTicks: 1 });
  });

  it('returns to display speed while the GPU finishes and isolates the next recording', async () => {
    const { gpu, draw, profile, report } = await submittedBurst();
    expect(draw).toHaveBeenCalledTimes(124);
    const normal = recordFrames({ frames: 2 });
    runFrames(profile, 100, 1, () => gpu.advanceGpu(20));
    gpu.resolve();
    runFrames(profile, 101, 1, () => gpu.advanceGpu(25));
    expect((await normal)[0]?.timings).toMatchObject({ gpuMs: 20, gpuSamples: 1, gpuPending: 1 });
    expect((await report)[0]).toMatchObject({
      frames: 120,
      displayTicks: 30,
      warmupFrames: 4,
      frameMs: 4,
      timings: { gpuSamples: 120, gpuPending: 0, gpuDropped: 0, gpuMs: 5, gpuBusyShare: 1.25 },
    });
    expect(draw).toHaveBeenCalledTimes(124);
  });

  it('keeps per-draw results in the measured frames while another recording starts', async () => {
    const gpu = timerContext();
    const { renderer } = gpu;
    let cost = 3;
    renderer.renderBufferDirect = () => gpu.advanceGpu(cost);
    const clock = manualClock();
    const lamp = named(new THREE.Mesh(), 'Lamp');
    const material = new THREE.MeshBasicMaterial();
    const render = () => draw(renderer, lamp, material);
    const profile = startFrameCount(renderer, () => {}, clock.now, {
      canAdvance: () => true,
      advance: render,
    });
    profile.startTimings();
    started.push(profile);
    const burst = recordFrames({ frames: 4, saturate: 4, draws: true });
    for (let i = 0; i < 2; i++) {
      profile.beginFrame(clock.now());
      render();
      profile.endFrame();
      await Promise.resolve();
      clock.advance(1000);
    }
    cost = 30;
    const normal = recordFrames({ frames: 2, draws: true });
    runFrames(profile, 200, 1, render);
    gpu.resolve();
    runFrames(profile, 201, 1, render);
    expect((await normal)[0]?.draws?.[0]).toMatchObject({ gpuMs: 30, callsPerFrame: 1 });
    const [report] = await burst;
    expect(report?.draws?.[0]).toMatchObject({ gpuMs: 3, callsPerFrame: 1 });
    expect(report?.timings.gpuSamples).toBe(4);
  });

  it('returns outstanding counts when the GPU does not deliver the last results', async () => {
    vi.useFakeTimers();
    try {
      const { report } = await submittedBurst();
      vi.advanceTimersByTime(2500);
      expect((await report)[0]?.timings).toMatchObject({
        gpuSamples: 0,
        gpuPending: 120,
        gpuDropped: 0,
        gpuMs: null,
      });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases a pending report when Performance stops', async () => {
    const { profile, report } = await submittedBurst();
    profile.stopTimings();
    await expect(report).rejects.toThrow('Performance turned off');
  });

  it('counts disjoint results as discarded even after reaching the requested count', async () => {
    const { gpu, profile, report } = await submittedBurst();
    gpu.state.isDisjoint = true;
    runFrames(profile, 100, 1);
    expect((await report)[0]?.timings).toMatchObject({ gpuSamples: 0, gpuPending: 0, gpuDropped: 120 });
  });

  it('excludes earlier submissions when counting late and discarded results', async () => {
    const gpu = timerContext();
    const profile = timed(gpu.renderer);
    runFrames(profile, 0, 3);
    const recorded = recordFrames({ frames: 258 });
    runFrames(profile, 3, 258);
    const [view] = await recorded;
    expect(view!.timings).toMatchObject({ gpuSamples: 0, gpuPending: 256, gpuDropped: 2 });
  });

  it('collects late display samples without extending the measured interval or delaying a peer', async () => {
    const gpu = timerContext();
    const profile = timed(gpu.renderer);
    runFrames(profile, 0, 2, () => gpu.advanceGpu(30));
    const waiting = recordFrames({ frames: 40, waitForGpu: true });
    const immediate = recordFrames({ frames: 40 });
    runFrames(profile, 2, 40, () => gpu.advanceGpu(3));
    expect((await immediate)[0]?.timings).toMatchObject({ gpuSamples: 0, gpuPending: 40, gpuDropped: 0 });
    runFrames(profile, 42, 18, () => gpu.advanceGpu(81));
    gpu.resolve();
    runFrames(profile, 60, 1);
    expect((await waiting)[0]).toMatchObject({
      frames: 40,
      displayTicks: 40,
      frameMs: FRAME_INTERVAL_MS,
      timings: { gpuSamples: 40, gpuPending: 0, gpuDropped: 0, gpuMs: 3 },
    });
  });

  it('counts delayed samples as dropped when the context is lost after the last draw', async () => {
    const gpu = timerContext();
    const profile = timed(gpu.renderer);
    const waiting = recordFrames({ frames: 15, waitForGpu: true });
    runFrames(profile, 0, 15);
    gpu.loseContext();
    runFrames(profile, 15, 1);
    expect((await waiting)[0]?.timings).toMatchObject({ gpuSamples: 0, gpuPending: 0, gpuDropped: 15 });
  });

  it('returns the measured pending count at the deadline even if later frames are still queued', async () => {
    vi.useFakeTimers();
    try {
      const gpu = timerContext();
      const profile = timed(gpu.renderer);
      const recording = recordFrames({ frames: 18, waitForGpu: true });
      runFrames(profile, 0, 18);
      vi.advanceTimersByTime(4000);
      expect(vi.getTimerCount()).toBe(1);
      runFrames(profile, 18, 10);
      vi.advanceTimersByTime(6000);
      expect((await recording)[0]?.timings).toMatchObject({ gpuSamples: 0, gpuPending: 18, gpuDropped: 0 });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses a request without a driver', async () => {
    timed(cpuOnlyRenderer());
    await expect(recordFrames({ saturate: true })).rejects.toThrow('active frame loop');
  });

  it('keeps a display recording out of extra frames, including before its first tick', async () => {
    const live = view(vi.fn());
    const normal = recordFrames({ frames: 2 });
    await expect(recordFrames({ saturate: 4 })).rejects.toThrow('cannot mix');
    live.tick();
    await expect(recordFrames({ saturate: 4 })).rejects.toThrow('cannot mix');
    live.tick();
    await normal;
    const extra = recordFrames({ frames: 2, saturate: 4 });
    await expect(recordFrames()).rejects.toThrow('cannot mix');
    live.tick();
    await Promise.resolve();
    live.clock.advance(1000);
    live.tick();
    await extra;
  });

  it.each([
    ['the profile stops', 'stop', 'the view closed its profile'],
    ['Performance turns off', 'stopTimings', 'Performance turned off'],
  ] as const)('cancels a queued burst when %s', async (_what, stop, reason) => {
    const draw = vi.fn();
    const live = view(draw);
    const result = recordFrames({ frames: 4, saturate: 4 });
    live.tick();
    live.profile[stop]();
    await expect(result).rejects.toThrow(reason);
    expect(draw).not.toHaveBeenCalled();
  });

  it('stops between extra frames when Performance turns off', async () => {
    const draw = vi.fn(() => {
      live.profile.stopTimings();
    });
    const live = view(draw);
    const result = recordFrames({ frames: 8, saturate: 4 });
    live.tick();
    await expect(result).rejects.toThrow('Performance turned off');
    live.tick();
    await Promise.resolve();
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('stops between extra frames when the view is hidden', async () => {
    let active = true;
    const draw = vi.fn(() => {
      active = false;
    });
    const live = view(draw, () => active);
    const result = recordFrames({ frames: 8, saturate: 4 });
    live.tick();
    await expect(result).rejects.toThrow('got 0: the view stopped drawing');
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('closes a throwing last frame and leaves the next display recording usable', async () => {
    const draw = vi.fn(() => {
      throw new Error('lost scene');
    });
    const live = view(draw);
    const result = recordFrames({ frames: 2, saturate: 2 });
    live.tick();
    await expect(result).rejects.toThrow('lost scene');
    const normal = recordFrames({ frames: 2 });
    live.tick();
    live.tick();
    expect((await normal)[0]?.displayTicks).toBe(2);
    expect(draw).toHaveBeenCalledTimes(1);
  });
});

describe('recordFrames', () => {
  it('assigns late GPU frames to the recordings that drew them, including a shared draw', async () => {
    const { gpu, renderer } = drawingRenderer(0);
    const profile = timed(renderer);
    const object = named(new THREE.Mesh(), 'Floor');
    const material = new THREE.MeshBasicMaterial();
    let cost = 8;
    renderer.renderBufferDirect = () => gpu.advanceGpu(cost);
    const first = recordFrames({ frames: 5, draws: true });
    runFrames(profile, 0, 2, () => draw(renderer, object, material));
    const second = recordFrames({ frames: 3, draws: true });
    cost = 2;
    for (let i = 2; i < 5; i++) {
      runFrames(profile, i, 1, () => draw(renderer, object, material));
      gpu.resolve();
    }
    const [earlier] = await first;
    const [later] = await second;
    expect(earlier!.timings.gpuMs).toBe(5);
    expect(later!.timings.gpuMs).toBe(2);
    expect(earlier!.timings.gpuSamples).toBe(4);
    expect(later!.timings.gpuSamples).toBe(2);
    expect(earlier!.timings.steps[0]?.gpuSpread).toEqual({
      lowMs: 2,
      medianMs: 8,
      highMs: 8,
      slowFrameMeanMs: 8,
    });
    expect(later!.timings.steps).toMatchObject([
      { step: 'Other', gpuMs: 2, gpuSpread: { ...steady(2), slowFrameMeanMs: 2 } },
    ]);
    expect(later!.gpuSpread).toEqual(steady(2));
    expect(later!.draws).toMatchObject([{ object: 'Floor', gpuMs: 2, gpuSpread: steady(2) }]);
  });

  it('leaves GPU time unknown when only results from a previous run arrived (edge case)', async () => {
    const gpu = timerContext();
    const profile = timed(gpu.renderer);
    runFrames(profile, 0, 1, () => gpu.advanceGpu(25));
    const result = recordFrames({ frames: 2 });
    profile.beginFrame(FRAME_INTERVAL_MS);
    // The new frame's last query opens after the old results arrive.
    withFrameStep(gpu.renderer, 'Scene draw', () => gpu.resolve());
    profile.endFrame();
    runFrames(profile, 2, 1);
    const [view] = await result;
    expect(view!.timings.gpuMs).toBeNull();
    expect(view!.timings.gpuBusyShare).toBeNull();
    expect(view!.timings.gpuSamples).toBe(0);
    expect(view!.gpuSpread).toBeNull();
  });

  it('compares the mean of the arrived GPU samples to the frame interval', async () => {
    const gpu = timerContext();
    const profile = timed(gpu.renderer);
    const recorded = recordFrames({ frames: 4 });
    for (const [index, ms] of [2, 2, 14, 30].entries()) {
      profile.beginFrame(index * FRAME_INTERVAL_MS);
      gpu.advanceGpu(ms);
      profile.endFrame();
      gpu.resolve();
    }
    const [view] = await recorded;
    expect(view!.gpuSpread?.medianMs).toBe(2);
    expect(view!.timings.gpuBusyShare).toBe(6 / FRAME_INTERVAL_MS);
  });

  it('leaves the GPU share unknown without a timer (edge case)', async () => {
    const profile = timed(cpuOnlyRenderer());
    const recorded = recordFrames({ frames: 2 });
    runFrames(profile, 0, 2);
    expect((await recorded)[0]!.timings.gpuBusyShare).toBeNull();
  });

  it('includes uniform uploads after a request between frames and excludes an open draw', async () => {
    const renderer = cpuOnlyRenderer();
    const gl = Object.assign(renderer.getContext(), { UNIFORM_BUFFER: 0x8a11, bufferSubData: vi.fn() });
    const profile = timed(renderer);
    const upload = () => gl.bufferSubData(gl.UNIFORM_BUFFER, 0, new Uint32Array(4));
    upload();
    const first = recordFrames({ frames: 2 });
    upload();
    profile.beginFrame(0);
    const second = recordFrames({ frames: 2 });
    upload();
    profile.endFrame();
    upload();
    runFrames(profile, 1, 2);
    expect((await first)[0]!.timings).toMatchObject({
      uniformBufferUploadsPerFrame: 1.5,
      uniformBufferBytesPerFrame: 24,
      uploadsPerFrame: 0,
    });
    expect((await second)[0]!.timings).toMatchObject({
      uniformBufferUploadsPerFrame: 0.5,
      uniformBufferBytesPerFrame: 8,
    });
  });

  it('counts uploads after a request between frames, including a resource commit before the first frame', async () => {
    const renderer = cpuOnlyRenderer();
    const gl = renderer.getContext();
    gl.texSubImage2D = () => {};
    const profile = timed(renderer);
    const upload = () => gl.texSubImage2D(0, 0, 0, 0, 4, 2, 0, 0, new Uint8Array(32));
    upload();
    const first = recordFrames({ frames: 2 });
    upload();
    runFrames(profile, 0, 1);
    const second = recordFrames({ frames: 2 });
    upload();
    runFrames(profile, 1, 1);
    upload();
    runFrames(profile, 2, 1);
    expect((await first)[0]!.timings).toMatchObject({ uploadsPerFrame: 1, uploadedTexelsPerFrame: 8 });
    expect((await second)[0]!.timings).toMatchObject({ uploadsPerFrame: 1, uploadedTexelsPerFrame: 8 });
  });

  it('excludes the rest of the current frame when a recording starts during a draw', async () => {
    const renderer = cpuOnlyRenderer();
    const gl = renderer.getContext();
    gl.texSubImage2D = () => {};
    const profile = timed(renderer);
    profile.beginFrame(0);
    const result = recordFrames({ frames: 2 });
    gl.texSubImage2D(0, 0, 0, 0, 4, 2, 0, 0, new Uint8Array(32));
    profile.endFrame();
    runFrames(profile, 1, 2);
    expect((await result)[0]!.timings).toMatchObject({ uploadsPerFrame: 0, uploadedTexelsPerFrame: 0 });
  });

  it('rejects while no view has Performance on (error case)', async () => {
    started.push(startFrameCount(cpuOnlyRenderer(), () => {}));
    await expect(recordFrames()).rejects.toThrow('expected a view with Performance on');
  });

  it("averages the overlay's numbers over the frames asked for, from the frame after the call", async () => {
    const clock = manualClock();
    const renderer = cpuOnlyRenderer();
    const profile = timed(renderer, clock.now);
    runFrames(profile, 0, 3, () => clock.advance(9));
    const recorded = recordFrames({ frames: 4 });
    runFrames(profile, 3, 4, () => {
      withFrameStep(renderer, 'Shadows', () => clock.advance(3));
    });
    const [recording] = await recorded;
    expect(recording).toMatchObject({ frames: 4, frameMs: FRAME_INTERVAL_MS, cpuMs: 3 });
    expect(recording!.timings.steps.map((s) => [s.step, s.cpuMs])).toEqual([
      ['Shadows', 3],
      ['Other', 0],
    ]);
  });

  it("names the page's read of the sun's stored depth, which decides a soft shadow's cost", async () => {
    const profile = timed(cpuOnlyRenderer());
    const recorded = recordFrames({ frames: 2 });
    runFrames(profile, 0, 2);
    const [recording] = await recorded;
    expect(recording!.device.storedDepthRead).toBe('fetched');
  });

  it("reads the GPU's name as the profile starts, as the read waits for every queued frame", async () => {
    const renderer = cpuOnlyRenderer();
    const getParameter = vi.spyOn(renderer.getContext(), 'getParameter').mockReturnValue('lavapipe');
    const profile = timed(renderer);
    getParameter.mockClear();
    const recorded = recordFrames({ frames: 2 });
    runFrames(profile, 0, 3);
    await recorded;
    expect(getParameter).not.toHaveBeenCalled();
  });

  it("reads the GPU's name again for a profile that started while the context was lost (edge case)", async () => {
    const renderer = cpuOnlyRenderer();
    const getParameter = vi.spyOn(renderer.getContext(), 'getParameter').mockReturnValue(null);
    const profile = timed(renderer);
    getParameter.mockReturnValue('lavapipe');
    const recorded = recordFrames({ frames: 2 });
    runFrames(profile, 0, 3);
    const [recording] = await recorded;
    expect(recording!.device.gpu).toBe('lavapipe');
  });

  it('records each timed renderer on the page', async () => {
    const first = timed(cpuOnlyRenderer());
    const second = timed(cpuOnlyRenderer());
    const recorded = recordFrames({ frames: 2 });
    runFrames(first, 0, 2);
    runFrames(second, 0, 2);
    expect(await recorded).toHaveLength(2);
  });

  it('rejects a recording once Performance turns off before its frames end (error case)', async () => {
    const profile = timed(cpuOnlyRenderer());
    const recorded = recordFrames({ frames: 10 });
    runFrames(profile, 0, 3);
    profile.stopTimings();
    await expect(recorded).rejects.toThrow('expected 10 recorded frames, got 3: Performance turned off');
  });

  it('rejects a recording once its view closes before its frames end (error case)', async () => {
    const profile = timed(cpuOnlyRenderer());
    const recorded = recordFrames({ frames: 10 });
    runFrames(profile, 0, 3);
    profile.stop();
    await expect(recorded).rejects.toThrow('expected 10 recorded frames, got 3: the view closed its profile');
  });

  it('runs two recordings of one view at once, each over its own frames', async () => {
    const profile = timed(cpuOnlyRenderer());
    const longer = recordFrames({ frames: 4 });
    runFrames(profile, 0, 2);
    const shorter = recordFrames({ frames: 2 });
    runFrames(profile, 2, 2);
    expect([(await longer)[0]!.frames, (await shorter)[0]!.frames]).toEqual([4, 2]);
  });

  it('times the draws of overlapping recordings with one query at a time, and of a recording after them', async () => {
    const { gpu, renderer } = drawingRenderer(2);
    const profile = timed(renderer);
    const floor = named(new THREE.Mesh(), 'Floor');
    const drawFrames = (first: number, count: number) =>
      runFrames(profile, first, count, () => {
        draw(renderer, floor, new THREE.MeshBasicMaterial());
        gpu.resolve();
      });
    const first = recordFrames({ frames: 4, draws: true });
    drawFrames(0, 2);
    const second = recordFrames({ frames: 4, draws: true });
    drawFrames(2, 4);
    await Promise.all([first, second]);
    const after = recordFrames({ frames: 2, draws: true });
    drawFrames(6, 3);
    const [recording] = await after;
    expect([gpu.state.overlaps, recording!.draws![0]!.gpuMs]).toEqual([0, 2]);
  });

  it('records across a lost context, timing only the frames the GPU drew (error case)', async () => {
    const { gpu, renderer } = drawingRenderer(2);
    const profile = timed(renderer);
    const floor = named(new THREE.Mesh(), 'Floor');
    const recorded = recordFrames({ frames: 6, draws: true });
    const drawFrames = (first: number, count: number) =>
      runFrames(profile, first, count, () => {
        draw(renderer, floor, new THREE.MeshBasicMaterial());
        gpu.resolve();
      });
    drawFrames(0, 3);
    gpu.loseContext();
    drawFrames(3, 4);
    const [recording] = await recorded;
    expect(recording!.frames).toBe(6);
    expect(recording!.draws![0]!.gpuMs).toBe(2);
  });

  it('keeps one watchdog through a burst and checks the most recent frame before it times out', async () => {
    vi.useFakeTimers();
    const timers = vi.spyOn(globalThis, 'setTimeout');
    try {
      const profile = timed(cpuOnlyRenderer());
      const recorded = recordFrames({ frames: 10 });
      const count = () => timers.mock.calls.filter(([, ms]) => ms === 5000).length;
      runFrames(profile, 0, 4);
      const initial = count();
      vi.advanceTimersByTime(3000);
      runFrames(profile, 4, 2);
      vi.advanceTimersByTime(4999);
      const pending = vi.getTimerCount();
      vi.advanceTimersByTime(1);
      await expect(recorded).rejects.toThrow('got 6: no frame in');
      expect(initial).toBe(1);
      expect(pending).toBe(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      timers.mockRestore();
      vi.useRealTimers();
    }
  });

  it('allows a slow view to keep recording through a gap longer than five seconds', async () => {
    vi.useFakeTimers();
    try {
      const profile = timed(cpuOnlyRenderer());
      for (const at of [0, 3500, 7000]) {
        profile.beginFrame(at);
        profile.endFrame();
      }
      const recorded = recordFrames({ frames: 2 });
      profile.beginFrame(10500);
      profile.endFrame();
      vi.advanceTimersByTime(6000);
      profile.beginFrame(16500);
      profile.endFrame();

      await expect(recorded).resolves.toMatchObject([{ frames: 2, frameMs: 6000 }]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('bounds the wait for a stopped view even after a very slow opening frame', async () => {
    vi.useFakeTimers();
    try {
      const profile = timed(cpuOnlyRenderer());
      profile.beginFrame(0);
      profile.endFrame();
      profile.beginFrame(90000);
      profile.endFrame();
      const recorded = recordFrames({ frames: 2 });
      vi.advanceTimersByTime(15000);

      expect(vi.getTimerCount()).toBe(0);
      await expect(recorded).rejects.toBeInstanceOf(RecordingStalledError);
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows the first per-draw frame to take longer than three regular frames', async () => {
    vi.useFakeTimers();
    try {
      const profile = timed(cpuOnlyRenderer());
      for (const at of [0, 2000, 4000]) {
        profile.beginFrame(at);
        profile.endFrame();
      }
      const recorded = recordFrames({ frames: 2, draws: 'only' });
      vi.advanceTimersByTime(9000);
      profile.beginFrame(13000);
      profile.endFrame();
      vi.advanceTimersByTime(9000);
      profile.beginFrame(22000);
      profile.endFrame();
      await expect(recorded).resolves.toMatchObject([{ frames: 2, frameMs: 9000 }]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects a recording once its view stops drawing, as a hidden view does (error case)', async () => {
    vi.useFakeTimers();
    try {
      const profile = timed(cpuOnlyRenderer());
      const recorded = recordFrames({ frames: 10 });
      runFrames(profile, 0, 3);
      vi.runOnlyPendingTimers();
      const error = await recorded.catch((stalled: unknown) => stalled);
      expect(error).toBeInstanceOf(RecordingStalledError);
      expect(error).toMatchObject({ message: expect.stringContaining('got 3: no frame in') });
      expect((error as RecordingStalledError).stall).toEqual({
        recordedFrames: 3,
        expectedFrames: 10,
        reason: 'no frame in 5000 ms, so the view stopped drawing',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('names the frames expected, the frames recorded and the reason in its message', () => {
    const stall = { recordedFrames: 3, expectedFrames: 10, reason: 'the view stopped drawing' };

    expect(new RecordingStalledError(stall).message).toBe(
      'expected 10 recorded frames, got 3: the view stopped drawing'
    );
  });

  it('is an Error that keeps the stall it was made with', () => {
    const stall = { recordedFrames: 0, expectedFrames: 5, reason: 'no frame' };
    const error = new RecordingStalledError(stall);

    expect(error).toBeInstanceOf(Error);
    expect(error.stall).toBe(stall);
  });

  it('removes the draw hooks once the view of a rejected draw recording draws again', async () => {
    vi.useFakeTimers();
    try {
      const renderer = cpuOnlyRenderer();
      const own = renderer.renderBufferDirect;
      const profile = timed(renderer);
      const recorded = recordFrames({ frames: 10, draws: true });
      runFrames(profile, 0, 3);
      vi.runOnlyPendingTimers();
      await expect(recorded).rejects.toBeInstanceOf(RecordingStalledError);
      runFrames(profile, 3, 1);
      expect(renderer.renderBufferDirect).toBe(own);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends a recording that keeps its frames on a stall with the frames it has', async () => {
    vi.useFakeTimers();
    try {
      const profile = timed(cpuOnlyRenderer());
      const recorded = recordFrames({ frames: 10, keepFramesOnStall: true });
      runFrames(profile, 0, 3);
      vi.runOnlyPendingTimers();
      expect((await recorded)[0]).toMatchObject({
        frames: 3,
        stall: {
          recordedFrames: 3,
          expectedFrames: 10,
          reason: 'no frame in 5000 ms, so the view stopped drawing',
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects a recording that stops before it has a frame interval to average (error case)', async () => {
    vi.useFakeTimers();
    try {
      const profile = timed(cpuOnlyRenderer());
      const recorded = recordFrames({ frames: 10, keepFramesOnStall: true });
      runFrames(profile, 0, 1);
      vi.runOnlyPendingTimers();
      await expect(recorded).rejects.toThrow('expected 10 recorded frames, got 1: no frame in');
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives the time of its last frame, which ends the function samples of a run', async () => {
    const profile = timed(cpuOnlyRenderer());
    const recorded = recordFrames({ frames: 2 });
    const now = vi.spyOn(performance, 'now').mockReturnValue(1234);
    try {
      runFrames(profile, 0, 2);
    } finally {
      now.mockRestore();
    }
    expect((await recorded)[0]!.lastFrameAt).toBe(1234);
  });

  it('marks no stall on a recording that records every frame', async () => {
    const profile = timed(cpuOnlyRenderer());
    const recorded = recordFrames({ frames: 2 });
    runFrames(profile, 0, 2);
    expect((await recorded)[0]!.stall).toBeUndefined();
  });

  it('drops a stalled recording, so it arms no stall timer once its view draws again (edge case)', async () => {
    vi.useFakeTimers();
    try {
      const profile = timed(cpuOnlyRenderer());
      const recorded = recordFrames({ frames: 10, keepFramesOnStall: true });
      runFrames(profile, 0, 3);
      vi.runOnlyPendingTimers();
      await recorded;
      runFrames(profile, 3, 2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects a count of frames it cannot average an interval over (error case)', async () => {
    timed(cpuOnlyRenderer());
    await expect(recordFrames({ frames: 1 })).rejects.toThrow(
      'expected a whole count of 2 frames or more, got 1'
    );
  });

  it('rejects a part to draw without that it does not know (error case)', async () => {
    timed(cpuOnlyRenderer());
    await expect(recordFrames({ without: 'fog' as 'shadows' })).rejects.toThrow(
      "expected 'shadows' to draw without, got fog"
    );
  });

  it('draws its frames without the part asked for, and the frames after it with it', async () => {
    const renderer = cpuOnlyRenderer();
    const profile = timed(renderer);
    const seen: boolean[] = [];
    const recorded = recordFrames({ frames: 2, without: 'shadows' });
    runFrames(profile, 0, 4, () => seen.push(drawsWithout(renderer, 'shadows')));
    await recorded;
    expect(seen).toEqual([true, true, false, false]);
  });

  it('draws with every part on a renderer with no profile (edge case)', () => {
    expect(drawsWithout(cpuOnlyRenderer(), 'shadows')).toBe(false);
  });

  it('leaves out the draws unless asked for', async () => {
    const { renderer } = drawingRenderer(1);
    const profile = timed(renderer);
    const recorded = recordFrames({ frames: 2 });
    runFrames(profile, 0, 2);
    expect((await recorded)[0]).not.toHaveProperty('draws');
  });
});

function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('recordFramesThenDraws', () => {
  /** What runs over the frames, with the calls it got. */
  function overFrames() {
    const calls: string[] = [];
    const start = () => {
      calls.push('start');
      return {
        end: (views: readonly FrameRecording[]) => (
          calls.push(`end ${views.length}`),
          Promise.resolve('ended')
        ),
        cancel: () => void calls.push('cancel'),
      };
    };
    return { calls, start };
  }

  it('ends what runs over the frames with the recorded views, before the draws are timed', async () => {
    const profile = timed(cpuOnlyRenderer());
    const over = overFrames();
    const recorded = recordFramesThenDraws(2, over.start);
    runFrames(profile, 0, 2);
    await nextTask();
    expect(over.calls).toEqual(['start', 'end 1']);
    runFrames(profile, 2, 2);
    expect((await recorded).overFrames).toBe('ended');
  });

  it('ends CPU sampling on time and reports how many samples arrived for the separate draw pass', async () => {
    const gpu = timerContext();
    const profile = timed(gpu.renderer);
    const over = overFrames();
    const recorded = recordFramesThenDraws(16, over.start);
    runFrames(profile, 0, 16, () => gpu.advanceGpu(2));
    await nextTask();
    expect(over.calls).toEqual(['start', 'end 1']);
    runFrames(profile, 16, 16, () => gpu.advanceGpu(6));
    gpu.resolve();
    runFrames(profile, 32, 1);
    expect((await recorded).views[0]).toMatchObject({
      timings: { gpuSamples: 0, gpuPending: 16, gpuDropped: 0 },
      drawCoverage: { hasGpuTimer: true, gpuSamples: 16, gpuPending: 0, gpuDropped: 0 },
    });
  });

  it('keeps every draw sample when a busy GPU returns a large batch together', async () => {
    const { gpu, renderer } = drawingRenderer(1);
    const profile = timed(renderer);
    const frames = 32;
    const calls = 294;
    const run = recordFramesThenDraws(frames, overFrames().start);
    runFrames(profile, 0, frames, () => gpu.resolve());
    await nextTask();
    const box = named(new THREE.Mesh(), 'Box');
    const camera = new THREE.Camera();
    const scene = new THREE.Scene();
    const material = new THREE.MeshBasicMaterial();
    runFrames(profile, frames, frames, () =>
      withFrameStep(renderer, 'Scene draw', () => {
        for (let i = 0; i < calls; i++) {
          renderer.renderBufferDirect(camera, scene, box.geometry, material, box, WHOLE_GEOMETRY);
          gpu.advanceGpu(3);
        }
      })
    );
    gpu.resolve();
    runFrames(profile, 2 * frames, 1);
    const [view] = (await run).views;
    expect(view!.drawCoverage).toMatchObject({ gpuSamples: frames, gpuPending: 0, gpuDropped: 0 });
    expect(view!.blitsRecorded).toBe(true);
    expect(view!.draws).toMatchObject([
      { object: 'Box', step: 'Scene draw', callsPerFrame: calls, gpuMs: calls, gpuSpread: steady(calls) },
    ]);
    expect(gpu.state.overlaps).toBe(0);
  });

  it('times no draws after a view stopped drawing, and keeps the frames it recorded', async () => {
    vi.useFakeTimers();
    try {
      const profile = timed(cpuOnlyRenderer());
      const over = overFrames();
      const recorded = recordFramesThenDraws(10, over.start);
      runFrames(profile, 0, 3);
      vi.runOnlyPendingTimers();
      const [view] = (await recorded).views;
      expect(view).toMatchObject({
        frames: 3,
        stall: { expectedFrames: 10 },
        noDrawsReason: 'a view stopped drawing in the first recording',
      });
      expect(view!.draws).toBeUndefined();
      expect(view!.blitsRecorded).toBeUndefined();
      expect(over.calls).toEqual(['start', 'end 1']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the draws a view recorded before it stopped drawing, marked as a stall', async () => {
    vi.useFakeTimers();
    try {
      const profile = timed(cpuOnlyRenderer());
      const recorded = recordFramesThenDraws(10, overFrames().start);
      runFrames(profile, 0, 10);
      await vi.advanceTimersByTimeAsync(0);
      runFrames(profile, 10, 3);
      vi.runOnlyPendingTimers();
      const [view] = (await recorded).views;
      expect(view!.stall).toBeUndefined();
      expect(view!.drawCoverage!.stall).toEqual({
        recordedFrames: 3,
        expectedFrames: 10,
        reason: 'no frame in 15000 ms, so the view stopped drawing',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the first recording when the view stops drawing before the draw recording has 2 frames', async () => {
    vi.useFakeTimers();
    try {
      const profile = timed(cpuOnlyRenderer());
      const recorded = recordFramesThenDraws(10, overFrames().start);
      runFrames(profile, 0, 10);
      await vi.advanceTimersByTimeAsync(0);
      runFrames(profile, 10, 1);
      vi.runOnlyPendingTimers();
      const [view] = (await recorded).views;
      expect(view).toMatchObject({
        frames: 10,
        noDrawsReason:
          'the draw recording got 1 of 10 frames: no frame in 15000 ms, so the view stopped drawing',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts nothing while no view has Performance on (error case)', async () => {
    started.push(startFrameCount(cpuOnlyRenderer(), () => {}));
    const over = overFrames();
    await expect(recordFramesThenDraws(2, over.start)).rejects.toThrow('expected a view with Performance on');
    expect(over.calls).toEqual([]);
  });

  it('cancels what runs over the frames when their recording fails (edge case)', async () => {
    const profile = timed(cpuOnlyRenderer());
    const over = overFrames();
    const recorded = recordFramesThenDraws(10, over.start);
    runFrames(profile, 0, 3);
    profile.stopTimings();
    await expect(recorded).rejects.toThrow('Performance turned off');
    expect(over.calls).toEqual(['start', 'cancel']);
  });
});

describe('draw timing coverage', () => {
  it.each([true, 'only'] as const)(
    'includes empty frames in the mean with draws set to %s',
    async (draws) => {
      const { gpu, renderer } = drawingRenderer(3);
      const profile = timed(renderer);
      const result = recordFrames({ frames: 2, draws, waitForGpu: true });
      runFrames(profile, 0, 1);
      runFrames(profile, 1, 1, () =>
        draw(renderer, named(new THREE.Mesh(), 'Box'), new THREE.MeshBasicMaterial())
      );
      gpu.resolve();
      runFrames(profile, 2, 1);
      const [view] = await result;
      expect(view).toMatchObject({
        timings: { gpuSamples: 2, gpuDropped: 0, gpuPending: 0 },
        draws: [{ object: 'Box', callsPerFrame: 0.5, gpuMs: 1.5, gpuSpread: steady(3) }],
      });
    }
  );

  it('leaves an unresolved draw untimed when an empty frame has arrived', async () => {
    const { gpu, renderer } = drawingRenderer(2);
    const profile = timed(renderer);
    const result = recordFrames({ frames: 2, draws: 'only' });
    runFrames(profile, 0, 1);
    gpu.resolve();
    runFrames(profile, 1, 1, () =>
      draw(renderer, named(new THREE.Mesh(), 'Box'), new THREE.MeshBasicMaterial())
    );
    const [view] = await result;
    expect(view).toMatchObject({
      drawsOnly: true,
      timings: { gpuSamples: 1, gpuPending: 1, gpuDropped: 0 },
      draws: [{ object: 'Box', callsPerFrame: 0.5, gpuMs: null, gpuSpread: null }],
    });
  });

  it('leaves gaps out of draws and reports no partial time for the frame, steps or overlay', async () => {
    const { gpu, renderer } = drawingRenderer(2);
    const totals: (number | null)[] = [];
    const profile = startFrameProfile(renderer, (stats) => totals.push(stats.timings!.gpuMs));
    started.push(profile);
    const box = named(new THREE.Mesh(), 'Box');
    const material = new THREE.MeshBasicMaterial();
    const frames = FRAMES_PER_WINDOW;
    const result = recordFrames({ frames, draws: 'only', waitForGpu: true });
    runFrames(profile, 0, frames, () => {
      gpu.advanceGpu(5);
      withFrameStep(renderer, 'Scene draw', () => {
        draw(renderer, box, material);
        gpu.advanceGpu(11);
        draw(renderer, box, material);
      });
      gpu.resolve();
    });
    gpu.resolve();
    runFrames(profile, frames, 1);
    const [view] = await result;
    expect(view!.draws).toMatchObject([{ object: 'Box', callsPerFrame: 2, gpuMs: 4, gpuSpread: steady(4) }]);
    expect(view!.timings).toMatchObject({
      gpuSamples: frames,
      gpuDropped: 0,
      gpuPending: 0,
      gpuBusyShare: null,
      gpuMs: null,
    });
    expect(view!.gpuSpread).toBeNull();
    expect(view!.timings.steps.find((step) => step.step === 'Scene draw')).toMatchObject({
      gpuMs: null,
      gpuSpread: null,
      runsPerFrame: 1,
    });
    expect(totals).toEqual([null]);
  });

  it('keeps a concurrent whole frame complete and returns to the overlay when the draw run ends', async () => {
    const { gpu, renderer } = drawingRenderer(3);
    const store = createViewStatusStore();
    const profile = startFrameProfile(renderer, store.frameMeasured);
    started.push(profile);
    const box = named(new THREE.Mesh(), 'Box');
    const material = new THREE.MeshBasicMaterial();
    const details = recordFrames({ frames: 4, draws: 'only', waitForGpu: true });
    const drawScene = () =>
      withFrameStep(renderer, 'Scene draw', () => {
        draw(renderer, box, material);
        gpu.advanceGpu(8);
      });
    runFrames(profile, 0, 1, drawScene);
    const whole = recordFrames({ frames: 2, waitForGpu: true });
    runFrames(profile, 1, 3, drawScene);
    gpu.resolve();
    runFrames(profile, 4, FRAMES_PER_WINDOW - 4, () => {
      gpu.resolve();
      drawScene();
    });
    const [draws] = await details;
    const [view] = await whole;
    expect(draws!.timings).toMatchObject({ gpuSamples: 4, gpuMs: null });
    expect(draws!.draws).toMatchObject([{ object: 'Box', callsPerFrame: 1, gpuMs: 3 }]);
    expect(view!.timings).toMatchObject({ gpuSamples: 2, gpuMs: 11 });
    expect(view!.timings.steps.find((step) => step.step === 'Scene draw')!.gpuMs).toBe(11);
    expect(store.status().frame!.timings!.gpuSamples).toBeGreaterThan(view!.timings.gpuSamples);
    expect(store.status().frame!.timings!.gpuMs).toBe(11);
  });
});

function blitContext(renderer: THREE.WebGLRenderer): WebGL2RenderingContext {
  return Object.assign(renderer.getContext() as WebGL2RenderingContext, {
    COLOR_BUFFER_BIT: 0x4000,
    DEPTH_BUFFER_BIT: 0x0100,
    STENCIL_BUFFER_BIT: 0x0400,
    NEAREST: 0x2600,
    blitFramebuffer() {},
  });
}

describe('timeEachBlit', () => {
  it('times the destination span and forwards the original rectangles to WebGL', () => {
    const gl = blitContext(cpuOnlyRenderer());
    const mask = gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT;
    const args: Parameters<typeof gl.blitFramebuffer> = [0, 0, 64, 32, 34, 23, 2, 7, mask, gl.NEAREST];
    const events: string[] = [];
    gl.blitFramebuffer = function (this: WebGL2RenderingContext, ...actual) {
      expect(this).toBe(gl);
      expect(actual).toEqual(args);
      events.push('copy');
    };
    const stop = timeEachBlit(
      gl,
      (buffers, width, height) => {
        expect([buffers, width, height]).toEqual([mask, 32, 16]);
        events.push('begin');
      },
      () => events.push('end')
    );
    gl.blitFramebuffer(...args);
    stop();
    gl.blitFramebuffer(...args);
    expect(events).toEqual(['begin', 'copy', 'end', 'copy']);
  });

  it('ends the timing bracket when the copy throws (error case)', () => {
    const gl = blitContext(cpuOnlyRenderer());
    const failure = new Error('copy failed');
    gl.blitFramebuffer = () => {
      throw failure;
    };
    const events: string[] = [];
    const stop = timeEachBlit(
      gl,
      () => events.push('begin'),
      () => events.push('end')
    );
    expect(() => gl.blitFramebuffer(0, 0, 8, 8, 0, 0, 8, 8, gl.DEPTH_BUFFER_BIT, gl.NEAREST)).toThrow(
      failure
    );
    stop();
    expect(events).toEqual(['begin', 'end']);
  });

  it('keeps a newer recording active when the older one stops first (edge case)', () => {
    const gl = blitContext(cpuOnlyRenderer());
    const original = gl.blitFramebuffer;
    const events: string[] = [];
    const first = timeEachBlit(
      gl,
      () => events.push('first'),
      () => events.push('end first')
    );
    const second = timeEachBlit(
      gl,
      () => events.push('second'),
      () => events.push('end second')
    );
    first();
    gl.blitFramebuffer(0, 0, 8, 8, 0, 0, 8, 8, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    second();
    gl.blitFramebuffer(0, 0, 8, 8, 0, 0, 8, 8, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    expect(events).toEqual(['second', 'end second']);
    expect(gl.blitFramebuffer).toBe(original);
  });
});

describe('framebuffer copies', () => {
  it('restores the context after a draw recording expires before its first frame', async () => {
    vi.useFakeTimers();
    try {
      const renderer = cpuOnlyRenderer();
      const gl = blitContext(renderer);
      const original = gl.blitFramebuffer;
      const profile = timed(renderer);
      const recorded = recordFrames({ frames: 2, draws: 'only' });
      vi.runOnlyPendingTimers();
      await expect(recorded).rejects.toBeInstanceOf(RecordingStalledError);
      runFrames(profile, 0, 1);

      expect(gl.blitFramebuffer).toBe(original);
    } finally {
      vi.useRealTimers();
    }
  });

  it('only watches blits for draw recordings even while the renderer records jobs', async () => {
    const renderer = cpuOnlyRenderer();
    Object.assign(renderer, { state: { bindTexture() {} } });
    const gl = blitContext(renderer);
    const copy = gl.blitFramebuffer;
    const profile = timed(renderer);
    profile.setJobs(new JobRecorder(() => 1).view());
    expect(gl.blitFramebuffer).toBe(copy);
    const recorded = recordFrames({ frames: 2, draws: 'only' });
    runFrames(profile, 0, 2, () =>
      gl.blitFramebuffer(0, 0, 1, 1, 0, 0, 1, 1, gl.DEPTH_BUFFER_BIT, gl.NEAREST)
    );
    expect((await recorded)[0]?.draws).toMatchObject([{ callsPerFrame: 1 }]);
    expect(gl.blitFramebuffer).toBe(copy);
  });

  it('distinguishes zero blits from a window that did not record them', async () => {
    const profile = timed(cpuOnlyRenderer());
    const plain = recordFrames({ frames: 2 });
    const recorded = recordFrames({ frames: 2, draws: true });
    const copies = recordFrames({ frames: 2, draws: 'only' });
    runFrames(profile, 0, 2);
    expect((await plain)[0]?.blitsRecorded).toBeUndefined();
    for (const result of [recorded, copies]) {
      const [view] = await result;
      expect(view).toMatchObject({ blitsRecorded: true, draws: [] });
    }
  });

  it('times the buffers a blit copies without counting a geometry draw', async () => {
    const { gpu, renderer } = drawingRenderer(1);
    const gl = blitContext(renderer);
    const mask = gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT;
    const copy = () => gpu.advanceGpu(3);
    gl.blitFramebuffer = copy;
    const profile = timed(renderer);
    const recorded = recordFrames({ frames: 2, draws: 'only' });
    runFrames(profile, 0, 3, () => {
      withFrameStep(renderer, 'Back buffer copy', () => {
        gpu.advanceGpu(5);
        gl.blitFramebuffer(0, 0, 64, 32, 2, 23, 34, 7, mask, gl.NEAREST);
        gpu.advanceGpu(2);
      });
      gpu.resolve();
    });
    const [view] = await recorded;
    expect(view!.drawCallsPerFrame).toBe(0);
    expect(view!.draws).toEqual([
      expect.objectContaining({
        step: 'Back buffer copy',
        blit: { width: 32, height: 16, colour: true, depth: true, stencil: false },
        callsPerFrame: 1,
        gpuMs: 3,
        gpuSpread: steady(3),
      }),
    ]);
    expect(gl.blitFramebuffer).toBe(copy);
    expect(gpu.state.overlaps).toBe(0);
  });

  it('counts a depth copy apart from a colour copy and a node named Blit without a GPU timer', async () => {
    const renderer = cpuOnlyRenderer();
    const gl = blitContext(renderer);
    const depthStencil = gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT;
    renderer.renderBufferDirect = () => {};
    const profile = timed(renderer);
    const node = named(new THREE.Mesh(), 'Blit');
    const recorded = recordFrames({ frames: 2, draws: true });
    runFrames(profile, 0, 2, () => {
      draw(renderer, node, new THREE.MeshBasicMaterial());
      for (const mask of [depthStencil, gl.COLOR_BUFFER_BIT, gl.COLOR_BUFFER_BIT])
        gl.blitFramebuffer(0, 0, 8, 8, 0, 0, 8, 8, mask, gl.NEAREST);
    });
    const [view] = await recorded;
    const copies = view!.draws!.filter((row) => row.blit);
    expect(copies).toHaveLength(2);
    expect(copies.find((row) => row.blit!.depth)).toMatchObject({
      callsPerFrame: 1,
      gpuMs: null,
      blit: { colour: false, depth: true, stencil: true },
    });
    expect(copies.find((row) => row.blit!.colour)).toMatchObject({
      callsPerFrame: 2,
      gpuMs: null,
      blit: { colour: true, depth: false, stencil: false },
    });
    expect(view!.draws!.filter((row) => !row.blit)).toMatchObject([{ object: 'Blit' }]);
  });

  it('identifies full and partial copies of the same buffer in a performance issue', async () => {
    const renderer = cpuOnlyRenderer();
    const gl = blitContext(renderer);
    const profile = timed(renderer);
    const recorded = recordFrames({ frames: 2, draws: 'only' });
    runFrames(profile, 0, 2, () => {
      for (const width of [64, 32]) {
        gl.blitFramebuffer(0, 0, width, 16, 0, 0, width, 16, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      }
    });
    const url = runIssueUrl({ views: await recorded, functions: { unavailableReason: 'No sampler' } });
    const report = new URL(url).searchParams.get('body');
    expect(report).toContain('counted draws, clears and blits');
    expect(report).toContain('depth 64×16');
    expect(report).toContain('depth 32×16');
  });
});

describe('recordFrames with draws', () => {
  it('names an overlay draw after the node of its seat', async () => {
    const renderer = cpuOnlyRenderer();
    renderer.renderBufferDirect = () => {};
    const profile = timed(renderer);
    const seat = new OverlaySeat();
    named(new THREE.Group(), 'Shape').add(seat);
    const outline = new THREE.LineSegments();
    named(new THREE.Object3D(), 'Overlays').add(seat.overlay.add(outline));
    const recorded = recordFrames({ frames: 2, draws: true });
    runFrames(profile, 0, 2, () => draw(renderer, outline, new THREE.LineBasicMaterial()));
    expect((await recorded)[0]!.draws).toMatchObject([{ object: 'Shape' }]);
  });

  /** Two frames: each draws the floor twice and a wall once in Scene draw, and the wall in Shadows. */
  async function recordedDraws(): Promise<FrameRecording> {
    const { gpu, renderer } = drawingRenderer(2);
    const profile = timed(renderer);
    const floor = named(new THREE.Mesh(), 'Floor');
    const wall = new THREE.Mesh();
    named(new THREE.Group(), 'Wall').add(wall);
    const lit = named(new THREE.MeshStandardMaterial(), 'ground.gdshader');
    const depth = new THREE.MeshDepthMaterial();
    const recorded = recordFrames({ frames: 2, draws: true });
    runFrames(profile, 0, 3, () => {
      withFrameStep(renderer, 'Scene draw', () => {
        draw(renderer, floor, lit);
        gpu.advanceGpu(5);
        draw(renderer, floor, lit);
        draw(renderer, wall, lit);
        withFrameStep(renderer, 'Shadows', () => draw(renderer, wall, depth));
      });
      gpu.resolve();
    });
    const [recording] = await recorded;
    return recording!;
  }

  it('gives each step, object and material its GPU time and calls per frame, slowest first', async () => {
    const { draws } = await recordedDraws();
    expect(draws).toEqual([
      {
        step: 'Scene draw',
        object: 'Floor',
        material: 'ground.gdshader',
        gpuMs: 4,
        gpuSpread: steady(4),
        callsPerFrame: 2,
      },
      {
        step: 'Scene draw',
        object: 'Wall',
        material: 'ground.gdshader',
        gpuMs: 2,
        gpuSpread: steady(2),
        callsPerFrame: 1,
      },
      {
        step: 'Shadows',
        object: 'Wall',
        material: 'MeshDepthMaterial',
        gpuMs: 2,
        gpuSpread: steady(2),
        callsPerFrame: 1,
      },
    ]);
  });

  it("leaves the frames drawn before the recording, whose GPU times arrive late, out of each draw's time", async () => {
    const { gpu, renderer } = drawingRenderer(2);
    const profile = timed(renderer);
    const floor = named(new THREE.Mesh(), 'Floor');
    runFrames(profile, 0, 3, () => draw(renderer, floor, new THREE.MeshBasicMaterial()));
    const recorded = recordFrames({ frames: 4, draws: true });
    runFrames(profile, 3, 5, () => {
      draw(renderer, floor, new THREE.MeshBasicMaterial());
      gpu.resolve();
    });
    const [recording] = await recorded;
    expect(recording!.draws![0]!.gpuMs).toBe(2);
  });

  it('times a clear as its own entry, named after the target it clears', async () => {
    const { gpu, renderer } = drawingRenderer(2);
    const atlas = new THREE.WebGLRenderTarget(4, 4);
    atlas.texture.name = 'DirectionalShadowAtlasColour';
    renderer.getRenderTarget = () => atlas;
    renderer.clear = () => gpu.advanceGpu(3);
    const profile = timed(renderer);
    const recorded = recordFrames({ frames: 2, draws: true });
    runFrames(profile, 0, 3, () => {
      withFrameStep(renderer, 'Shadows', () => renderer.clear());
      gpu.resolve();
    });
    const [recording] = await recorded;
    expect(recording!.draws).toEqual([
      {
        step: 'Shadows',
        object: 'Clear',
        material: 'DirectionalShadowAtlasColour',
        gpuMs: 3,
        gpuSpread: steady(3),
        callsPerFrame: 1,
      },
    ]);
  });

  it('names a clear of a target whose texture has no name apart from the canvas (edge case)', async () => {
    const { gpu, renderer } = drawingRenderer(2);
    const cube = new THREE.WebGLCubeRenderTarget(4);
    renderer.getRenderTarget = () => cube;
    renderer.clear = () => gpu.advanceGpu(1);
    const profile = timed(renderer);
    const recorded = recordFrames({ frames: 2, draws: true });
    runFrames(profile, 0, 3, () => {
      renderer.clear();
      gpu.resolve();
    });
    const [recording] = await recorded;
    expect(recording!.draws![0]).toMatchObject({ object: 'Clear', material: 'unnamed target' });
  });

  it('names a clear of the canvas after the canvas (edge case)', async () => {
    const { gpu, renderer } = drawingRenderer(2);
    renderer.getRenderTarget = () => null;
    renderer.clear = () => gpu.advanceGpu(1);
    const profile = timed(renderer);
    const recorded = recordFrames({ frames: 2, draws: true });
    runFrames(profile, 0, 3, () => {
      renderer.clear();
      gpu.resolve();
    });
    const [recording] = await recorded;
    expect(recording!.draws![0]).toMatchObject({ object: 'Clear', material: 'canvas' });
  });

  it('keeps the steps summing to the frame GPU time while it times each draw', async () => {
    const { timings } = await recordedDraws();
    expect(timings.gpuMs).toBe(13);
    expect(timings.steps.map((s) => [s.step, s.gpuMs])).toEqual([
      ['Scene draw', 11],
      ['Shadows', 2],
      ['Other', 0],
    ]);
  });
});

describe('the spread of a recording', () => {
  it('groups repeated steps by frame and measures each on the same slow frames, including ties', async () => {
    const { gpu, renderer } = drawingRenderer(0);
    const profile = timed(renderer);
    const recorded = recordFrames({ frames: 10, waitForGpu: true });
    const shadowMs = [0, 4, 0, 5, 0, 3, 0, 0, 2, 1];
    const otherMs = [1, 2, 3, 4, 5, 6, 7, 13, 11, 12];
    let frame = 0;
    runFrames(profile, 0, 12, () => {
      gpu.resolve();
      const shadows = shadowMs[frame] ?? 80;
      for (let i = 0; i < 2; i++) {
        if (shadows) withFrameStep(renderer, 'Shadows', () => gpu.advanceGpu(shadows / 2));
        gpu.advanceGpu((otherMs[frame] ?? 60) / 2);
      }
      frame++;
    });
    const [report] = await recorded;
    expect(report!.timings.gpuSamples).toBe(10);
    expect(report!.gpuSpread?.highMs).toBe(13);
    expect(report!.timings.steps).toMatchObject([
      { step: 'Shadows', gpuMs: 1.5, gpuSpread: { lowMs: 0, medianMs: 1, highMs: 4, slowFrameMeanMs: 1 } },
      { step: 'Other', gpuSpread: { lowMs: 2, medianMs: 6, highMs: 12, slowFrameMeanMs: 12 } },
    ]);
  });

  it("gives each draw's 10th and 90th percentile over the frames, so a paste shows its noise", async () => {
    const { gpu, renderer } = drawingRenderer(0);
    const profile = timed(renderer);
    const floor = named(new THREE.Mesh(), 'Floor');
    let frame = 0;
    renderer.renderBufferDirect = () => gpu.advanceGpu(frame % 2 === 0 ? 1 : 3);
    const recorded = recordFrames({ frames: 10, draws: true });
    runFrames(profile, 0, 11, () => {
      frame += 1;
      draw(renderer, floor, new THREE.MeshBasicMaterial());
      gpu.resolve();
    });
    const [recording] = await recorded;
    expect(recording!.draws![0]!.gpuSpread).toMatchObject({ lowMs: 1, highMs: 3 });
    expect(recording!.gpuSpread).toMatchObject({ lowMs: 1, highMs: 3 });
  });
});

describe('recordFrames with draws and no timer query', () => {
  it('still counts the calls of each draw, with no GPU time', async () => {
    const renderer = cpuOnlyRenderer();
    renderer.renderBufferDirect = () => {};
    const profile = timed(renderer);
    const recorded = recordFrames({ frames: 2, draws: true });
    runFrames(profile, 0, 3, () =>
      draw(renderer, named(new THREE.Mesh(), 'Floor'), new THREE.MeshBasicMaterial())
    );
    const [recording] = await recorded;
    expect(recording!.timings.steps).toMatchObject([{ step: 'Other', gpuMs: null, gpuSpread: null }]);
    expect(recording!.draws).toEqual([
      {
        step: 'Other',
        object: 'Floor',
        material: 'MeshBasicMaterial',
        gpuMs: null,
        gpuSpread: null,
        callsPerFrame: 1,
      },
    ]);
  });
});

describe('timeEachDraw', () => {
  it("restores the renderer's own draw once removed", () => {
    const renderer = cpuOnlyRenderer();
    const own = () => {};
    const ownClear = () => {};
    renderer.renderBufferDirect = own;
    renderer.clear = ownClear;
    timeEachDraw(renderer, {
      beginDraw: () => {},
      beginClear: () => {},
      end: () => {},
    })();
    expect(renderer.renderBufferDirect).toBe(own);
    expect(renderer.clear).toBe(ownClear);
  });

  it('brackets no draw of an empty range, which draws nothing', () => {
    const renderer = cpuOnlyRenderer();
    renderer.renderBufferDirect = () => {};
    const begun: string[] = [];
    timeEachDraw(renderer, {
      beginDraw: (object) => begun.push(object.name),
      beginClear: () => {},
      end: () => {},
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(geometry);
    renderer.renderBufferDirect(
      new THREE.Camera(),
      new THREE.Scene(),
      geometry,
      mesh.material as THREE.Material,
      mesh,
      null as unknown as THREE.GeometryGroup
    );
    expect(begun).toEqual([]);
  });

  it("brackets a lowered pass that replays outside three's draw, until removed", () => {
    const renderer = cpuOnlyRenderer();
    const begun: string[] = [];
    const remove = timeEachDraw(renderer, {
      beginDraw: (object) => begun.push(object.name),
      beginClear: () => {},
      end: () => begun.push('end'),
    });
    const pass = Object.assign(new THREE.Object3D(), { name: 'glow' });
    replayHooksOf(renderer).brackets?.beginDraw(pass, new THREE.MeshBasicMaterial());
    replayHooksOf(renderer).brackets?.end();
    remove();
    expect([begun, replayHooksOf(renderer).brackets]).toEqual([['glow', 'end'], null]);
  });

  it('ignores a restored replay hook removed before the newer one', () => {
    const renderer = cpuOnlyRenderer();
    const hooks = { beginDraw: vi.fn(), beginClear: vi.fn(), end: vi.fn() };
    const older = timeEachDraw(renderer, hooks);
    const newer = timeEachDraw(renderer, hooks);
    older();
    newer();
    const replay = replayHooksOf(renderer).brackets;
    replay?.beginDraw(new THREE.Mesh(), new THREE.MeshBasicMaterial());
    replay?.end();
    expect(hooks.beginDraw).not.toHaveBeenCalled();
    expect(hooks.end).not.toHaveBeenCalled();
  });

  it('keeps a hook installed over it, which still calls it (edge case)', () => {
    const renderer = cpuOnlyRenderer();
    renderer.renderBufferDirect = () => {};
    renderer.clear = () => {};
    const remove = timeEachDraw(renderer, { beginDraw: () => {}, beginClear: () => {}, end: () => {} });
    const over: THREE.WebGLRenderer['renderBufferDirect'] = () => {};
    const overClear: THREE.WebGLRenderer['clear'] = () => {};
    renderer.renderBufferDirect = over;
    renderer.clear = overClear;
    remove();
    expect(renderer.renderBufferDirect).toBe(over);
    expect(renderer.clear).toBe(overClear);
  });
});

describe('DrawSources', () => {
  it('gives one source for each step, object and material', () => {
    const sources = new DrawSources();
    const floor = named(new THREE.Mesh(), 'Floor');
    const material = new THREE.MeshBasicMaterial();

    expect(sources.of('Shadows', floor, material)).toBe(sources.of('Shadows', floor, material));
  });

  it('names a material by its type when it has no name (edge case)', () => {
    const source = new DrawSources().of(
      'Other',
      named(new THREE.Mesh(), 'Floor'),
      new THREE.MeshBasicMaterial()
    );

    expect(source).toEqual({ step: 'Other', object: 'Floor', material: 'MeshBasicMaterial' });
  });

  it('tells the same object apart in another step', () => {
    const sources = new DrawSources();
    const floor = named(new THREE.Mesh(), 'Floor');
    const material = new THREE.MeshBasicMaterial();

    expect(sources.of('Shadows', floor, material)).not.toBe(sources.of('Other', floor, material));
  });

  it('tells a clear apart from an object named like one (edge case)', () => {
    const sources = new DrawSources();
    const material = new THREE.MeshBasicMaterial();
    material.name = 'canvas';

    expect(sources.ofClear('Other', null)).not.toBe(
      sources.of('Other', named(new THREE.Mesh(), 'Clear'), material)
    );
  });

  it('attributes a depth-only clear to the depth texture and keeps the colour clear separate', () => {
    const target = new THREE.WebGLRenderTarget(32, 32);
    target.texture.name = 'colour';
    target.depthTexture = new THREE.DepthTexture(32, 32);
    target.depthTexture.name = 'depth';
    const sources = new DrawSources();
    expect(sources.ofClear('Shadows', target, false).material).toBe('depth');
    expect(sources.ofClear('Shadows', target).material).toBe('colour');
  });

  it('keeps clears with an unnamed depth attachment separate by target', () => {
    const canvas = new THREE.WebGLRenderTarget(32, 32);
    const world = new THREE.WebGLRenderTarget(32, 32);
    canvas.texture.name = 'Canvas2D::frame';
    world.texture.name = 'Camera::world';
    world.depthTexture = new THREE.DepthTexture(32, 32);
    const sources = new DrawSources();
    expect(sources.ofClear('Other', canvas, false).material).toBe(canvas.texture.name);
    expect(sources.ofClear('Other', world, false).material).toBe(world.texture.name);
    expect(sources.ofClear('Other', null, false).material).toBe('canvas');
  });
});

describe('addDrawGpuTime', () => {
  const source = { step: 'Other', object: 'Floor', material: 'MeshBasicMaterial' } as const;

  /** Fails `recording` to clear its stall timer, with its rejection handled. */
  function close(recording: Recording): void {
    recording.result.catch(() => {});
    recording.fail('the test ended');
  }

  it('adds the time to each recording that times draws', () => {
    const recording = new Recording({ frames: 2, draws: true }, () => {});
    addDrawGpuTime([recording], source, 5, 1);
    addDrawGpuTime([recording], source, 3, 1);
    close(recording);

    expect(recording.drawGpuNs.get(source)).toBe(8);
  });

  it('leaves a recording that does not time draws without draw times (edge case)', () => {
    const recording = new Recording({ frames: 2 }, () => {});
    addDrawGpuTime([recording], source, 5, 1);
    close(recording);

    expect(recording.drawGpuNs.size).toBe(0);
  });
});
