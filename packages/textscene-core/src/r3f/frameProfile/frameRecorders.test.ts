import { afterEach, describe, expect, it } from 'vitest';
import { recordFrames } from './frameProfile';
import { addFrameRecorder, type FrameRecorder } from './frameRecorders';
import type { FrameRecording } from './frameStats';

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

  it('rejects with the worker’s reason when no view there has Performance on', async () => {
    addRecorder({
      recordFrames: () => Promise.reject(new Error('expected a view with Performance on, got none')),
    });

    await expect(recordFrames({ frames: 2 })).rejects.toThrow('expected a view with Performance on');
  });

  it('rejects with neither a view nor a recorder', async () => {
    await expect(recordFrames({ frames: 2 })).rejects.toThrow(
      'expected a view with Performance on in its View menu, got none'
    );
  });
});
