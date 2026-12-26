import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { ViewStatusProvider } from '../viewStatus/ViewStatusContext';
import { createViewStatusStore } from '../viewStatus/viewStatus';
import { PerformanceOverlay } from './PerformanceOverlay';
import type { FrameStats } from './frameStats';

const STATS: FrameStats = {
  fps: 50,
  frameMs: 20,
  cpuMs: 4,
  drawCallsPerFrame: 0,
  objectsPerFrame: 0,
  primitivesPerFrame: 0,
  programs: 4,
};

/** The overlay under a toggle set to `showPerformance`, and the store its profile publishes into. */
function renderOverlay(showPerformance: boolean) {
  const store = createViewStatusStore();
  render(
    <ViewShowProvider show={{ performance: showPerformance }}>
      <ViewStatusProvider store={store}>
        <PerformanceOverlay />
      </ViewStatusProvider>
    </ViewShowProvider>
  );
  return store;
}

describe('PerformanceOverlay', () => {
  it('shows the latest window even when two arrive while the totals load', async () => {
    const store = renderOverlay(true);
    act(() => store.frameMeasured(STATS));
    act(() => store.frameMeasured({ ...STATS, fps: 40 }));
    expect((await screen.findByTestId('performance-fps')).textContent).toBe('40 FPS');
  });

  it('shows that it is measuring before the first window arrives', () => {
    renderOverlay(true);
    expect(screen.getByTestId('performance-overlay').textContent).toBe('Measuring…');
  });

  it('loads resource details on demand without remounting the record button', async () => {
    const store = renderOverlay(true);
    act(() => store.frameMeasured(STATS));
    const button = await screen.findByRole('button', { name: 'Record run' });
    await screen.findByTestId('performance-fps');
    expect(screen.queryByText(/shader builds/)).toBeNull();
    const resources = { targets: [], targetBytes: 0, programBuilds: [], nodeBuilds: [] };
    act(() => store.frameMeasured({ ...STATS, resources, fps: 40 }));
    expect(screen.getByTestId('performance-fps').textContent).toBe('40 FPS');
    fireEvent.click(await screen.findByText('Targets ~0 B · 0 shader builds'));
    await screen.findByRole('region', { name: 'Render resources' });
    act(() => store.frameMeasured({ ...STATS, resources, fps: 30 }));
    expect(screen.getByTestId('performance-fps').textContent).toBe('30 FPS');
    expect(screen.getByRole('region', { name: 'Render resources' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Record run' })).toBe(button);
  });

  it("records a run of the page's timed views, and says why none was recorded (error case)", async () => {
    const store = renderOverlay(true);
    act(() => store.frameMeasured(STATS));
    fireEvent.click(await screen.findByRole('button', { name: 'Record run' }));
    expect((await screen.findByRole('alert')).textContent).toContain('expected a view with Performance on');
  });

  it('leaves the Record button as it is while new windows arrive', async () => {
    const store = renderOverlay(true);
    act(() => store.frameMeasured(STATS));
    const button = await screen.findByRole('button', { name: 'Record run' });
    let handlerWrites = 0;
    Object.defineProperty(button, 'onclick', {
      set: () => {
        handlerWrites += 1;
      },
      configurable: true,
    });

    act(() => store.frameMeasured({ ...STATS, fps: 40 }));
    act(() => store.frameMeasured({ ...STATS, fps: 30 }));

    expect(handlerWrites).toBe(0);
  });

  it('shows nothing while the toggle is off, whatever the store holds (edge case)', () => {
    const store = renderOverlay(false);
    act(() => store.frameMeasured(STATS));
    expect(screen.queryByTestId('performance-overlay')).toBeNull();
  });
});
