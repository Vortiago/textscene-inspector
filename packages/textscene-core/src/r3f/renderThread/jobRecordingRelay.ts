import * as logger from '@textscene/utils/logger';
import type { Scene } from '../../scene/openScene.js';
import { jobStoreOf, registerJobReader, showWorkerJobs, type JobSample } from '../../scene/jobStore.js';
import { configureJobWorkers, pageJobPolicy, type JobWidth } from '../../workers/jobPolicy.js';
import type { JobReport } from '../frameProfile/jobRecorder.js';
import type { PageChannel, WorkerChannel } from './portChannel.js';

export interface JobRecordingMessage {
  isRecording: boolean;
  width: JobWidth;
}

/** A report counts the scenes shown before it, so one of a scene the page has left shows nowhere. */
export interface WorkerJobsMessage {
  scene: number;
  report: JobReport;
}

export interface JobRecordingProtocol {
  page: {
    events: { recordJobs: JobRecordingMessage };
    serves: Record<never, never>;
  };
  worker: {
    events: { jobs: WorkerJobsMessage };
    serves: { sampleJobs(scene: number, events: boolean, requestedMs: number): Promise<JobSample> };
  };
}

export interface PageJobRecording {
  /** Mirrors the recording of `scene` in the worker's copy, and shows that copy's jobs as its own. */
  show(scene: Scene): void;
  dispose(): void;
}

export function servePageJobRecording(channel: PageChannel<JobRecordingProtocol>): PageJobRecording {
  let shown: Scene | null = null;
  let shownCount = 0;
  let stopWatching = () => {};
  channel.on('jobs', ({ scene, report }) => {
    if (shown && scene === shownCount) showWorkerJobs(shown, report);
  });
  function leave(): void {
    stopWatching();
    shown = null;
  }
  return {
    show(scene) {
      leave();
      shown = scene;
      const id = ++shownCount;
      const remove = registerJobReader(scene, (events) =>
        channel.request('sampleJobs', [id, events, performance.now()])
      );
      const store = jobStoreOf(scene);
      const send = (): void =>
        channel.send('recordJobs', {
          isRecording: store.get() !== undefined,
          width: pageJobPolicy().requested,
        });
      send();
      const unsubscribe = store.subscribe(send);
      stopWatching = () => {
        unsubscribe();
        remove();
      };
    },
    dispose: leave,
  };
}

export interface WorkerJobRecording {
  sceneOpened(scene: Scene): void;
  /** Sends the jobs the open scene recorded, if it records. */
  report(): void;
}

/** `inOrder` runs a task after the commands before it, so a recording sent before a text traces its jobs. */
export function serveWorkerJobRecording(
  channel: WorkerChannel<JobRecordingProtocol>,
  inOrder: (task?: () => Promise<void>) => Promise<void>
): WorkerJobRecording {
  let scene: Scene | null = null;
  let opened = 0;
  channel.on('recordJobs', ({ isRecording, width }) => {
    const target = scene;
    followPageWidth(width);
    void inOrder(async () => {
      await target
        ?.recordJobs(isRecording)
        .catch((error) => logger.warn('[RenderWorker] job recording failed', error));
    });
  });
  channel.serve('sampleJobs', async (id, events, requestedMs) => {
    await inOrder();
    if (!scene || id !== opened) throw new Error('The rendered scene changed during job sampling');
    // The two clocks round separately. Only a new snapshot is known to follow the page's request.
    const trace = jobStoreOf(scene).get()?.snapshot(events) ?? null;
    if (trace) trace.endMs = Math.max(trace.endMs, requestedMs);
    return { revision: trace?.revision ?? scene.revision(), trace };
  });
  return {
    sceneOpened(next) {
      scene = next;
      opened++;
    },
    report() {
      const report = scene?.jobs(true);
      if (report) channel.send('jobs', { scene: opened, report } satisfies WorkerJobsMessage);
    },
  };
}

/** The worker's job workers take the page's width, which a host sets before the first view mounts. */
function followPageWidth(width: JobWidth): void {
  try {
    configureJobWorkers(width);
  } catch (error) {
    logger.warn('[RenderWorker] the job workers started before the page set their width', error);
  }
}
