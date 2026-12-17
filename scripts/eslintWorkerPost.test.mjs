import { describe, expect, it } from 'vitest';
import { reportedByRule } from './eslintGuardHarness.mjs';

const RULE = 'no-restricted-properties';
const RENDER_THREAD = 'packages/textscene-core/src/r3f/renderThread/renderThread.ts';
const PORT_CHANNEL = 'packages/textscene-core/src/r3f/renderThread/portChannel.ts';
const JOB_RUNNER = 'packages/textscene-core/src/workers/WorkerJobRunner.ts';

describe('the raw render worker post guard', () => {
  it('refuses a raw post to the render worker, which no counter counts', async () => {
    expect(
      await reportedByRule(RULE, "worker.postMessage({ kind: 'event', name: 'resize' }, []);", RENDER_THREAD)
    ).toEqual([RULE]);
  });

  it('accepts a send through the port channel', async () => {
    expect(await reportedByRule(RULE, "channel.send('resize', size);", RENDER_THREAD)).toEqual([]);
  });

  it('leaves the port channel alone, which posts for every caller', async () => {
    expect(await reportedByRule(RULE, 'endpoint.postMessage(message, []);', PORT_CHANNEL)).toEqual([]);
  });

  it('leaves the job workers alone, which draw nothing', async () => {
    expect(await reportedByRule(RULE, 'connection.worker.postMessage(message);', JOB_RUNNER)).toEqual([]);
  });
});
