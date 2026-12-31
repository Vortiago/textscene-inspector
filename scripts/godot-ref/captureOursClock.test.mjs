import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openScene, settledFrame } from '../visual/preview/capture.mjs';
import { createCaptureContext } from '../visual/preview/captureContext.mjs';
import { captureOursIn } from './capture-ours.mjs';

vi.mock('../visual/preview/capture.mjs', async (importOriginal) => ({
  ...(await importOriginal()),
  openScene: vi.fn(),
  settledFrame: vi.fn(),
}));
vi.mock('../visual/preview/captureContext.mjs', () => ({ createCaptureContext: vi.fn() }));

describe('captureOursIn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createCaptureContext.mockResolvedValue({ newPage: async () => ({}), close: vi.fn() });
    openScene.mockResolvedValue({ target: 'canvas' });
    settledFrame.mockResolvedValue('picture');
  });

  it.each([
    ['the requested instant', { shaderTime: 3.2 }, 3.2],
    ['zero by default', {}, 0],
  ])('opens the scene with its clock at %s', async (_label, time, shaderTime) => {
    const picture = await captureOursIn(null, 'http://localhost:1', {
      fixture: 'unit-tile-map-layer-animation.tscn',
      canvas2D: true,
      ...time,
    });
    expect(picture).toBe('picture');
    expect(openScene.mock.calls[0][3]).toMatchObject({ shaderTime });
  });
});
