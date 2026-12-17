import { afterEach, describe, expect, it } from 'vitest';
import { recordFrames } from './frameProfile';
import { recordRun } from './runIssue/recordRun';
import {
  addFrameRecorder,
  frameRecorders,
  pinViewShaderTime,
  readViewEffectStages,
  type FrameRecorder,
} from './frameRecorders';
import type { FrameRecording } from './frameStats';
import type { EffectStage } from '../../shaders/effects/effectStages';

const WORKER_VIEW = { frames: 2 } as unknown as FrameRecording;

/** Every recorder a test adds, removed after it. */
const removals: (() => void)[] = [];

afterEach(() => removals.splice(0).forEach((remove) => remove()));

function addRecorder(recorder: Partial<FrameRecorder>): void {
  removals.push(addFrameRecorder(recorder as FrameRecorder));
}

describe('recordFrames with a render worker’s recorder', () => {
  it('answers the views the worker draws when this thread draws none', async () => {
    addRecorder({ recordFrames: async () => [WORKER_VIEW] });

    expect(await recordFrames({ frames: 2 })).toEqual([WORKER_VIEW]);
  });

  it('keeps the views of one worker when another has no view with Performance on', async () => {
    addRecorder({ recordFrames: async () => [] });
    addRecorder({ recordFrames: async () => [WORKER_VIEW] });

    expect(await recordFrames({ frames: 2 })).toEqual([WORKER_VIEW]);
  });

  it('rejects when no worker and no view here has Performance on', async () => {
    addRecorder({ recordFrames: async () => [] });

    await expect(recordFrames({ frames: 2 })).rejects.toThrow(
      'expected a view with Performance on in its View menu, got none'
    );
  });

  it('rejects with neither a view nor a recorder', async () => {
    await expect(recordFrames({ frames: 2 })).rejects.toThrow(
      'expected a view with Performance on in its View menu, got none'
    );
  });
});

describe('recordRun with a render worker’s recorder', () => {
  const WORKER_RUN = { views: [WORKER_VIEW], functions: [] } as unknown as Awaited<
    ReturnType<typeof recordRun>
  >;

  it('keeps the run of one worker when another has no view with Performance on', async () => {
    addRecorder({ recordRun: async () => null });
    addRecorder({ recordRun: async () => WORKER_RUN });

    expect((await recordRun()).views).toEqual([WORKER_VIEW]);
  });

  it('rejects when no worker and no view here has Performance on', async () => {
    addRecorder({ recordRun: async () => null });

    await expect(recordRun()).rejects.toThrow(
      'expected a view with Performance on in its View menu, got none'
    );
  });
});

describe('pinViewShaderTime', () => {
  afterEach(() => pinViewShaderTime(null));

  it("pins the TIME of each worker's views to the seconds asked", async () => {
    const pins: (number | null)[] = [];
    addRecorder({ pinShaderTime: async (seconds) => void pins.push(seconds) });
    addRecorder({ pinShaderTime: async (seconds) => void pins.push(seconds) });

    await pinViewShaderTime(0.75);

    expect(pins).toEqual([0.75, 0.75]);
  });
});

describe('frameRecorders', () => {
  it('lists the recorders added, in the order added', () => {
    const first: Partial<FrameRecorder> = {};
    const second: Partial<FrameRecorder> = {};
    addRecorder(first);
    addRecorder(second);

    expect(frameRecorders()).toEqual([first, second]);
  });

  it('lists none when none is added', () => {
    expect(frameRecorders()).toEqual([]);
  });

  it('leaves out a recorder once its removal has run', () => {
    const recorder: Partial<FrameRecorder> = {};
    const remove = addFrameRecorder(recorder as FrameRecorder);

    remove();

    expect(frameRecorders()).toEqual([]);
  });

  it('answers a copy that a later addition does not change', () => {
    const before = frameRecorders();

    addRecorder({});

    expect(before).toEqual([]);
  });
});

describe('readViewEffectStages', () => {
  const WORKER_STAGE = { name: 'noise', level: 0 } as unknown as EffectStage;

  it('answers the stages of a recorder when this thread draws none', async () => {
    addRecorder({ readEffectStages: async () => async () => [WORKER_STAGE] });

    const end = await readViewEffectStages();

    expect(await end()).toEqual([WORKER_STAGE]);
  });

  it('joins the stages of every recorder', async () => {
    const other = { name: 'blur', level: 1 } as unknown as EffectStage;
    addRecorder({ readEffectStages: async () => async () => [WORKER_STAGE] });
    addRecorder({ readEffectStages: async () => async () => [other] });

    const end = await readViewEffectStages();

    expect(await end()).toEqual([WORKER_STAGE, other]);
  });

  it('answers no stages with no recorder and no view', async () => {
    const end = await readViewEffectStages();

    expect(await end()).toEqual([]);
  });

  it('starts every recorder before it ends any', async () => {
    const calls: string[] = [];
    addRecorder({
      readEffectStages: async () => {
        calls.push('start');
        return async () => {
          calls.push('end');
          return [];
        };
      },
    });

    const end = await readViewEffectStages();
    expect(calls).toEqual(['start']);
    await end();

    expect(calls).toEqual(['start', 'end']);
  });

  it('rejects when a recorder cannot start its read', async () => {
    addRecorder({
      readEffectStages: async () => {
        throw new Error('worker lost');
      },
    });

    await expect(readViewEffectStages()).rejects.toThrow('worker lost');
  });
});
