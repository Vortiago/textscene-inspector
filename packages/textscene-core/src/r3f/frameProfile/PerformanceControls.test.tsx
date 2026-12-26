import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import * as logger from '@textscene/utils/logger';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { ViewStatusProvider } from '../viewStatus/ViewStatusContext';
import { createViewStatusStore } from '../viewStatus/viewStatus';
import { PerformanceOverlay } from './PerformanceOverlay';
import { PerformancePanel } from './PerformancePanel';

vi.mock('./JobPanel', () => {
  throw new Error('Jobs chunk unavailable');
});
vi.mock('./runIssue/RunSender', () => {
  throw new Error('Record run chunk unavailable');
});
vi.mock('./resources/ResourcePanel', () => {
  throw new Error('Resources chunk unavailable');
});

const stats = {
  fps: 50,
  frameMs: 20,
  cpuMs: 4,
  drawCallsPerFrame: 0,
  objectsPerFrame: 0,
  primitivesPerFrame: 0,
  programs: 4,
};

describe('optional Performance sections', () => {
  it('keeps totals and controls mounted when the resource panel cannot load', async () => {
    const warning = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const controls = <button>Record</button>;
    try {
      const { rerender } = render(<PerformancePanel stats={stats} controls={controls} />);
      const button = screen.getByRole('button', { name: 'Record' });
      await screen.findByText('Procedural jobs unavailable');
      expect(warning).not.toHaveBeenCalledWith(
        '[Performance] Render resources unavailable',
        expect.anything()
      );
      const resources = { targets: [], targetBytes: 0, programBuilds: [], nodeBuilds: [] };
      rerender(<PerformancePanel stats={{ ...stats, resources, fps: 40 }} controls={controls} />);
      expect((await screen.findByTestId('performance-fps')).textContent).toBe('40 FPS');
      expect(await screen.findByText('Render resources unavailable')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Record' })).toBe(button);
    } finally {
      warning.mockRestore();
    }
  });

  it('keeps publishing the latest window when both recording controls fail to load', async () => {
    const warning = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const store = createViewStatusStore();
    const publish = (fps: number) => act(() => store.frameMeasured({ ...stats, fps }));
    try {
      render(
        <ViewShowProvider show={{ performance: true }}>
          <ViewStatusProvider store={store}>
            <PerformanceOverlay />
          </ViewStatusProvider>
        </ViewShowProvider>
      );
      publish(50);
      expect(await screen.findByText('Procedural jobs unavailable')).toBeTruthy();
      expect(await screen.findByText('Record run unavailable')).toBeTruthy();
      publish(30);
      expect((await screen.findByTestId('performance-fps')).textContent).toBe('30 FPS');
    } finally {
      warning.mockRestore();
    }
  });
});
