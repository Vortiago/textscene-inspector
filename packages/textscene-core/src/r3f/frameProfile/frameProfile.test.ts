import type * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  withFrameStep,
  countSceneRender,
  countSpatialSceneRead,
  countWorldTransforms,
  countCameraBounds,
  withBoundsScan,
  beginCameraCull,
  endCameraCull,
  countPositionalShadows,
  countShadowAtlas,
  countShadowDraws,
  countShadowRecords,
  openViewDraw,
  closeViewDraw,
  countParticleWork,
  innermostStep,
  localViewDevices,
  startFrameCount,
} from './frameProfile';
import type { FrameStats } from './frameStats';
import {
  cpuOnlyRenderer,
  FRAME_INTERVAL_MS,
  FRAMES_PER_WINDOW,
  manualClock,
  profiledWindow,
  stepCpuMs,
  timingsOf,
  startFrameProfile,
  timerContext,
} from './frameProfile.testkit';

/** A CPU-only renderer, its clock, and a window helper that profiles it. */
function cpuOnly() {
  const renderer = cpuOnlyRenderer();
  const clock = manualClock();
  return { renderer, clock, window: (frame: () => void) => profiledWindow(renderer, clock.now, frame) };
}

describe('startFrameProfile', () => {
  it('reads the current drawing size without changing a previous device sample', () => {
    const renderer = cpuOnlyRenderer();
    renderer.domElement.height = 90;
    const profile = startFrameCount(renderer, () => {});
    onTestFinished(() => profile.stop());
    const before = localViewDevices();
    renderer.domElement.height = 180;
    expect(localViewDevices()).toMatchObject([{ canvas: { height: 180 } }]);
    expect(before).toMatchObject([{ canvas: { height: 90 } }]);
  });

  it('keeps one device when the old profile unmounts after its replacement', () => {
    const renderer = cpuOnlyRenderer();
    const first = startFrameCount(renderer, () => {});
    const second = startFrameCount(renderer, () => {});
    onTestFinished(() => second.stop());
    expect(localViewDevices()).toHaveLength(1);
    first.stop();
    expect(localViewDevices()).toHaveLength(1);
    second.stop();
    expect(localViewDevices()).toEqual([]);
  });

  it('forgets only the stopped view when two drawings share a thread', () => {
    const a = cpuOnlyRenderer();
    const b = cpuOnlyRenderer();
    a.domElement.width = 120;
    b.domElement.width = 360;
    const first = startFrameCount(a, () => {});
    const second = startFrameCount(b, () => {});
    onTestFinished(() => first.stop());
    onTestFinished(() => second.stop());
    expect(localViewDevices().map(({ canvas }) => canvas.width)).toEqual(expect.arrayContaining([120, 360]));
    first.stop();
    expect(localViewDevices()).toMatchObject([{ canvas: { width: 360 } }]);
    second.stop();
    expect(localViewDevices()).toEqual([]);
  });

  it('publishes the frame rate and the mean frame interval once a window of frames has passed', () => {
    const { clock, window } = cpuOnly();
    const stats = window(() => clock.advance(4));
    expect(stats).toMatchObject({ frameMs: 20, fps: 50, cpuMs: 4 });
  });

  it('averages upload extents over frames', () => {
    const { renderer, window } = cpuOnly();
    const gl = renderer.getContext();
    gl.texSubImage2D = () => {};
    const data = new Uint8Array(32);
    let frame = 0;
    const stats = window(() => {
      if (frame++ % 2 === 0) gl.texSubImage2D(0, 0, 0, 0, 4, 2, 0, 0, data);
    });
    expect(timingsOf(stats)).toMatchObject({ uploadsPerFrame: 0.5, uploadedTexelsPerFrame: 4 });
  });

  it('restores the original upload function when the profile stops', () => {
    const { renderer, window } = cpuOnly();
    const gl = renderer.getContext();
    const upload = () => {};
    gl.texSubImage2D = upload;
    window(() => {});
    expect(gl.texSubImage2D).toBe(upload);
  });

  it('counts a partial uniform block write every second frame apart from the texture uploads', () => {
    const { renderer, window } = cpuOnly();
    const gl = renderer.getContext() as WebGL2RenderingContext;
    Object.assign(gl, { UNIFORM_BUFFER: 0x8a11, bufferSubData: () => {} });
    const values = new Float32Array(16);
    let frame = 0;
    const write = gl.bufferSubData;
    const stats = window(() => {
      if (frame++ % 2 === 0) gl.bufferSubData(gl.UNIFORM_BUFFER, 0, values, 2, 8);
    });
    expect(timingsOf(stats)).toMatchObject({
      uploadsPerFrame: 0,
      uploadedTexelsPerFrame: 0,
      uniformBufferUploadsPerFrame: 0.5,
      uniformBufferBytesPerFrame: 16,
    });
    expect(gl.bufferSubData).toBe(write);
  });

  it('publishes the programs the renderer holds at the end of the window', () => {
    const renderer = cpuOnlyRenderer();
    const clock = manualClock();
    renderer.info.programs = [{}, {}, {}] as unknown as THREE.WebGLProgram[];
    const stats = profiledWindow(renderer, clock.now, () => clock.advance(1));
    expect(stats.programs).toBe(3);
  });

  it('publishes nothing before a window of frames has passed (edge case)', () => {
    const published: FrameStats[] = [];
    const profile = startFrameProfile(
      cpuOnlyRenderer(),
      (stats) => published.push(stats),
      () => 0
    );
    for (let frame = 0; frame < FRAMES_PER_WINDOW - 1; frame++) {
      profile.beginFrame(frame * FRAME_INTERVAL_MS);
      profile.endFrame();
    }
    expect(published).toEqual([]);
  });

  it('gives each step its own time, without the time of the steps nested in it', () => {
    const { renderer, clock, window } = cpuOnly();
    const stats = window(() => {
      clock.advance(1);
      withFrameStep(renderer, 'Scene draw', () => {
        clock.advance(2);
        withFrameStep(renderer, 'Shadows', () => {
          clock.advance(3);
        });
        clock.advance(2);
      });
      clock.advance(1);
    });
    expect(stepCpuMs(stats)).toEqual([
      ['Scene draw', 4],
      ['Shadows', 3],
      ['Other', 2],
    ]);
    expect(stats.cpuMs).toBe(9);
  });

  it('counts a step that runs several times in a frame once per run', () => {
    const { renderer, clock, window } = cpuOnly();
    const stats = window(() => {
      for (let run = 0; run < 3; run++) {
        withFrameStep(renderer, 'Shadows', () => {
          clock.advance(1);
        });
      }
    });
    expect(timingsOf(stats).steps.find((s) => s.step === 'Shadows')).toMatchObject({
      cpuMs: 3,
      runsPerFrame: 3,
    });
  });

  it('counts submitted geometry once in the innermost step, including renderer passes', () => {
    const { renderer, window } = cpuOnly();
    const render = renderer.info.render;
    const stats = window(() => {
      render.lines += 9;
      withFrameStep(renderer, 'Scene draw', () => {
        render.triangles += 6;
        withFrameStep(renderer, 'Back buffer copy', () => {
          render.points += 176 * 8 * 130 * 8;
          render.triangles += 1;
        });
        render.points += 7;
        render.triangles += 8;
      });
    });
    expect(timingsOf(stats).steps).toMatchObject([
      { step: 'Scene draw', trianglesPerFrame: 14, linesPerFrame: 0, pointsPerFrame: 7 },
      { step: 'Back buffer copy', trianglesPerFrame: 1, linesPerFrame: 0, pointsPerFrame: 176 * 8 * 130 * 8 },
      { step: 'Other', trianglesPerFrame: 0, linesPerFrame: 9, pointsPerFrame: 0 },
    ]);
    expect(stats.primitivesPerFrame).toBe(0);
  });

  it("counts each step's own draw calls per frame, and the frame's", () => {
    const { renderer, window } = cpuOnly();
    const stats = window(() => {
      renderer.info.render.calls += 1;
      withFrameStep(renderer, 'Scene draw', () => {
        renderer.info.render.calls += 5;
        withFrameStep(renderer, 'Shadows', () => {
          renderer.info.render.calls += 3;
        });
      });
    });
    expect(timingsOf(stats).steps.map((s) => [s.step, s.drawCallsPerFrame])).toEqual([
      ['Scene draw', 5],
      ['Shadows', 3],
      ['Other', 1],
    ]);
    expect(stats.drawCallsPerFrame).toBe(9);
  });

  it("keeps the count across a frame's renders, which three's renderer resets per render", () => {
    const renderer = cpuOnlyRenderer();
    startFrameProfile(renderer, () => {});
    expect(renderer.info.autoReset).toBe(false);
  });

  it("leaves the renderer's count resetting per render once stopped (error case)", () => {
    const renderer = cpuOnlyRenderer();
    startFrameProfile(renderer, () => {});
    startFrameProfile(renderer, () => {}).stop();
    expect(renderer.info.autoReset).toBe(true);
  });

  it('keeps the count across renders while a replaced profile stops again (edge case)', () => {
    const renderer = cpuOnlyRenderer();
    const replaced = startFrameProfile(renderer, () => {});
    startFrameProfile(renderer, () => {});
    replaced.stop();
    expect(renderer.info.autoReset).toBe(false);
  });

  it('reports no GPU time when the context offers no timer query', () => {
    const { window } = cpuOnly();
    expect(timingsOf(window(() => {}))).toMatchObject({ hasGpuTimer: false, gpuMs: null });
  });

  it('records nothing once stopped (error case)', () => {
    const renderer = cpuOnlyRenderer();
    const published: FrameStats[] = [];
    const profile = startFrameProfile(
      renderer,
      (stats) => published.push(stats),
      () => 0
    );
    profile.stop();
    for (let frame = 0; frame < FRAMES_PER_WINDOW; frame++) {
      profile.beginFrame(frame * FRAME_INTERVAL_MS);
      withFrameStep(renderer, 'Shadows', () => {});
      profile.endFrame();
    }
    expect(published).toEqual([]);
  });

  it('bills only the failed draw to its step when the frame continues', () => {
    const { renderer, clock, window } = cpuOnly();
    const stats = window(() => {
      withFrameStep(renderer, 'Shadows', () => clock.advance(1));
      expect(() =>
        withFrameStep(renderer, 'Depth prepass', () => {
          clock.advance(1);
          throw new Error('draw failed');
        })
      ).toThrow('draw failed');
      withFrameStep(renderer, 'Scene draw', () => clock.advance(1));
      clock.advance(1);
    });
    expect(stepCpuMs(stats)).toEqual([
      ['Scene draw', 1],
      ['Depth prepass', 1],
      ['Shadows', 1],
      ['Other', 1],
    ]);
  });
});

