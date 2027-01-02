import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HierarchyProvider } from '../contexts/HierarchyContext';
import { JobRecorder } from './jobRecorder';
import { openScene } from '../../scene/openScene';
import { PerformancePanel } from './PerformancePanel';
import { PERFORMANCE_TESTIDS } from './performanceTestIds';
import type { FrameStats, FrameTimings } from './frameStats';

const COUNTS: FrameStats = {
  fps: 59.94,
  frameMs: 16.683,
  cpuMs: 3.456,
  drawCallsPerFrame: 42.5,
  objectsPerFrame: 9,
  primitivesPerFrame: 4248.5,
  programs: 4,
};

const TIMINGS: FrameTimings = {
  gpuMs: 8.125,
  gpuBusyShare: 8.125 / COUNTS.frameMs,
  gpuSamples: 28,
  hasGpuTimer: true,
  uploadsPerFrame: 1.5,
  uploadedTexelsPerFrame: 122880,
  uniformBufferUploadsPerFrame: 2.5,
  uniformBufferBytesPerFrame: 6144,
  sceneRendersPerFrame: 0.5,
  shadowDrawCallsPerFrame: 0,
  shadowObjectsPerFrame: 0,
  shadowRecordUploadsPerFrame: 0,
  shadowRecordBytesPerFrame: 0,
  positionalShadowUpdatesPerFrame: 2,
  positionalShadowReusesPerFrame: 4.5,
  spatialSceneReadsPerFrame: 2,
  spatialBlockPacksPerFrame: 6,
  worldTransformsPerFrame: 0,
  boundsUpdatesPerFrame: 0,
  boundsTestedPerFrame: 0,
  boundsInViewPerFrame: 0,
  tightShadowUpdatesPerFrame: 1,
  depthOnlyShadowPassesPerFrame: 0,
  colourShadowPassesPerFrame: 2,
  particleStepsPerFrame: 3.5,
  particleReadbacksPerFrame: 2,
  steps: [
    {
      step: 'Shadows',
      cpuMs: 0.5,
      gpuMs: 4.25,
      runsPerFrame: 2,
      drawCallsPerFrame: 12,
      trianglesPerFrame: 1432.5,
      linesPerFrame: 0,
      pointsPerFrame: 0,
    },
    {
      step: 'Fog',
      cpuMs: 0.25,
      gpuMs: 3,
      runsPerFrame: 1,
      drawCallsPerFrame: 0.5,
      trianglesPerFrame: 1,
      linesPerFrame: 0,
      pointsPerFrame: 2048,
    },
    {
      step: 'Other',
      cpuMs: 2.706,
      gpuMs: 0.875,
      runsPerFrame: 1,
      drawCallsPerFrame: 30,
      trianglesPerFrame: 0,
      linesPerFrame: 15,
      pointsPerFrame: 33,
    },
  ],
};

const STATS: FrameStats = { ...COUNTS, timings: TIMINGS };

async function showWindow(stats: FrameStats, loadMs?: number) {
  render(<PerformancePanel stats={stats} loadMs={loadMs} />);
  await screen.findByTestId('performance-fps');
  if (stats.timings) await screen.findByTestId(PERFORMANCE_TESTIDS.steps);
}

/** The text of each cell of the step table's row for `step`. */
function rowCells(step: string): string[] {
  const table = screen.getByRole('table', { name: 'Time and draws by step' });
  expect(screen.getByTestId(PERFORMANCE_TESTIDS.steps)).toBe(table);
  const row = within(table).getByRole('row', { name: new RegExp(`^${step}`) });
  return within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent ?? '');
}

