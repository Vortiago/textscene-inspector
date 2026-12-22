import { createExternalStore } from '@textscene/utils/externalStore';
import { perObject } from '@textscene/utils/perObject';
import type * as THREE from 'three';
import type { JobRecorder, JobReport, JobView } from '../r3f/frameProfile/jobRecorder.js';
import type { WorkerJobName } from '../workers/jobs.js';
import type { ImportStepInput, ImportStepName, ImportStepOutput } from '../workers/importSteps.js';
import type { JobTrace } from '../workers/jobTrace.js';
import type { Scene } from './openScene.js';

/** @canonical the active job recording shared by the views of a scene */
export const jobStoreOf = perObject((_scene: Scene) =>
  createExternalStore<JobRecorder | undefined>(undefined)
);

/** The scene that draws owns the revision. A worker can load a different number of dependencies. */
export interface JobSample {
  readonly revision: number;
  readonly trace: JobReport | null;
}

type WorkerReader = (events: boolean) => Promise<JobSample>;

/** A worker's most recently published report and a way to request a fresh one between frames. */
const workerJobs = perObject((_scene: Scene): { report: JobReport | null; read?: WorkerReader } => ({
  report: null,
}));

/** Returns the removal, which leaves a newer worker drawing the same scene in place. */
export function registerJobReader(scene: Scene, read: WorkerReader): () => void {
  const jobs = workerJobs(scene);
  jobs.read = read;
  jobs.report = null;
  return () => {
    if (jobs.read !== read) return;
    jobs.read = undefined;
    jobs.report = null;
  };
}

/** @canonical A fresh job snapshot from the thread drawing the scene, after its pending edits */
export async function sampleSceneJobs(scene: Scene, events = false): Promise<JobSample> {
  const jobs = workerJobs(scene);
  const read = jobs.read;
  const revision = scene.revision();
  if (!read) return { revision, trace: scene.jobs(events) };
  const recorder = jobStoreOf(scene).get();
  const sample = await read(events);
  if (jobs.read !== read || scene.revision() !== revision || recorder !== jobStoreOf(scene).get())
    throw new Error('The active scene changed during job sampling');
  return sample;
}

/** Shows `report` as the jobs of `scene`, whose views a render worker draws, or none for null. */
export function showWorkerJobs(scene: Scene, report: JobReport | null): void {
  workerJobs(scene).report = report;
}

/** @canonical the jobs a scene's views recorded, on this thread or in a render worker, or null unrecorded */
export function jobReportOf(scene: Scene, events = false): JobReport | null {
  const recorder = jobStoreOf(scene).get();
  if (!recorder) return null;
  const drawn = workerJobs(scene).report;
  if (!drawn) return recorder.snapshot(events);
  if (events) return drawn;
  const { uploads: _uploads, ...report } = drawn;
  return report;
}

let recordings = 0;
// A shared build may start in a scene with recording off. Keep only the lazy module's free function.
let sharedTrace: JobRecorder['trace'] | undefined;

/** Written only by `setJobRecorder`: each recording in progress, the newest last. */
const activeRecorders = new Set<JobRecorder>();

export function setJobRecorder(scene: Scene, recorder?: JobRecorder): void {
  const store = jobStoreOf(scene);
  const previous = store.get();
  if (previous) {
    recordings--;
    activeRecorders.delete(previous);
  }
  if (recorder) {
    recordings++;
    activeRecorders.add(recorder);
    sharedTrace = recorder.trace;
  } else if (!recordings) sharedTrace = undefined;
  store.set(recorder);
}

/** @canonical Trace a pending build before knowing which scenes will join it */
export function traceSharedJob(
  view: JobView | undefined,
  kind: WorkerJobName,
  input: unknown,
  source?: THREE.Texture
): JobTrace | undefined {
  return (view?.recorder.trace ?? sharedTrace)?.(kind, input, source, view?.recorder.clock);
}

/** The newest recording in progress: an import belongs to no one scene. */
function newestRecorder(): JobRecorder | undefined {
  let newest: JobRecorder | undefined;
  for (const recorder of activeRecorders) newest = recorder;
  return newest;
}

/**
 * Runs `step` on this thread, traced as a job of `kind` in the newest recording.
 * @canonical Trace an import step that runs on the loading thread
 */
export function runImportStep<Name extends ImportStepName>(
  kind: Name,
  input: ImportStepInput<Name>,
  step: (input: ImportStepInput<Name>) => ImportStepOutput<Name>
): ImportStepOutput<Name> {
  const trace = newestRecorder()?.create(kind, input);
  trace?.start('sync', 0);
  trace?.execute();
  try {
    const output = step(input);
    trace?.finish('success', output);
    return output;
  } catch (error) {
    trace?.finish('failed');
    throw error;
  }
}