describe('scene work', () => {
  it('counts the scene reads of each view separately from GPU uploads', () => {
    const { renderer, window } = cpuOnly();
    const other = cpuOnlyRenderer();
    const stats = window(() => {
      countSpatialSceneRead(renderer);
      countSpatialSceneRead(other);
      countSpatialSceneRead(renderer);
    });
    expect(timingsOf(stats)).toMatchObject({
      spatialSceneReadsPerFrame: 2,
      spatialBlockPacksPerFrame: 0,
      uniformBufferUploadsPerFrame: 0,
    });
  });

  it('averages a single spatial scene read over frames with and without spatial draws', () => {
    const { renderer, window } = cpuOnly();
    let frame = 0;
    const stats = window(() => {
      if (frame++ === 0) countSpatialSceneRead(renderer);
    });
    expect(timingsOf(stats).spatialSceneReadsPerFrame).toBe(1 / FRAMES_PER_WINDOW);
  });

  it('combines work from multiple camera passes in a frame', () => {
    const { renderer, window } = cpuOnly();
    const stats = window(() => {
      countWorldTransforms(renderer, 4);
      countCameraBounds(renderer, 3, 5, 2);
      countWorldTransforms(renderer, 1);
      countCameraBounds(renderer, 0, 5, 4);
    });
    expect(timingsOf(stats)).toMatchObject({
      worldTransformsPerFrame: 5,
      boundsUpdatesPerFrame: 3,
      boundsTestedPerFrame: 10,
      boundsInViewPerFrame: 6,
    });
  });

  it('excludes work from a different renderer without a profile', () => {
    const other = cpuOnlyRenderer();
    const { window } = cpuOnly();
    const stats = window(() => {
      countWorldTransforms(other, 1);
      countCameraBounds(other, 2, 4, 3);
    });
    expect(timingsOf(stats)).toMatchObject({
      worldTransformsPerFrame: 0,
      boundsUpdatesPerFrame: 0,
      boundsTestedPerFrame: 0,
      boundsInViewPerFrame: 0,
    });
  });

  it('adds the packed and render-list stages and separates them from the enclosing draw', () => {
    const { renderer, clock, window } = cpuOnly();
    let frame = 0;
    const stats = window(() => {
      withFrameStep(renderer, 'Scene draw', () => {
        withFrameStep(renderer, 'World transforms', () => {
          countWorldTransforms(renderer, frame++ % 2 === 0 ? 3 : 0);
          clock.advance(2);
        });
        withBoundsScan(renderer, (ms) => clock.advance(ms), 1);
        countCameraBounds(renderer, 1, 4, 3);
        const outer = beginCameraCull(renderer);
        clock.advance(4);
        endCameraCull(renderer, outer);
        expect(innermostStep(renderer)).toBe('Scene draw');
        clock.advance(3);
      });
    });
    expect(timingsOf(stats)).toMatchObject({
      worldTransformsPerFrame: 1.5,
      boundsUpdatesPerFrame: 1,
      boundsTestedPerFrame: 4,
      boundsInViewPerFrame: 3,
    });
    expect(timingsOf(stats).steps.find((s) => s.step === 'Camera cull')?.runsPerFrame).toBe(1);
    expect(stepCpuMs(stats)).toEqual(
      expect.arrayContaining([
        ['World transforms', 2],
        ['Camera cull', 5],
        ['Scene draw', 3],
      ])
    );
  });

  it('counts both views even when only one camera has packed bounds to scan', () => {
    const { renderer, clock, window } = cpuOnly();
    const stats = window(() => {
      withBoundsScan(renderer, (ms) => clock.advance(ms), 1);
      for (let i = 0; i < 2; i++) {
        const outer = beginCameraCull(renderer);
        clock.advance(2);
        endCameraCull(renderer, outer);
      }
    });
    expect(timingsOf(stats).steps.find((s) => s.step === 'Camera cull')).toMatchObject({
      cpuMs: 5,
      runsPerFrame: 2,
    });
  });

  it('restores the enclosing step after a failed scan and scans without a profile', () => {
    const renderer = cpuOnlyRenderer();
    const fail = () => {
      throw new Error('interrupted scan');
    };
    expect(() => withBoundsScan(renderer, fail, undefined)).toThrow('interrupted scan');
    const profile = startFrameCount(renderer, () => {});
    profile.beginFrame(0);
    withFrameStep(renderer, 'Scene draw', () => {
      expect(() => withBoundsScan(renderer, fail, undefined)).toThrow('interrupted scan');
      expect(innermostStep(renderer)).toBe('Scene draw');
    });
    profile.stop();
  });
});

