import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { addEffect, advance, useFrame } from '@react-three/fiber';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { RendererProbe } from '../../testing/recordingWebGL';
import { ViewStatusProvider } from '../viewStatus/ViewStatusContext';
import { createViewStatusStore } from '../viewStatus/viewStatus';
import { FrameProfiler, useSceneRenderCount } from './FrameProfiler';
import { PerformanceOverlay } from './PerformanceOverlay';
import { HierarchyProvider } from '../contexts/HierarchyContext';
import { JobRecorder, type JobView } from './jobRecorder';
import { recordFrames } from './frameProfile';
import type { FrameStats } from './frameStats';
import { FRAME_INTERVAL_MS, FRAMES_PER_WINDOW, startFrameProfile, timingsOf } from './frameProfile.testkit';
import { r3fStateProbe } from '../testing/R3FStateProbe';

const FRAMES_IN_A_SECOND = 50;

const STATS: FrameStats = {
  fps: 50,
  frameMs: 20,
  cpuMs: 4,
  drawCallsPerFrame: 0,
  objectsPerFrame: 0,
  primitivesPerFrame: 0,
  programs: 4,
};

/** A canvas with `<FrameProfiler>` under a toggle set to `showPerformance`, seeded with a window. */
async function profiledCanvas(showPerformance: boolean) {
  const store = createViewStatusStore();
  const root = await ReactThreeTestRenderer.create(
    <ViewShowProvider show={{ performance: showPerformance }}>
      <ViewStatusProvider store={store}>
        <FrameProfiler />
      </ViewStatusProvider>
    </ViewShowProvider>
  );
  store.frameMeasured(STATS);
  return { store, unmount: () => root.unmount() };
}

describe('FrameProfiler', () => {
  it('runs the live view subscribers again without reopening global display effects', async () => {
    const { Probe, state } = r3fStateProbe();
    const values: number[] = [];
    let value = 4;
    function Read() {
      useFrame(() => {
        values.push(value++);
      });
      return null;
    }
    const root = await ReactThreeTestRenderer.create(
      <ViewShowProvider show={{ performance: true, fog: false }} quality={{ renderScale: 0.5 }}>
        <ViewStatusProvider store={createViewStatusStore()}>
          <FrameProfiler />
          <Read />
          <Probe />
        </ViewStatusProvider>
      </ViewShowProvider>
    );
    let ticks = 0;
    const stop = addEffect(() => {
      ticks++;
    });
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      await expect(recordFrames({ frames: 2, saturate: true })).rejects.toThrow('active frame loop');
      // The test renderer sets the loop to never. Advance one visible tick by hand.
      state().frameloop = 'always';
      state().advance(0);
      const result = recordFrames({ frames: 4, saturate: 4 });
      state().advance(16);
      await Promise.resolve();
      expect(values).toEqual([4, 5, 6, 7, 8]);
      clock.mockReturnValue(1050);
      state().advance(1050);
      expect((await result)[0]).toMatchObject({
        frames: 4,
        warmupFrames: 4,
        device: { quality: { renderScale: 0.5, fog: false, particles: true } },
        mode: 'saturated',
        displayTicks: 1,
      });
      state().advance(1066);
      expect(values).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
      expect(ticks).toBe(4);
    } finally {
      clock.mockRestore();
      state().frameloop = 'never';
      stop();
      await root.unmount();
    }
  });

  it('clears the published window once it unmounts, so the overlay shows no stale numbers', async () => {
    const { store, unmount } = await profiledCanvas(true);
    await unmount();
    expect(store.status().frame).toBeNull();
  });

  it('publishes the frame numbers without timings while the toggle is off', async () => {
    const window = await publishedWindow(false);
    expect(window?.fps).toBe(50);
    expect(window).not.toHaveProperty('timings');
  });

  it('publishes the timings of each step while the toggle is on', async () => {
    expect((await publishedWindow(true))?.timings?.steps).toContainEqual(
      expect.objectContaining({ step: 'Other', runsPerFrame: 1 })
    );
  });
});

describe('a burst of extra frames', () => {
  it('leaves a canvas with Performance off at one frame for each display tick', async () => {
    const recorded = await profiledView(true);
    const other = await profiledView(false);
    recorded.state().frameloop = 'always';
    try {
      advance(0);
      const burst = recordFrames({ frames: 4, saturate: 4 });
      const stopped = expect(burst).rejects.toThrow('the view closed its profile');
      advance(16);
      await Promise.resolve();
      expect([recorded.frames(), other.frames()]).toEqual([5, 2]);
      recorded.state().frameloop = 'never';
      await recorded.unmount();
      await stopped;
    } finally {
      await other.unmount();
    }
  });
});

/** A canvas under a toggle set to `showPerformance`, whose frames a test draws by the second. */
async function profiledView(showPerformance: boolean) {
  const store = createViewStatusStore();
  const { Probe, state } = r3fStateProbe();
  let frames = 0;
  function CountFrames() {
    useFrame(() => {
      frames++;
    });
    return null;
  }
  const canvas = (performance: boolean, jobs?: JobView) => (
    <ViewShowProvider show={{ performance }}>
      <ViewStatusProvider store={store}>
        <HierarchyProvider value={{ sceneGraph: null, panelId: 'profile', jobs }}>
          <FrameProfiler />
          <CountFrames />
          <Probe />
        </HierarchyProvider>
      </ViewStatusProvider>
    </ViewShowProvider>
  );
  const root = await ReactThreeTestRenderer.create(canvas(showPerformance));
  let drawn = 0;
  return {
    store,
    state,
    /** How many frames its subscribers have run. */
    frames: () => frames,
    /** Draws a second of frames 20 ms apart. `advance` runs R3F's global effects, which mark them. */
    drawSecond() {
      for (let frame = 0; frame < FRAMES_IN_A_SECOND; frame++) state().advance(drawn++ * FRAME_INTERVAL_MS);
    },
    switchPerformance: (performance: boolean) => root.update(canvas(performance)),
    switchJobs: (jobs?: JobView) => root.update(canvas(true, jobs)),
    unmount: () => root.unmount(),
  };
}

