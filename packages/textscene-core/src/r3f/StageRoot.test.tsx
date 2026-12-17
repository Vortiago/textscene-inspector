import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ViewShowProvider } from './viewShow/ViewShowContext';
import { ViewStatusProvider } from './viewStatus/ViewStatusContext';
import { createViewStatusStore } from './viewStatus/viewStatus';
import { openScene } from '../scene/openScene';
import { StageRoot } from './StageRoot';

describe('StageRoot', () => {
  it('shows the job panel of the page’s scene where a worker draws the view', async () => {
    const scene = openScene({ source: '', provider: { loadResource: vi.fn() } });
    const store = createViewStatusStore();
    render(
      <ViewShowProvider show={{ performance: true }}>
        <ViewStatusProvider store={store}>
          <StageRoot scene={scene}>{null}</StageRoot>
        </ViewStatusProvider>
      </ViewShowProvider>
    );
    store.frameMeasured({
      fps: 50,
      frameMs: 20,
      cpuMs: 4,
      drawCallsPerFrame: 0,
      objectsPerFrame: 0,
      primitivesPerFrame: 0,
      programs: 4,
    });

    expect(await screen.findByText('Procedural jobs · off')).toBeTruthy();
  });
});