describe('countShadowRecords', () => {
  it.each([
    [0, 0, 0],
    [3, 448, 1],
    [7, 0, 0],
  ])('keeps %s more shadow objects than calls with %s bytes written', (extra, bytes, uploads) => {
    const { renderer, window } = cpuOnly();
    const stats = window(() => {
      openViewDraw(renderer);
      countShadowDraws(renderer, () => {
        renderer.info.render.calls += 2;
      });
      countShadowRecords(renderer, extra, bytes);
      closeViewDraw(renderer, 4, 12);
    });
    expect(stats.objectsPerFrame).toBe(6 + extra);
    expect(stats.timings).toMatchObject({
      shadowObjectsPerFrame: 2 + extra,
      shadowDrawCallsPerFrame: 2,
      shadowRecordBytesPerFrame: bytes,
      shadowRecordUploadsPerFrame: uploads,
    });
  });
});

describe('countShadowAtlas', () => {
  it.each([0, 1, 2])('counts a depth pass and %s colour passes through all views', (passes) => {
    const renderer = cpuOnlyRenderer();
    let window: FrameStats | null = null;
    const profile = startFrameProfile(
      renderer,
      (stats) => (window ??= stats),
      () => 0
    );
    for (let frame = 0; frame < FRAMES_PER_WINDOW; frame++) {
      profile.beginFrame(frame * FRAME_INTERVAL_MS);
      countShadowAtlas(renderer, false);
      for (let view = 0; view < passes; view++) countShadowAtlas(renderer, true);
      profile.endFrame();
    }
    expect(timingsOf(window)).toMatchObject({
      depthOnlyShadowPassesPerFrame: 1,
      colourShadowPassesPerFrame: passes,
    });
    profile.stop();
  });
});