describe('PerformancePanel', () => {
  it('keeps the disclosure open while starting and stopping restart the window', async () => {
    const scene = openScene({ source: '', provider: { loadResource: vi.fn() } });
    const jobs = new JobRecorder(() => 1).view();
    const panel = (enabled: boolean, stats: FrameStats | null) => (
      <HierarchyProvider
        value={{ scene, sceneGraph: null, panelId: 'switch', jobs: enabled ? jobs : undefined }}
      >
        <PerformancePanel stats={stats} />
      </HierarchyProvider>
    );
    const { rerender } = render(panel(false, STATS));
    const summary = await screen.findByText('Procedural jobs · off');
    fireEvent.click(summary);
    fireEvent.click(screen.getByRole('button', { name: 'Record future jobs' }));
    await waitFor(() => expect(scene.jobs()).not.toBeNull());
    rerender(panel(true, null));
    rerender(panel(true, { ...STATS, jobs: scene.jobs()! }));
    expect(screen.getByText('Procedural jobs (0)').closest('details')?.open).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Stop and clear' }));
    await waitFor(() => expect(scene.jobs()).toBeNull());
    rerender(panel(false, null));
    rerender(panel(false, STATS));
    expect(screen.getByText('Procedural jobs · off').closest('details')?.open).toBe(true);
  });

  it('labels the total and per-job byte figures and separates lost wall time from missing work', async () => {
    let tick = 0;
    const recorder = new JobRecorder(() => 8, { timeOrigin: 900, now: () => tick });
    const jobs = recorder.view();
    const trace = jobs.create('padded-atlas', { pixels: { data: new Uint8Array(2048) } })!;
    const delivery = recorder.request(trace, jobs.id, 8, 0)!;
    trace.start('worker', 1);
    trace.post();
    tick = 5;
    trace.finish(
      'success',
      { data: new Uint8Array(4096) },
      { timeOrigin: 900, startMs: 1, executionMs: 3, transferredBytes: 4096 }
    );
    trace.apply(() => {
      tick = 7;
    });
    delivery.deliveredMs = 7;
    recorder.upload(trace.record.id, delivery, 4096, 10, 11);
    jobs.begin(9);
    jobs.sample(delivery);
    tick = 15;
    jobs.drawn(8);
    const cancelled = jobs.create('noise-texture-2d', {})!;
    cancelled.start('worker', 1);
    tick = 18;
    cancelled.finish('cancelled');
    const scene = openScene({ source: '', provider: { loadResource: vi.fn() } });
    const stop = vi.spyOn(scene, 'recordJobs');
    render(
      <HierarchyProvider value={{ scene, sceneGraph: null, panelId: 'one', jobs }}>
        <PerformancePanel stats={{ ...STATS, jobs: recorder.snapshot() }} />
      </HierarchyProvider>
    );
    fireEvent.click(await screen.findByText('Procedural jobs (2)'));
    expect(screen.getByText('Job uploads total 4.0 KiB')).toBeTruthy();
    expect(screen.getByText('Copied in 2.0 KiB')).toBeTruthy();
    expect(screen.getByText('Transferred out 4.0 KiB')).toBeTruthy();
    expect(screen.getByText('1 upload · 4.0 KiB · CPU 1.00 ms')).toBeTruthy();
    expect(screen.getByText(/frame 9/)).toBeTruthy();
    expect(screen.getByText('Request to frame 15.00 ms')).toBeTruthy();
    expect(screen.getByText('1 discarded in this scene · 3.00 ms in flight')).toBeTruthy();
    expect(screen.getByText('Discarded work unknown · 1 unmeasured attempt')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop and clear' }));
    await waitFor(() => expect(stop).toHaveBeenCalledWith(false));
  });

  it('offers opt-in and surfaces a failed start without displaying an empty success', async () => {
    const scene = openScene({ source: '', provider: { loadResource: vi.fn() } });
    scene.dispose();
    render(
      <HierarchyProvider value={{ scene, sceneGraph: null, panelId: 'two' }}>
        <PerformancePanel stats={STATS} />
      </HierarchyProvider>
    );
    fireEvent.click(await screen.findByText('Procedural jobs · off'));
    fireEvent.click(screen.getByRole('button', { name: 'Record future jobs' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/recording/);
    expect(screen.queryByText('Procedural jobs (0)')).toBeNull();
  });

  it('shows the frame rate, the frame interval, the CPU and GPU time and the draw calls per frame', async () => {
    await showWindow(STATS);
    expect(screen.getByTestId('performance-fps').textContent).toBe('60 FPS');
    expect(screen.getByTestId('performance-frame').textContent).toBe('16.68 ms');
    expect(screen.getByTestId('performance-cpu').textContent).toBe('CPU 3.46 ms');
    expect(screen.getByTestId('performance-gpu').textContent).toBe('GPU 8.13 ms (49% of frame)');
    expect(screen.getByTestId('performance-draws').textContent).toBe('42.5 draws');
  });

  it("shows the objects and primitives per frame, as Godot's editor monitor names them", async () => {
    await showWindow(STATS);
    expect(screen.getByTestId('performance-objects').textContent).toBe('9 objects');
    expect(screen.getByTestId('performance-primitives').textContent).toBe('4248.5 primitives');
  });

  it('shows submitted geometry separately from the scene primitive count', async () => {
    await showWindow(STATS);
    screen.getByText('Submitted geometry per frame').click();
    const table = screen.getByRole('table', { name: 'Submitted geometry by step' });
    expect(screen.getByTestId(PERFORMANCE_TESTIDS.geometry)).toBe(table);
    expect(within(table).getByRole('row', { name: 'Shadows 1432.5 0 0' })).toBeTruthy();
    expect(within(table).getByRole('row', { name: 'Fog 1 0 2048' })).toBeTruthy();
    expect(within(table).getByRole('row', { name: 'Other 0 15 33' })).toBeTruthy();
    expect(screen.getByTestId('performance-primitives').textContent).toBe('4248.5 primitives');
  });

  it('distinguishes texture upload count from volume', async () => {
    await showWindow(STATS);
    expect(screen.getByText('1.5 texture uploads')).toBeTruthy();
    expect(screen.getByText('122880 texels')).toBeTruthy();
    expect(screen.getByText('2.5 uniform buffer uploads')).toBeTruthy();
    expect(screen.getByText(/2 shader scene reads, 6 blocks packed/)).toBeTruthy();
    expect(screen.getByText('6.0 KiB uniform data')).toBeTruthy();
    expect(screen.getByText('3.5 GPU particle steps, 2 pose readbacks')).toBeTruthy();
    expect(screen.getByText('Positional shadows · 2 updated (1 tightly culled), 4.5 reused')).toBeTruthy();
    expect(screen.getByText('Shadow atlases · 0 depth only, 2 with colour')).toBeTruthy();
  });

  it('shows the programs the renderer holds, each one a compile the scene paid for', async () => {
    await showWindow(STATS);
    expect(screen.getByTestId('performance-programs').textContent).toBe('4 programs');
  });

  it('shows the load time, from the mount to the first settled frame', async () => {
    await showWindow(STATS, 20250);
    expect(screen.getByTestId('performance-load').textContent).toBe('Load 20250.00 ms');
  });

  it('shows a dash for the load time while the view has not settled (edge case)', async () => {
    await showWindow(STATS);
    expect(screen.getByTestId('performance-load').textContent).toBe('Load –');
  });

  it('shows the scene renders per frame, the React work outside the frame', async () => {
    await showWindow(STATS);
    expect(screen.getByTestId('performance-scene-renders').textContent).toBe('0.5 scene renders');
  });

  it('shows no GPU time and no step table for a window without timings (edge case)', async () => {
    await showWindow(COUNTS);
    expect(screen.queryByTestId('performance-gpu')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it("lists each step's own CPU time, GPU time and draw calls, and its runs per frame", async () => {
    await showWindow(STATS);
    expect(rowCells('Shadows')).toEqual(['0.50', '4.25', '12', '2']);
    expect(rowCells('Other')).toEqual(['2.71', '0.88', '30', '1']);
  });

  it('says the GPU time is unavailable when the context has no timer query', async () => {
    await showWindow({
      ...COUNTS,
      timings: { ...TIMINGS, gpuMs: null, gpuBusyShare: null, hasGpuTimer: false },
    });
    expect(screen.getByTestId('performance-gpu').textContent).toBe('GPU n/a');
  });

  it('shows a dash for a GPU time whose result has not arrived', async () => {
    const steps = TIMINGS.steps.map((s) => ({ ...s, gpuMs: null }));
    await showWindow({ ...COUNTS, timings: { ...TIMINGS, gpuMs: null, gpuBusyShare: null, steps } });
    expect(screen.getByTestId('performance-gpu').textContent).toBe('GPU –');
    expect(rowCells('Fog')).toEqual(['0.25', '–', '0.5', '1']);
  });

  it('says it is measuring before the first window publishes (edge case)', () => {
    render(<PerformancePanel stats={null} />);
    expect(screen.getByTestId('performance-overlay').textContent).toBe('Measuring…');
  });
});
