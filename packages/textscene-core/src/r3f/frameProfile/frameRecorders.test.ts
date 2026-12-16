import { afterEach, describe, expect, it } from 'vitest';
import { recordFrames } from './frameProfile';
import { recordRun } from './runIssue/recordRun';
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