describe('countPositionalShadows', () => {
  it('counts updates, tightly culled updates and preserved maps across viewport passes', () => {
    const renderer = cpuOnlyRenderer();
    let window: FrameStats | null = null;
    const profile = startFrameProfile(
      renderer,
      (stats) => (window ??= stats),
      () => 0
    );
    for (let frame = 0; frame < FRAMES_PER_WINDOW; frame++) {
      profile.beginFrame(frame * FRAME_INTERVAL_MS);
      countPositionalShadows(renderer, 2, 4, 1);
      if (frame % 2 === 0) countPositionalShadows(renderer, 1, 2, 0);
      profile.endFrame();
    }
    expect(timingsOf(window)).toMatchObject({
      positionalShadowUpdatesPerFrame: 2.5,
      positionalShadowReusesPerFrame: 5,
      tightShadowUpdatesPerFrame: 1,
    });
    profile.stop();
  });
});

describe('countParticleWork', () => {
  it('includes additional fixed steps and pose reads issued after the frame closes', () => {
    const renderer = cpuOnlyRenderer();
    let window: FrameStats | null = null;
    const profile = startFrameProfile(
      renderer,
      (stats) => (window ??= stats),
      () => 0
    );
    for (let index = 0; index < FRAMES_PER_WINDOW; index++) {
      profile.beginFrame(index * FRAME_INTERVAL_MS);
      countParticleWork(renderer, 'particleSteps');
      profile.endFrame();
      if (index % 2 === 0) {
        countParticleWork(renderer, 'particleSteps');
        countParticleWork(renderer, 'particleReadbacks');
      }
    }
    expect(timingsOf(window)).toMatchObject({ particleStepsPerFrame: 1.5, particleReadbacksPerFrame: 0.5 });
    profile.stop();
    expect(() => countParticleWork(renderer, 'particleSteps')).not.toThrow();
  });
});