describe('a switch of procedural job recording', () => {
  it('keeps a running frame count and omits jobs across a change of recorder', async () => {
    const view = await profiledView(true);
    try {
      view.drawSecond();
      const next = (revision: number) => new JobRecorder(() => revision).view();
      for (const jobs of [next(1), next(2), undefined]) {
        const running = recordFrames({ frames: 60, jobEvents: true });
        view.drawSecond();
        await view.switchJobs(jobs);
        expect(view.store.status().frame).not.toBeNull();
        expect(view.store.status().frame?.jobs).toBeUndefined();
        const uninterrupted = recordFrames({ frames: 2, jobEvents: true });
        view.drawSecond();
        const [recorded] = await running;
        expect(recorded?.frames).toBe(60);
        expect(recorded?.jobs).toBeUndefined();
        const [stable] = await uninterrupted;
        expect(stable?.jobs?.revision).toBe(jobs?.recorder.revision());
        expect(stable?.jobs?.uploads).toEqual(jobs ? [] : undefined);
        expect(view.store.status().frame?.jobs?.revision).toBe(jobs?.recorder.revision());
      }
    } finally {
      await view.unmount();
    }
  });

  it('keeps the completed run link mounted while job recording changes', async () => {
    const view = await profiledView(true);
    view.drawSecond();
    const panel = render(
      <ViewShowProvider show={{ performance: true }}>
        <ViewStatusProvider store={view.store}>
          <PerformanceOverlay />
        </ViewStatusProvider>
      </ViewShowProvider>
    );
    try {
      fireEvent.click(await screen.findByRole('button', { name: 'Record run' }));
      // Give the frame and draw passes separate display ticks.
      for (let i = 0; i < 6; i++) await act(async () => view.drawSecond());
      const link = await screen.findByRole('link', { name: 'Send to GitHub' });
      for (const jobs of [new JobRecorder(() => 1).view(), new JobRecorder(() => 2).view(), undefined]) {
        await view.switchJobs(jobs);
        await act(async () => view.drawSecond());
        expect(screen.getByRole('link', { name: 'Send to GitHub' })).toBe(link);
      }
    } finally {
      panel.unmount();
      await view.unmount();
    }
  });
});

/** The window a canvas's profile publishes over a second of frames. */
async function publishedWindow(showPerformance: boolean): Promise<FrameStats | null> {
  const view = await profiledView(showPerformance);
  view.drawSecond();
  const window = view.store.status().frame;
  await view.unmount();
  return window;
}

describe('a switch of show.performance', () => {
  it('keeps the last window of frame numbers, so status().frame never goes null', async () => {
    const view = await profiledView(false);
    view.drawSecond();
    const counted = view.store.status().frame;
    await view.switchPerformance(true);
    expect(view.store.status().frame).toBe(counted);
    await view.unmount();
  });

  it('adds the timings from the next window, and drops them once switched off', async () => {
    const view = await profiledView(false);
    view.drawSecond();
    await view.switchPerformance(true);
    view.drawSecond();
    expect(view.store.status().frame).toHaveProperty('timings');
    await view.switchPerformance(false);
    view.drawSecond();
    expect(view.store.status().frame).not.toHaveProperty('timings');
    await view.unmount();
  });

  it('ends a burst, so each later display tick draws one frame', async () => {
    const view = await profiledView(true);
    view.state().frameloop = 'always';
    view.state().advance(0);
    const burst = recordFrames({ frames: 8, saturate: 4 });
    const stopped = expect(burst).rejects.toThrow('Performance turned off');
    view.state().advance(16);
    await Promise.resolve();
    expect(view.frames()).toBe(5);
    await view.switchPerformance(false);
    await stopped;
    view.state().advance(32);
    await Promise.resolve();
    expect(view.frames()).toBe(6);
    view.state().frameloop = 'never';
    await view.unmount();
  });
});

describe('useSceneRenderCount', () => {
  function CountedTree({ commit }: { commit: number }) {
    useSceneRenderCount();
    return <group name={`commit ${commit}`} />;
  }

  it('counts each commit of its component as a scene render of the frame', async () => {
    let renderer: THREE.WebGLRenderer | undefined;
    const tree = (commit: number) => (
      <>
        <RendererProbe onRenderer={(found) => (renderer = found)} />
        <CountedTree commit={commit} />
      </>
    );
    const root = await ReactThreeTestRenderer.create(tree(0));
    let window: FrameStats | null = null;
    const profile = startFrameProfile(renderer!, (stats) => (window ??= stats));
    for (let index = 0; index < FRAMES_PER_WINDOW; index++) {
      profile.beginFrame(index * FRAME_INTERVAL_MS);
      profile.endFrame();
      if (index % 2 === 0) await root.update(tree(index + 1));
    }
    profile.stop();
    await root.unmount();
    expect(timingsOf(window).sceneRendersPerFrame).toBe(0.5);
  });

  it('commits on a renderer with no profile (edge case)', async () => {
    const root = await ReactThreeTestRenderer.create(<CountedTree commit={0} />);
    await expect(root.update(<CountedTree commit={1} />)).resolves.toBeUndefined();
    await root.unmount();
  });
});
