import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { compareShadowDraws } from './shadowDraws.mjs';

const canvas = { width: 2, height: 1 };

function png(r1, r2) {
  const image = new PNG(canvas);
  image.data.set([r1, 0, 0, 255, r2, 0, 0, 255]);
  return PNG.sync.write(image);
}

function sample(draws) {
  return {
    canvas,
    objects: 22,
    drawCalls: 5,
    source: '[gd_scene format=3]',
    expected: png(1, 2),
    actual: png(3, 5),
    recording: {
      timings: {
        shadowDrawCallsPerFrame: draws,
        shadowObjectsPerFrame: 24,
      },
    },
  };
}

describe('shadow draw report', () => {
  it('compares grouped draws and objects separately and retains both pixel counts', () => {
    const result = compareShadowDraws(sample(7));
    expect(result).toMatchObject({
      draws: 7,
      drawGap: 2,
      objects: 24,
      gap: 2,
      pixels: { changedPixels: 2, over: { pixels: 1 }, maxChannelDelta: 3 },
    });
    expect(result.sceneSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.sha256).not.toBe(result.referenceSha256);
  });

  it('keeps an equal object count when WebGL needs another block for a long run', () => {
    expect(compareShadowDraws({ ...sample(6), objects: 24 })).toMatchObject({ gap: 0, drawGap: 1 });
    expect(compareShadowDraws({ ...sample(5), objects: 24 })).toMatchObject({ gap: 0, drawGap: 0 });
    expect(() => compareShadowDraws({ ...sample(6), objects: undefined })).toThrow(/shadow object/);
    expect(() => compareShadowDraws({ ...sample(6), drawCalls: undefined })).toThrow(/shadow draw/);
  });

  it('refuses missing draw counters and captures of an unexpected size', () => {
    expect(() => compareShadowDraws(sample(undefined))).toThrow(/shadow draw/);
    expect(() => compareShadowDraws({ ...sample(0), canvas: { width: 3, height: 1 } })).toThrow(
      /canvas size/
    );
    expect(() =>
      compareShadowDraws({ ...sample(0), actual: PNG.sync.write(new PNG({ width: 3, height: 1 })) })
    ).toThrow(/canvas size/);
  });
});
