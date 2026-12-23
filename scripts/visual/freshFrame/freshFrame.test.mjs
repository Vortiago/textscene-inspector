import { describe, expect, it } from 'vitest';
import { checkNavigation, checkResize } from './freshFrame.mjs';
import { fakeView, freshAfterReset, freshAt, OTHER, START } from './freshFrame.testkit.mjs';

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

  it('fails a fresh frame that opened at another size than the check asked for (edge case)', async () => {
    const [toOther] = await checkResize(fakeView(), OTHER, await freshAt(START));

    expect(toOther.sizeMismatch).toBe(
      `fresh ${START.width}x${START.height} versus live ${OTHER.width}x${OTHER.height}`
    );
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
