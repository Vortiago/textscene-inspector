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
      const png = new PNG({ ...size });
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

function freshAt(canvas) {
  return fakeView({ canvas }).capture();
}

async function freshAfterReset() {
  const view = fakeView();
  await view.resetView();
  return view.capture();
}

describe('checkNavigation', () => {
  it('passes a view that draws as a fresh view does after a move and a reset', async () => {
    expect(await checkNavigation(fakeView(), await freshAfterReset())).toEqual({
      check: 'orbit',
      changedPixels: 0,
    });
  });

  it('fails a view whose buffer keeps a pose from the move', async () => {
    expect(await checkNavigation(fakeView({ keepsPoses: true }), await freshAfterReset())).toEqual({
      check: 'orbit',
      changedPixels: 1,
    });
  });

  it('refuses a scene that draws one colour where the checks start, as it can show no stale pose', async () => {
    const blank = await fakeView({ isBlank: true }).capture();
    await expect(checkNavigation(fakeView(), blank)).rejects.toThrow(/draws nothing where the checks start/);
  });
});

describe('checkResize', () => {
  it('passes a view that draws each size as a fresh view of that size does', async () => {
    expect(await checkResize(fakeView(), OTHER, await freshAt(OTHER))).toEqual([
      { check: `resize to ${OTHER.width}x${OTHER.height}`, changedPixels: 0 },
      { check: `resize back to ${START.width}x${START.height}`, changedPixels: 0 },
    ]);
  });

  it('fails a view whose buffer keeps the size it opened at', async () => {
    const [toOther, back] = await checkResize(
      fakeView({ keepsBufferSize: true }),
      OTHER,
      await freshAt(OTHER)
    );
    expect(toOther.changedPixels).toBe(1);
    expect(back.changedPixels).toBe(0);
  });

  it('gives the recorder only the mismatched pair and its pixel diff', async () => {
    const pairs = [];
    const record = (pair) => pairs.push(pair);
    await checkResize(fakeView({ keepsBufferSize: true }), OTHER, await freshAt(OTHER), record);
    expect(pairs).toHaveLength(1);
    const { check, fresh: expected, live: actual, diff, sizes } = pairs[0];
    expect(check).toBe('resize to 2x5');
    expect(expected).toEqual(await freshAt(OTHER));
    expect(actual).not.toEqual(expected);
    expect(diff.width).toBe(OTHER.width);
    expect(diff.height).toBe(OTHER.height);
    expect(sizes).toEqual([START, OTHER]);
  });

  it('includes both steps if the view keeps the resized target when returning to its opening size', async () => {
    const view = fakeView();
    const resize = view.resize;
    view.resize = async (size) => {
      if (size.width !== START.width) await resize(size);
    };
    const pairs = [];
    await checkResize(view, OTHER, await freshAt(OTHER), (pair) => pairs.push(pair));
    expect(pairs).toHaveLength(1);
    expect(pairs[0].sizes).toEqual([START, OTHER, START]);
    expect(pairs[0].diff).toBeUndefined();
  });
});
