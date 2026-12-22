import { describe, expect, it } from 'vitest';
import {
  describeTextureWorkState,
  longTasksAfterFirstReply,
  longTasksDuringTextureWork,
  runAgainIfStalled,
  waitForTextureWorkToClear,
  withSharedWorkerJobs,
  withWorkerJobs,
} from './textureWorkProbe.mjs';

describe('the texture work window', () => {
  /** A task over the 50 ms limit starting at `startTime`. */
  const longTask = (startTime) => ({ startTime, duration: 60 });

  it('spans the first attach to the last detach of the status', () => {
    const probe = {
      statusAttached: [100, 900],
      statusDetached: [400, 1500],
      longTasks: [longTask(99), longTask(100), longTask(1499), longTask(1500)],
    };
    expect(longTasksDuringTextureWork(probe, 50)).toEqual([longTask(100), longTask(1499)]);
  });

  it('is absent when the status never showed, so the gate cannot pass vacuously', () => {
    const probe = { statusAttached: [], statusDetached: [], longTasks: [longTask(100)] };
    expect(longTasksDuringTextureWork(probe, 50)).toBeNull();
  });

  it('is absent while the status is still attached', () => {
    const probe = { statusAttached: [100], statusDetached: [], longTasks: [longTask(200)] };
    expect(longTasksDuringTextureWork(probe, 50)).toBeNull();
  });
});

describe('longTasksDuringTextureWork', () => {
  const probe = {
    statusAttached: [1000],
    statusDetached: [5000],
    longTasks: [
      { startTime: 500, duration: 300 },
      { startTime: 2000, duration: 51 },
      { startTime: 3000, duration: 50 },
      { startTime: 4990, duration: 80 },
      { startTime: 6000, duration: 200 },
    ],
  };

  it('keeps each task over the limit that starts inside the window', () => {
    expect(longTasksDuringTextureWork(probe, 50)).toEqual([
      { startTime: 2000, duration: 51 },
      { startTime: 4990, duration: 80 },
    ]);
  });

  it('leaves out the task that attached the status: it mounted the scene and only queued the work', () => {
    const mounting = { ...probe, longTasks: [{ startTime: 850, duration: 160 }] };
    expect(longTasksDuringTextureWork(mounting, 50)).toEqual([]);
  });

  it('is null when there is no window to measure', () => {
    expect(longTasksDuringTextureWork({ ...probe, statusAttached: [] }, 50)).toBeNull();
  });
});

describe('longTasksAfterFirstReply', () => {
  const probe = {
    statusAttached: [1000],
    statusDetached: [9000],
    replyTimes: [7000, 7500],
    longTasks: [
      { startTime: 1010, duration: 120 },
      { startTime: 6990, duration: 60 },
      { startTime: 8000, duration: 51 },
      { startTime: 8500, duration: 50 },
      { startTime: 9500, duration: 200 },
    ],
  };

  it('keeps each task over the limit that runs from the first reply until the status clears', () => {
    expect(longTasksAfterFirstReply(probe, 50)).toEqual([
      { startTime: 6990, duration: 60 },
      { startTime: 8000, duration: 51 },
    ]);
  });

  it('keeps the task that received the reply, which starts just before the reply is seen', () => {
    const receiving = { ...probe, longTasks: [{ startTime: 6999.5, duration: 90 }] };
    expect(longTasksAfterFirstReply(receiving, 50)).toEqual([{ startTime: 6999.5, duration: 90 }]);
  });

  it('leaves out the material arriving before the reply, as its first program link does', () => {
    const arriving = { ...probe, longTasks: [{ startTime: 1001, duration: 78 }] };
    expect(longTasksAfterFirstReply(arriving, 50)).toEqual([]);
  });

  it('is null when no worker replied, so the gate cannot pass vacuously', () => {
    expect(longTasksAfterFirstReply({ ...probe, replyTimes: [] }, 50)).toBeNull();
  });

  it('is null when there is no window to measure', () => {
    expect(longTasksAfterFirstReply({ ...probe, statusDetached: [] }, 50)).toBeNull();
  });
});

