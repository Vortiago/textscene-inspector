import { describe, expect, it, vi } from 'vitest';
import { startCameraGesture, zoomStageIn } from './cameraGestures.mjs';

/** A page whose in-page script answers `isStarted`, as the driver does once it finds its element. */
const pageAnswering = (isStarted) => ({ evaluate: async () => isStarted });

describe('startCameraGesture', () => {
  it('keeps a 3D drag off the canvas of a 2D stage', async () => {
    const closest = vi.fn(() => ({}));
    vi.stubGlobal('document', { querySelector: () => ({ closest }) });
    try {
      const page = { evaluate: (run, args) => run(args) };
      expect(await startCameraGesture(page, 'pan-3d')).toMatch(/expected canvas/);
      expect(closest).toHaveBeenCalledWith('[data-testid="canvas-2d-stage"]');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('starts a gesture whose element is on the page', async () => {
    expect(await startCameraGesture(pageAnswering(true), 'pan-2d')).toBeNull();
  });

  it('names the element it did not find', async () => {
    expect(await startCameraGesture(pageAnswering(false), 'orbit-3d')).toBe(
      'expected canvas to drive orbit-3d, found none'
    );
  });

  it('throws on a gesture it does not know (edge case)', async () => {
    await expect(startCameraGesture(pageAnswering(true), 'spin-2d')).rejects.toThrow(
      'expected one of pan-2d, pan-2d-cross, zoom-2d, orbit-3d, pan-3d, zoom-3d, freelook-3d, got "spin-2d"'
    );
  });
});

describe('zoomStageIn', () => {
  it('zooms a stage that is on the page', async () => {
    expect(await zoomStageIn(pageAnswering(true), 12)).toBeNull();
  });

  it('names the stage it did not find', async () => {
    expect(await zoomStageIn(pageAnswering(false), 12)).toBe(
      'expected [data-testid="canvas-2d-stage"] to zoom in, found none'
    );
  });
});