describe('countSceneRender', () => {
  it('counts the scene renders between frames, per frame', () => {
    const renderer = cpuOnlyRenderer();
    let window: FrameStats | null = null;
    const profile = startFrameProfile(
      renderer,
      (stats) => (window ??= stats),
      () => 0
    );
    for (let index = 0; index < FRAMES_PER_WINDOW; index++) {
      profile.beginFrame(index * FRAME_INTERVAL_MS);
      profile.endFrame();
      if (index % 2 === 0) countSceneRender(renderer);
    }
    expect(timingsOf(window).sceneRendersPerFrame).toBe(0.5);
  });

  it('counts none while the timings are off, as the overlay shows no count', () => {
    const renderer = cpuOnlyRenderer();
    let window: FrameStats | null = null;
    const profile = startFrameCount(
      renderer,
      (stats) => (window ??= stats),
      () => 0
    );
    const halfWindow = FRAMES_PER_WINDOW / 2;
    for (let index = 0; index < FRAMES_PER_WINDOW; index++) {
      if (index === halfWindow) profile.startTimings();
      else if (index < halfWindow) countSceneRender(renderer);
      profile.beginFrame(index * FRAME_INTERVAL_MS);
      profile.endFrame();
    }
    expect(timingsOf(window).sceneRendersPerFrame).toBe(0);
  });

  it('does nothing on a renderer with no profile (edge case)', () => {
    expect(() => countSceneRender(cpuOnlyRenderer())).not.toThrow();
  });
});

describe('withFrameStep', () => {
  it('runs the draw outside a frame without opening a step', () => {
    const renderer = cpuOnlyRenderer();
    const profile = startFrameProfile(renderer, () => {});
    withFrameStep(renderer, 'Scene draw', () => expect(innermostStep(renderer)).toBeNull());
    profile.stop();
  });

  it('runs the draw on a renderer with no profile', () => {
    let draws = 0;
    withFrameStep(cpuOnlyRenderer(), 'Shadows', () => draws++);
    expect(draws).toBe(1);
  });
});

describe('innermostStep', () => {
  function inFrame() {
    const renderer = cpuOnlyRenderer();
    startFrameProfile(renderer, () => {}).beginFrame(0);
    return renderer;
  }

  it('names the innermost open step', () => {
    const renderer = inFrame();
    withFrameStep(renderer, 'Compositor', () => {
      withFrameStep(renderer, 'Scene draw', () => {
        expect(innermostStep(renderer)).toBe('Scene draw');
      });
    });
  });

  it('also enters the camera list with timings off', () => {
    const renderer = cpuOnlyRenderer();
    const profile = startFrameCount(renderer, () => {});
    profile.beginFrame(0);
    withFrameStep(renderer, 'Scene draw', () => {
      const outer = beginCameraCull(renderer);
      expect(innermostStep(renderer)).toBe('Camera cull');
      endCameraCull(renderer, outer);
      expect(innermostStep(renderer)).toBe('Scene draw');
    });
    profile.stop();
  });

  it('is null in a frame with no step open', () => {
    expect(innermostStep(inFrame())).toBeNull();
  });

  it('is null on a renderer with no profile (edge case)', () => {
    expect(innermostStep(cpuOnlyRenderer())).toBeNull();
  });
});