describe('withWorkerJobs', () => {
  const counts = (replies) => ({ sent: replies, sendFailures: 0, replies, errorReplies: 0 });
  const jobsWith = (replies) => ({
    'noise-texture-2d': counts(replies),
    'noise-texture-3d': counts(0),
    'occluder-bvh': counts(0),
    'padded-atlas': counts(0),
  });
  const pageProbe = {
    timeOrigin: 1000,
    longTasks: [{ startTime: 10, duration: 60 }],
    statusAttached: [5],
    statusDetached: [90],
    workers: 1,
    replies: 0,
    replyTimes: [],
    jobs: jobsWith(0),
  };
  const renderWorkerProbe = { timeOrigin: 1040, workers: 2, replies: 3, replyTimes: [20], jobs: jobsWith(3) };
  const jobWorkerProbe = { timeOrigin: 1050, workers: 0, replies: 0, replyTimes: [], jobs: jobsWith(0) };

  it("counts the workers' jobs, not the page's one render worker", () => {
    const merged = withWorkerJobs(pageProbe, [renderWorkerProbe, jobWorkerProbe]);
    expect(merged).toMatchObject({ workers: 2, replies: 3 });
    expect(merged.jobs['noise-texture-2d']).toEqual(counts(3));
  });

  it("moves each reply time onto the page's clock", () => {
    expect(withWorkerJobs(pageProbe, [renderWorkerProbe]).replyTimes).toEqual([60]);
  });

  it('keeps the gap between two replies to the last digit (edge case)', () => {
    const page = { ...pageProbe, timeOrigin: 1797962126066.7 };
    const worker = { ...renderWorkerProbe, timeOrigin: 1797962126166.9, replyTimes: [0.1, 0.3] };
    const [first, second] = withWorkerJobs(page, [worker]).replyTimes;
    expect(second - first).toBeCloseTo(0.2, 9);
  });

  it('reads the counts the render worker shared, and the page alone where none did', () => {
    const heard = { ...pageProbe, inWorkers: { a: renderWorkerProbe } };
    expect(withSharedWorkerJobs(heard)).toMatchObject({ workers: 2, replies: 3 });
    expect(withSharedWorkerJobs({ ...pageProbe, inWorkers: {} })).toMatchObject({ workers: 1, replies: 0 });
  });

  it("keeps the page's long tasks and status times", () => {
    const merged = withWorkerJobs(pageProbe, [renderWorkerProbe]);
    expect(merged).toMatchObject({
      longTasks: pageProbe.longTasks,
      statusAttached: [5],
      statusDetached: [90],
    });
  });
});

describe('runAgainIfStalled', () => {
  const runs = (...results) => {
    const queue = [...results];
    return Object.assign(async () => queue.shift(), { remaining: () => queue.length });
  };
  const isStalled = (result) => result.stalled;

  it('returns the first run when it saw no stall, and runs nothing more', async () => {
    const run = runs({ stalled: false, id: 'first' }, { stalled: true, id: 'second' });
    expect(await runAgainIfStalled(run, isStalled)).toEqual({ stalled: false, id: 'first' });
    expect(run.remaining()).toBe(1);
  });

  it('returns the second run when the first stalled, so a stall on runner load clears', async () => {
    const run = runs({ stalled: true, id: 'first' }, { stalled: false, id: 'second' });
    expect(await runAgainIfStalled(run, isStalled)).toEqual({ stalled: false, id: 'second' });
  });

  it('returns the second run when both stalled, so the same stall twice fails the gate', async () => {
    const run = runs({ stalled: true, id: 'first' }, { stalled: true, id: 'second' });
    expect(await runAgainIfStalled(run, isStalled)).toEqual({ stalled: true, id: 'second' });
    expect(run.remaining()).toBe(0);
  });
});

describe('describeTextureWorkState', () => {
  const state = {
    isShowing: false,
    probe: { statusAttached: [], statusDetached: [], workers: 0, replies: 0, longTasks: [] },
  };

  it('says the status never attached, with the worker counts that tell a stalled build from a missed one', () => {
    expect(describeTextureWorkState({ ...state, probe: { ...state.probe, workers: 1 } })).toBe(
      'the status never attached (job workers 1, replies 0, long tasks 0)'
    );
  });

  it('says the status attached and never detached, and that it still shows', () => {
    const probe = { ...state.probe, statusAttached: [800], workers: 1 };
    expect(describeTextureWorkState({ isShowing: true, probe })).toBe(
      'the status attached 1, detached 0, and it still shows (job workers 1, replies 0, long tasks 0)'
    );
  });

  it('says the status is gone when the counts disagree, so the probe missed a mutation', () => {
    const probe = {
      ...state.probe,
      statusAttached: [800, 900],
      statusDetached: [850],
      replies: 1,
      workers: 1,
    };
    expect(describeTextureWorkState({ ...state, probe })).toBe(
      'the status attached 2, detached 1, and it is gone (job workers 1, replies 1, long tasks 0)'
    );
  });
});

describe('waitForTextureWorkToClear', () => {
  it('names the timeout and its cause when the page state cannot be read', async () => {
    const page = {
      waitForFunction: async () => {
        throw new Error('Timeout 5ms exceeded');
      },
      evaluate: async () => {
        throw new Error('Target closed');
      },
    };
    await expect(
      waitForTextureWorkToClear(page, {
        statusTestId: 'status',
        timeoutMs: 5,
        diagnostics: { consoleErrors: [], pageErrors: [] },
      })
    ).rejects.toThrow(
      'texture work did not clear within 5 ms: the page state could not be read (Target closed)'
    );
  });

  const probe = { statusAttached: [], statusDetached: [], workers: 1, replies: 0, longTasks: [] };
  const diagnostics = { consoleErrors: ['boom'], pageErrors: [] };

  it('throws what the page saw and its load errors when the wait times out', async () => {
    const page = {
      waitForFunction: async () => {
        throw new Error('Timeout 120000ms exceeded');
      },
      evaluate: async () => ({ probe, isShowing: false }),
    };
    await expect(
      waitForTextureWorkToClear(page, { statusTestId: 'status', timeoutMs: 120000, diagnostics })
    ).rejects.toThrow(
      'texture work did not clear within 120000 ms: the status never attached ' +
        '(job workers 1, replies 0, long tasks 0); load errors: boom'
    );
  });
});
