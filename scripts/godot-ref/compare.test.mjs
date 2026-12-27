import { describe, expect, it } from 'vitest';
import { compareReferences } from './compare.mjs';

function report() {
  const frame = { width: 20, height: 10, rgbaSha256: 'a'.repeat(64) };
  const label = 'particles';
  return {
    capture: { fixtures: ['particles.tscn'], views: true, hostCalls: [], particles: 'settle' },
    overDelta: 2,
    rows: [
      {
        label,
        fixture: 'particles.tscn',
        mode: '3d',
        browser: '160',
        renderer: { method: 'forward_plus', driver: 'vulkan', adapter: 'llvmpipe', version: '4.6.3' },
        camera: { x: 3, y: 0, z: 0 },
        width: frame.width,
        height: frame.height,
        godot: { ...frame },
        preview: { ...frame },
        over: { pixels: 0 },
        meanChannelError: 0,
        maxChannelDelta: 0,
      },
      { label: 'particles orbit', browser: '160', freshFrame: { changedPixels: 0 } },
    ],
  };
}

function resizeReport(resize) {
  const run = report();
  run.rows[1].label = 'particles resize';
  run.rows[1].freshFrame.resize = resize;
  return run;
}

describe('compareReferences', () => {
  const history = { directPixels: 109, godotPixels: 108 };

  it('rejects a resize history on just one side', () => {
    const direct = resizeReport(undefined);
    const replay = resizeReport(history);
    expect(() => compareReferences(direct, replay)).toThrow(/resize history/);
    expect(() => compareReferences(replay, direct)).toThrow(/resize history/);
  });

  it('reports both direct-open counts when both rebuilt frames matched exactly', () => {
    const changed = { directPixels: 108, godotPixels: 110 };
    const result = compareReferences(resizeReport(history), resizeReport(changed));
    expect(result.freshChecks).toBe(1);
    expect(result.resizes).toEqual([{ label: 'particles resize', before: history, after: changed }]);
  });

  it('rejects a stale rebuilt draw despite identical direct-open counts', () => {
    const stale = resizeReport(history);
    stale.rows[1].freshFrame.changedPixels = 1;
    expect(() => compareReferences(resizeReport(history), stale)).toThrow(/Stale/);
  });

  it.each([null, { directPixels: 1 }, { ...history, directPixels: 0 }])(
    'rejects incomplete resize counts %s',
    (resize) => {
      expect(() => compareReferences(resizeReport(history), resizeReport(resize))).toThrow(/pixel counts/);
    }
  );

  it('reports a smaller error against the same Godot image and checks the live view', () => {
    const before = report();
    const row = before.rows[0];
    row.preview.rgbaSha256 = 'b'.repeat(64);
    row.over.pixels = 12;
    row.meanChannelError = 0.25;
    row.maxChannelDelta = 7;
    const result = compareReferences(before, report());
    expect(result.freshChecks).toBe(1);
    expect(result.views).toEqual([
      {
        label: 'particles',
        godotChanged: false,
        previewChanged: true,
        delta: { meanChannelError: -0.25, maxChannelDelta: -7, overPixels: -12 },
      },
    ]);
  });

  it('does not credit the preview for a different Godot sub-emitter frame', () => {
    const before = report();
    const row = before.rows[0];
    row.godot.rgbaSha256 = 'c'.repeat(64);
    row.over.pixels = 6;
    row.meanChannelError = 0.5;
    row.maxChannelDelta = 18;
    expect(compareReferences(before, report()).views[0]).toMatchObject({
      godotChanged: true,
      previewChanged: false,
      delta: null,
    });
    row.preview.rgbaSha256 = 'd'.repeat(64);
    expect(compareReferences(before, report()).views[0]).toMatchObject({
      godotChanged: true,
      previewChanged: true,
      delta: null,
    });
  });

  it.each([
    (r) => r.capture.hostCalls.push({ settle: true }),
    (r) => r.overDelta++,
    (r) => r.rows.pop(),
    (r) => (r.rows[0].label = 'other'),
    (r) => (r.rows[0].renderer.adapter = 'other'),
    (r) => r.rows[0].camera.x++,
    (r) => (r.rows[0].preview.rgbaSha256 = ''),
    (r) => r.rows[0].godot.width++,
    (r) => (r.rows[0].meanChannelError = -1),
    (r) => (r.rows[0].maxChannelDelta = 256),
    (r) => (r.rows[0].over.pixels = 201),
    (r) => (r.rows[0].failed = 'timeout'),
    (r) => r.rows[1].freshFrame.changedPixels++,
    (r) => (r.rows[1].freshFrame.sizeMismatch = '20x10 vs 10x20'),
  ])('rejects an incomplete, stale or different capture %s', (change) => {
    const other = report();
    change(other);
    expect(() => compareReferences(report(), other)).toThrow();
  });
});