describe('startFrameProfile on a context with a GPU timer', () => {
  /** A frame of 1 ms GPU outside every step, 4 ms in Shadows, and 2 ms in Fog nested in it. */
  function gpuFrame(gpu: ReturnType<typeof timerContext>): void {
    gpu.advanceGpu(1);
    withFrameStep(gpu.renderer, 'Shadows', () => {
      gpu.advanceGpu(4);
      withFrameStep(gpu.renderer, 'Fog', () => {
        gpu.advanceGpu(2);
      });
    });
  }

  it("gives each step its own GPU time once the frame's results arrive", () => {
    const gpu = timerContext();
    const stats = profiledWindow(
      gpu.renderer,
      () => 0,
      () => {
        gpuFrame(gpu);
        gpu.resolve();
      }
    );
    expect(timingsOf(stats).gpuMs).toBe(7);
    expect(timingsOf(stats).steps.map((s) => [s.step, s.gpuMs])).toEqual([
      ['Shadows', 4],
      ['Fog', 2],
      ['Other', 1],
    ]);
  });

  it('runs one timer query at a time, as WebGL allows', () => {
    const gpu = timerContext();
    profiledWindow(
      gpu.renderer,
      () => 0,
      () => gpuFrame(gpu)
    );
    expect(gpu.state.overlaps).toBe(0);
  });

  it('reports a GPU timer with no time while no result has arrived', () => {
    const gpu = timerContext();
    const stats = profiledWindow(
      gpu.renderer,
      () => 0,
      () => gpuFrame(gpu)
    );
    expect(timingsOf(stats)).toMatchObject({ hasGpuTimer: true, gpuMs: null });
  });

  it('drops disjoint GPU timings but keeps the spatial scene reads on the CPU', () => {
    const gpu = timerContext();
    gpu.state.isDisjoint = true;
    const stats = profiledWindow(
      gpu.renderer,
      () => 0,
      () => {
        countSpatialSceneRead(gpu.renderer);
        gpuFrame(gpu);
        gpu.resolve();
      }
    );
    expect(timingsOf(stats)).toMatchObject({ gpuMs: null, spatialSceneReadsPerFrame: 1 });
  });

  it('deletes every query it made once stopped', () => {
    const gpu = timerContext();
    profiledWindow(
      gpu.renderer,
      () => 0,
      () => gpuFrame(gpu)
    );
    expect(gpu.liveQueries()).toBe(0);
  });
  it('times nothing while the context is lost, and times a restored context with new queries (error case)', () => {
    const gpu = timerContext();
    const published: FrameStats[] = [];
    const profile = startFrameProfile(
      gpu.renderer,
      (stats) => published.push(stats),
      () => 0
    );
    let timestamp = 0;
    const runFrames = (count: number) => {
      for (let frame = 0; frame < count; frame++) {
        profile.beginFrame(timestamp);
        gpuFrame(gpu);
        profile.endFrame();
        gpu.resolve();
        timestamp += FRAME_INTERVAL_MS;
      }
    };
    runFrames(3);
    gpu.loseContext();
    expect(() => runFrames(3)).not.toThrow();
    gpu.restoreContext();
    published.length = 0;
    runFrames(FRAMES_PER_WINDOW);
    profile.stop();

    expect(gpu.state.staleBegins).toBe(0);
    expect(timingsOf(published.at(-1)).gpuMs).toBe(7);
  });

  it("lists a step whose GPU result arrives in a window it did not run in, so the rows sum to the frame's GPU time", () => {
    const gpu = timerContext();
    const published: FrameStats[] = [];
    const profile = startFrameProfile(
      gpu.renderer,
      (stats) => published.push(stats),
      () => 0
    );
    for (let frame = 0; frame < FRAMES_PER_WINDOW; frame++) {
      profile.beginFrame(frame * FRAME_INTERVAL_MS);
      gpu.advanceGpu(1);
      if (frame === FRAMES_PER_WINDOW - 1) {
        withFrameStep(gpu.renderer, 'Reflection probes', () => {
          gpu.advanceGpu(5);
        });
      }
      profile.endFrame();
      gpu.resolve();
    }
    for (let frame = FRAMES_PER_WINDOW; frame < 2 * FRAMES_PER_WINDOW - 1; frame++) {
      profile.beginFrame(frame * FRAME_INTERVAL_MS);
      profile.endFrame();
    }
    profile.stop();

    const [, second] = published;
    expect(timingsOf(second).steps.map((s) => [s.step, s.gpuMs, s.runsPerFrame])).toEqual([
      ['Reflection probes', 5, 0],
      ['Other', 1, 1],
    ]);
  });
});
