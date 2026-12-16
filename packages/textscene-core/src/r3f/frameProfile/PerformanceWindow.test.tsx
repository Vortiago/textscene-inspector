import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as logger from '@textscene/utils/logger';
import { openScene } from '../../scene/openScene';
import { HierarchyProvider } from '../contexts/HierarchyContext';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { ViewStatusProvider } from '../viewStatus/ViewStatusContext';
import { createViewStatusStore } from '../viewStatus/viewStatus';
import { cpuOnlyRenderer, profiledWindow } from './frameProfile.testkit';
import { PerformanceOverlay } from './PerformanceOverlay';

const requested = vi.hoisted(() => vi.fn());
vi.mock('./PerformanceWindow', () => {
  requested();
  throw new Error('Window chunk unavailable');
});

it('keeps the scene and recording controls live if the performance window cannot load', async () => {
  const warning = vi.spyOn(logger, 'warn').mockImplementation(() => {});
  const store = createViewStatusStore();
  const scene = openScene({ source: '', provider: { loadResource: vi.fn() } });
  const stats = profiledWindow(
    cpuOnlyRenderer(),
    () => 0,
    () => {}
  );
  const view = (performance: boolean) => (
    <ViewShowProvider show={{ performance }}>
      <ViewStatusProvider store={store}>
        <HierarchyProvider value={{ scene, sceneGraph: null, panelId: 'window' }}>
          <canvas />
          <PerformanceOverlay />
        </HierarchyProvider>
      </ViewStatusProvider>
    </ViewShowProvider>
  );
  try {
    const { container, rerender } = render(view(false));
    const canvas = container.querySelector('canvas');
    act(() => store.frameMeasured(stats));
    await vi.dynamicImportSettled();
    expect(requested).not.toHaveBeenCalled();
    act(() => store.frameMeasured(null));
    rerender(view(true));
    expect(screen.getByText('Measuring…')).toBeTruthy();
    fireEvent.click(await screen.findByText('Procedural jobs · off'));
    expect(screen.queryByRole('button', { name: 'Record run' })).toBeNull();
    const jobs = screen.getByRole('button', { name: 'Record future jobs' });
    fireEvent.click(jobs);
    await waitFor(() => expect(scene.jobs()).not.toBeNull());
    act(() => store.frameMeasured(stats));
    expect((await screen.findByText('Performance totals unavailable')).getAttribute('role')).toBe('alert');
    await screen.findByText('Render steps unavailable');
    const record = await screen.findByRole('button', { name: 'Record run' });
    act(() => store.frameMeasured({ ...stats, fps: 30 }));
    expect(screen.getByRole('button', { name: 'Record run' })).toBe(record);
    expect(screen.getByRole('button', { name: 'Record future jobs' })).toBe(jobs);
    expect(container.querySelector('canvas')).toBe(canvas);
    expect(scene.jobs()).not.toBeNull();
    expect(warning).toHaveBeenCalledWith('[Performance] Performance totals unavailable', expect.anything());
  } finally {
    scene.dispose();
    warning.mockRestore();
  }
});
