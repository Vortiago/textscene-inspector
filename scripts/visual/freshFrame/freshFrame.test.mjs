import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { checkNavigation, checkResize } from './freshFrame.mjs';

const START = { width: 4, height: 3 };
const OTHER = { width: 2, height: 5 };

/** One pixel shows a second buffer: a healthy view clears it each frame, a stale one keeps old poses. */
function fakeView({ canvas = START, keepsPoses = false, keepsBufferSize = false, isBlank = false } = {}) {
  let pose = 0;
  let size = canvas;
  let bufferWidth = canvas.width;
  let heldPose = 0;
  const draw = () => {
    heldPose = keepsPoses ? Math.max(heldPose, pose) : pose;
    if (!keepsBufferSize) bufferWidth = size.width;
  };
  draw();
  return {
    async capture() {
      const png = new PNG(size);
      png.data.fill(255);
      if (!isBlank) png.data.set([pose * 40, heldPose * 40, bufferWidth * 40], 0);
      return PNG.sync.write(png);
    },
    navigation: 'orbit',
    async navigate() {
      for (pose = 1; pose <= 3; pose++) draw();
    },
    async resetView() {
      pose = 0;
      draw();
    },
    async resize(next) {
      size = next;
      draw();
    },
  };
}

const fresh = {
  at: (canvas) => fakeView({ canvas }).capture(),
  async afterReset() {
    const view = fakeView();
    await view.resetView();
    return view.capture();
  },
};

describe('checkNavigation', () => {
  it('passes a view that draws as a fresh view does after a move and a reset', async () => {
    expect(await checkNavigation(fakeView(), fresh)).toEqual({ check: 'orbit', changedPixels: 0 });
  });

  it('fails a view whose buffer keeps a pose from the move', async () => {
    expect(await checkNavigation(fakeView({ keepsPoses: true }), fresh)).toEqual({
      check: 'orbit',
      changedPixels: 1,
    });
  });

  it('refuses a scene that draws one colour where the checks start, as it can show no stale pose', async () => {
    const blank = { ...fresh, afterReset: () => fakeView({ isBlank: true }).capture() };
    await expect(checkNavigation(fakeView(), blank)).rejects.toThrow(/draws nothing where the checks start/);
  });
});

describe('checkResize', () => {
  it('passes a view that draws each size as a fresh view of that size does', async () => {
    expect(await checkResize(fakeView(), OTHER, fresh)).toEqual([
      { check: `resize to ${OTHER.width}x${OTHER.height}`, changedPixels: 0 },
      { check: `resize back to ${START.width}x${START.height}`, changedPixels: 0 },
    ]);
  });

  it('fails a view whose buffer keeps the size it opened at', async () => {
    const [toOther, back] = await checkResize(fakeView({ keepsBufferSize: true }), OTHER, fresh);
    expect(toOther.changedPixels).toBe(1);
    expect(back.changedPixels).toBe(0);
  });
});
