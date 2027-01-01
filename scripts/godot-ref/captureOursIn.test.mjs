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

  describe('with --frame', () => {
    const gestures = [];
    const page = {
      keyboard: { press: async (key) => gestures.push(key) },
      mouse: { move: async () => {} },
      waitForFunction: async () => {},
      evaluate: async (_run, argument) => argument?.calls && gestures.push('write'),
    };
    const write = { path: 'Box', property: 'position', text: 'Vector3(8, 0, 0)' };
    const capture = (options) =>
      captureOursIn(null, 'http://localhost:1', { fixture: 'unit-box.tscn', frame: true, ...options });

    beforeEach(() => {
      gestures.length = 0;
      createCaptureContext.mockResolvedValue({ newPage: async () => page, close: vi.fn() });
      openScene.mockResolvedValue({ target: { hover: async () => gestures.push('hover') } });
    });

    it('fits the camera as the scene opens when nothing writes to it', async () => {
      await capture({});
      expect(createCaptureContext.mock.calls[0][1]).toMatchObject({ frameOnOpen: true });
      expect(gestures).toEqual([]);
    });

    it('fits the camera only after the writes', async () => {
      await capture({ hostCalls: [write] });
      expect(createCaptureContext.mock.calls[0][1]).toMatchObject({ frameOnOpen: false });
      expect(gestures).toEqual(['write', 'hover', 'f']);
    });
  });
});
