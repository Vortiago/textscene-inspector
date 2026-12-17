import { describe, expect, it } from 'vitest';
import { checkSettleControl, checkWorkerArm } from './textureWorkScenarios.mjs';
import { fakeGate } from './gate.testkit.mjs';

const LARGE_TEXTURE = { inkOf: () => ({ inkPixels: 30000 }), inkFloor: 20000 };

/** A worker arm whose status came and went, with `probe` fields over that. */
function arm(probe) {
  return {
    probe: {
      statusAttached: [1000],
      statusDetached: [9000],
      replyTimes: [7000],
      replies: 1,
      jobs: { 'noise-texture-2d': { replies: 1 } },
      longTasks: [],
      ...probe,
    },
    settled: { buffer: Buffer.from('frame') },
  };
}

describe('checkWorkerArm', () => {
  it('records nothing for an arm whose worker replied and left the main thread free', () => {
    const gate = fakeGate();
    checkWorkerArm(gate, 'long tasks', arm({}), LARGE_TEXTURE);
    expect(gate.failures).toEqual([]);
  });

  it('names each task over the limit after the reply (error case)', () => {
    const gate = fakeGate();
    checkWorkerArm(
      gate,
      'long tasks',
      arm({ longTasks: [{ startTime: 7100, duration: 80 }] }),
      LARGE_TEXTURE
    );
    expect(gate.failures).toEqual([
      '[long tasks] 1 task(s) over 50 ms while the texture built and uploaded: [{"startTime":7100,"duration":80}]',
    ]);
  });

  it('reports an arm with nothing measured once, not as a count of undefined tasks (edge case)', () => {
    const gate = fakeGate();
    const jobs = { 'noise-texture-2d': { replies: 0 } };
    checkWorkerArm(gate, 'long tasks', arm({ replyTimes: [], replies: 0, jobs }), LARGE_TEXTURE);
    expect(gate.failures.join('\n')).not.toMatch(/undefined/);
    expect(gate.failures).toEqual([
      '[long tasks] the texture work status never came and went, or no worker replied: nothing was measured',
      '[long tasks] no worker returned a NoiseTexture2D image',
    ]);
  });

  it('fails a noise build when only the atlas worker replied', () => {
    const gate = fakeGate();
    const jobs = { 'noise-texture-2d': { replies: 0 }, 'padded-atlas': { replies: 1 } };
    checkWorkerArm(gate, 'long tasks', arm({ jobs }), LARGE_TEXTURE);
    expect(gate.failures).toEqual(['[long tasks] no worker returned a NoiseTexture2D image']);
  });
});

/** A settle control with overrides for the captures that hold back the worker. */
function settleControl(delayed, unwaited = {}, delayedInWorker = {}) {
  const frame = Buffer.from('frame');
  const workerFrame = Buffer.from('composited differently');
  return {
    baseline: { buffer: frame },
    delayed: { buffer: frame, workers: 1, replies: 1, ...delayed },
    unwaited: { buffer: Buffer.from('placeholder'), workers: 1, replies: 0, ...unwaited },
    inWorker: {
      baseline: { buffer: workerFrame },
      delayed: { buffer: workerFrame, workers: 1, replies: 1, ...delayedInWorker },
    },
  };
}

describe('checkSettleControl', () => {
  it('passes a delayed capture that settled after the held build replied', () => {
    const gate = fakeGate();
    checkSettleControl(gate, settleControl({}));
    expect(gate.failures).toEqual([]);
  });

  it('fails a delayed capture that settled before the held build replied (error case)', () => {
    const gate = fakeGate();
    checkSettleControl(gate, settleControl({ replies: 0 }));
    expect(gate.failures).toEqual([
      '[texture settle] the delayed capture settled before the held build replied: it cannot have ' +
        'waited for the texture',
    ]);
  });

  it('rejects a missing control image even if the delayed capture matches (error case)', () => {
    const gate = fakeGate();
    checkSettleControl(gate, settleControl({}, { buffer: null, reason: 'frames kept changing' }));
    expect(gate.failures).toEqual([
      '[texture settle] with the wait off, the capture never settled: frames kept changing',
    ]);
  });

  it.each([{ workers: 0 }, { replies: 1 }])(
    'requires a job still in progress in the control image with %o (edge case)',
    (probe) => {
      const gate = fakeGate();
      checkSettleControl(gate, settleControl({}, probe));
      expect(gate.failures).toEqual([
        '[texture settle] with the wait off, expected a capture while the worker was still building',
      ]);
    }
  );

  it('fails a render worker capture that settled before its held build replied (error case)', () => {
    const gate = fakeGate();
    checkSettleControl(gate, settleControl({}, {}, { replies: 0 }));
    expect(gate.failures).toEqual([
      '[texture settle, render worker] the capture settled before the held build replied',
    ]);
  });

  it('fails a render worker capture without the texture its own baseline drew (error case)', () => {
    const gate = fakeGate();
    checkSettleControl(gate, settleControl({}, {}, { buffer: Buffer.from('no texture') }));
    expect(gate.failures).toHaveLength(1);
    expect(gate.failures[0]).toContain('[texture settle, render worker] the delayed capture differs');
  });

  it('still rejects a control image identical to the fully loaded scene (error case)', () => {
    const gate = fakeGate();
    checkSettleControl(gate, settleControl({}, { buffer: Buffer.from('frame') }));
    expect(gate.failures).toHaveLength(1);
    expect(gate.failures[0]).toContain('still matches the baseline');
  });
});
