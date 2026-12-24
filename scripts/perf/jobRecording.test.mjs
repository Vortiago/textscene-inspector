import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  cpuOnlyRenderer,
  manualClock,
} from '../../packages/textscene-core/src/r3f/frameProfile/frameProfile.testkit.ts';
import { startFrameCount } from '../../packages/textscene-core/src/r3f/frameProfile/frameProfile.ts';
import {
  jobScene,
  noiseSheet,
} from '../../packages/textscene-core/src/r3f/frameProfile/jobRecorder.testkit.ts';
import { JobRecorder } from '../../packages/textscene-core/src/r3f/frameProfile/jobRecorder.ts';
import {
  readViewDevices,
  sampleSceneJobs,
} from '../../packages/textscene-core/src/r3f/frameProfile/viewRecording.ts';
import { jobRecordingPair } from '../../packages/textscene-core/src/r3f/renderThread/jobRecordingRelay.testkit.ts';
import { channelPair } from '../../packages/textscene-core/src/r3f/renderThread/portChannel.testkit.ts';
import {
  recordWorkerFrames,
  serveFrameRecording,
} from '../../packages/textscene-core/src/r3f/renderThread/frameRecorderRelay.ts';
import { setJobRecorder } from '../../packages/textscene-core/src/scene/jobStore.ts';
import { enableJobRecording, observeWebInputs, readJobGpu, readJobSample } from './jobRecording.mjs';

afterEach(() => vi.unstubAllGlobals());

function showScene(scene) {
  vi.stubGlobal('textscene', {
    scene,
    devices: readViewDevices,
    sampleJobs: (events) => sampleSceneJobs(scene, events),
  });
}

async function startRecording() {
  const { scene, drawn } = jobRecordingPair();
  await scene.recordJobs();
  showScene(scene);
  return drawn;
}

describe('job recording in a preview', () => {
  it('reads an empty recording and the page GPU when no view has registered', async () => {
    await startRecording();
    const gl = { getExtension: () => null, RENDERER: 1, getParameter: () => 'software' };
    vi.stubGlobal('document', { querySelector: () => ({ getContext: () => gl }) });
    const { trace, revision, timeOrigin } = await readJobSample('jobs');
    expect(timeOrigin).toBe(performance.timeOrigin);
    expect(trace).toMatchObject({ version: 1, jobs: [], summary: { jobs: 0 }, revision });
    expect(await readViewDevices()).toEqual([]);
    expect(await readJobGpu()).toBe('software');
    expect((await readJobSample('events')).trace.uploads).toEqual([]);
    await expect(readJobSample('off')).rejects.toThrow(/recorder/);
  });

  it('keeps an unnamed drawing device and reports a lost worker instead of reading a page canvas', async () => {
    await startRecording();
    const profile = startFrameCount(cpuOnlyRenderer(), () => {});
    onTestFinished(() => profile.stop());
    const { page, worker } = channelPair();
    serveFrameRecording(worker);
    onTestFinished(recordWorkerFrames(page));
    expect(await readJobGpu()).toBeNull();
    page.close();
    await expect(readJobGpu()).rejects.toThrow(/closed/);
  });

  it('includes work that reached the drawing scene while the page awaited a sample', async () => {
    const drawn = await startRecording();
    await readJobSample('jobs');
    const pending = readJobSample('events');
    const { drop } = noiseSheet(drawn.view());
    onTestFinished(drop);
    const { trace, atMs } = await pending;
    expect(trace.jobs).toHaveLength(1);
    expect(trace.jobs[0].endedMs).toBeLessThanOrEqual(atMs);
    expect(atMs).toBe(trace.endMs);
  });

  it('rejects a snapshot from before the request or on a different clock', async () => {
    const { scene } = jobScene();
    showScene(scene);
    const { timeOrigin } = performance;
    setJobRecorder(scene, new JobRecorder(scene.revision, { ...manualClock(), timeOrigin }));
    await expect(readJobSample('jobs')).rejects.toThrow(/stale/);
    const now = performance.now.bind(performance);
    setJobRecorder(scene, new JobRecorder(scene.revision, { now, timeOrigin: timeOrigin + 1 }));
    await expect(readJobSample('jobs')).rejects.toThrow(/clock/);
  });

  it('refuses an absent, stale or partial trace and missing detail', async () => {
    const empty = { version: 1, revision: 2, jobs: [], summary: { jobs: 0 } };
    for (const sample of [
      null,
      { ...empty, revision: 1 },
      { ...empty, jobs: undefined },
      { ...empty, summary: { jobs: 1 } },
    ]) {
      vi.stubGlobal('textscene', { scene: { revision: () => 2, jobs: () => sample } });
      await expect(readJobSample('jobs')).rejects.toThrow(/recorder/);
    }
    vi.stubGlobal('textscene', { scene: { revision: () => 2, jobs: () => empty } });
    await expect(readJobSample('events')).rejects.toThrow(/recorder/);
  });

  it('sets the requested worker width only for an explicit override', () => {
    const setItem = vi.fn();
    vi.stubGlobal('sessionStorage', { setItem });
    enableJobRecording();
    expect(setItem.mock.calls).toEqual([['tsi.recordJobs', 'true']]);
    enableJobRecording(2);
    expect(setItem).toHaveBeenLastCalledWith('tsi.jobWidth', '2');
  });

  it('tolerates embedded host frames without storage and still requires a live preview', async () => {
    vi.stubGlobal('sessionStorage', {
      setItem: () => {
        throw new Error('storage disabled');
      },
    });
    expect(() => enableJobRecording()).not.toThrow();
    await expect(readJobSample('jobs')).rejects.toThrow(/recorder/);
  });

  it('fingerprints the bytes and path of each loaded input independent of order, refusing missing inputs', async () => {
    function digest(paths) {
      const page = {
        on: (_name, respond) => {
          for (const [path, value, type = 'application/octet-stream'] of paths)
            respond({
              url: () => new URL(path, 'http://preview').href,
              ok: () => true,
              headers: () => ({ 'content-type': type }),
              body: () => Buffer.from(value),
            });
        },
      };
      return observeWebInputs(page)();
    }
    const a = ['/fixtures/main.tscn', 'scene'],
      b = ['/fixtures/a.png', 'a'];
    const first = await digest([a, b]);
    expect(await digest([b, a, ['/index.html', 'web']])).toBe(first);
    for (const html of ['build A', 'build B']) {
      const fallback = ['/fixtures/project.godot', html, 'text/html; charset=utf-8'];
      expect(await digest([a, b, fallback])).toBe(first);
      await expect(digest([fallback])).rejects.toThrow(/inputs/);
    }
    expect(await digest([a, [b[0], 'b']])).not.toBe(first);
    expect(await digest([a, ['/fixtures/b.png', 'a']])).not.toBe(first);
    await expect(digest([])).rejects.toThrow(/inputs/);
  });
});
