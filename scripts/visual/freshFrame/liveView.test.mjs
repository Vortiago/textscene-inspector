import { describe, expect, it, vi } from 'vitest';
import { openScene, settledFrame } from '../preview/capture.mjs';
import { createCaptureContext } from '../preview/captureContext.mjs';
import { OTHER, START } from './freshFrame.testkit.mjs';
import { freshViews, openLiveView } from './liveView.mjs';

vi.mock('../preview/capture.mjs', () => ({ openScene: vi.fn(), settledFrame: vi.fn() }));
vi.mock('../preview/captureContext.mjs', () => ({ createCaptureContext: vi.fn() }));

const SITE = 'http://localhost:4173';
const scene = { mode: '2d', fixture: 'clock.tscn' };

function nextContext() {
  const page = { setViewportSize: vi.fn() };
  const close = vi.fn();
  createCaptureContext.mockResolvedValueOnce({ newPage: async () => page, close });
  return { page, close };
}

describe('live and fresh views', () => {
  it.each([0, 3.2])('opens both views at %s seconds', async (shaderTime) => {
    const live = nextContext();
    const fresh = nextContext();
    const timed = { ...scene, shaderTime };
    openScene.mockResolvedValue({ target: 'canvas' });
    const view = await openLiveView(null, SITE, timed, START);
    await view.close();
    await freshViews(null, SITE, timed, START).at(OTHER);

    for (const { page, close } of [live, fresh]) {
      expect(openScene).toHaveBeenCalledWith(
        page,
        SITE,
        scene.fixture,
        expect.objectContaining({ shaderTime })
      );
      expect(close).toHaveBeenCalledOnce();
    }
    expect(settledFrame).toHaveBeenCalledWith(fresh.page, 'canvas');
  });

  it.each([
    ['the clock cannot be pinned', () => Promise.reject(new Error('clock unavailable')), 'clock unavailable'],
    ['the page shows no canvas', async () => ({ reason: 'no canvas' }), 'open clock.tscn: no canvas'],
  ])('closes the context when %s', async (_label, open, message) => {
    const { close } = nextContext();
    openScene.mockImplementationOnce(open);
    await expect(openLiveView(null, SITE, { ...scene, shaderTime: 2 }, START)).rejects.toThrow(message);
    expect(close).toHaveBeenCalledOnce();
  });
});
