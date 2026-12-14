import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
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
  it('shows the frame rate, the frame interval, the CPU and GPU time and the draw calls per frame', () => {
    render(<PerformancePanel stats={STATS} />);
    expect(screen.getByTestId('performance-fps').textContent).toBe('60 FPS');
    expect(screen.getByTestId('performance-frame').textContent).toBe('16.68 ms');
    expect(screen.getByTestId('performance-cpu').textContent).toBe('CPU 3.46 ms');
    expect(screen.getByTestId('performance-gpu').textContent).toBe('GPU 8.13 ms (49% of frame)');
    expect(screen.getByTestId('performance-draws').textContent).toBe('42.5 draws');
  });

  it("shows the objects and primitives per frame, as Godot's editor monitor names them", () => {
    render(<PerformancePanel stats={STATS} />);
    expect(screen.getByTestId('performance-objects').textContent).toBe('9 objects');
    expect(screen.getByTestId('performance-primitives').textContent).toBe('4248.5 primitives');
  });

  it('shows submitted geometry separately from the scene primitive count', () => {
    render(<PerformancePanel stats={STATS} />);
    screen.getByText('Submitted geometry per frame').click();
    const table = screen.getByRole('table', { name: 'Submitted geometry by step' });
    expect(screen.getByTestId(PERFORMANCE_TESTIDS.geometry)).toBe(table);
    expect(within(table).getByRole('row', { name: 'Shadows 1432.5 0 0' })).toBeTruthy();
    expect(within(table).getByRole('row', { name: 'Fog 1 0 2048' })).toBeTruthy();
    expect(within(table).getByRole('row', { name: 'Other 0 15 33' })).toBeTruthy();
    expect(screen.getByTestId('performance-primitives').textContent).toBe('4248.5 primitives');
  });

  it('distinguishes texture upload count from volume', () => {
    render(<PerformancePanel stats={STATS} />);
    expect(screen.getByText('1.5 texture uploads')).toBeTruthy();
    expect(screen.getByText('122880 texels')).toBeTruthy();
    expect(screen.getByText('2.5 uniform buffer uploads')).toBeTruthy();
    expect(screen.getByText('6.0 KiB uniform data')).toBeTruthy();
  });

  it('shows the programs the renderer holds, each one a compile the scene paid for', () => {
    render(<PerformancePanel stats={STATS} />);
    expect(screen.getByTestId('performance-programs').textContent).toBe('4 programs');
  });

  it('shows the load time, from the mount to the first settled frame', () => {
    render(<PerformancePanel stats={STATS} loadMs={20250} />);
    expect(screen.getByTestId('performance-load').textContent).toBe('Load 20250.00 ms');
  });

  it('shows a dash for the load time while the view has not settled (edge case)', () => {
    render(<PerformancePanel stats={STATS} />);
    expect(screen.getByTestId('performance-load').textContent).toBe('Load –');
  });

  it('shows the scene renders per frame, the React work outside the frame', () => {
    render(<PerformancePanel stats={STATS} />);
    expect(screen.getByTestId('performance-scene-renders').textContent).toBe('0.5 scene renders');
  });

  it('shows no GPU time and no step table for a window without timings (edge case)', () => {
    render(<PerformancePanel stats={COUNTS} />);
    expect(screen.queryByTestId('performance-gpu')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it("lists each step's own CPU time, GPU time and draw calls, and its runs per frame", () => {
    render(<PerformancePanel stats={STATS} />);
    expect(rowCells('Shadows')).toEqual(['0.50', '4.25', '12', '2']);
    expect(rowCells('Other')).toEqual(['2.71', '0.88', '30', '1']);
  });

  it('says the GPU time is unavailable when the context has no timer query', () => {
    render(
      <PerformancePanel
        stats={{ ...COUNTS, timings: { ...TIMINGS, gpuMs: null, gpuBusyShare: null, hasGpuTimer: false } }}
      />
    );
    expect(screen.getByTestId('performance-gpu').textContent).toBe('GPU n/a');
  });

  it('shows a dash for a GPU time whose result has not arrived', () => {
    const steps = TIMINGS.steps.map((s) => ({ ...s, gpuMs: null }));
    render(
      <PerformancePanel
        stats={{ ...COUNTS, timings: { ...TIMINGS, gpuMs: null, gpuBusyShare: null, steps } }}
      />
    );
    expect(screen.getByTestId('performance-gpu').textContent).toBe('GPU –');
    expect(rowCells('Fog')).toEqual(['0.25', '–', '0.5', '1']);
  });

  it('says it is measuring before the first window publishes (edge case)', () => {
    render(<PerformancePanel stats={null} />);
    expect(screen.getByTestId('performance-overlay').textContent).toBe('Measuring…');
  });
});
