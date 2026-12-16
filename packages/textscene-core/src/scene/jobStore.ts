import { createExternalStore } from '@textscene/utils/externalStore';
import { perObject } from '@textscene/utils/perObject';
import type * as THREE from 'three';
import type { JobRecorder, JobView } from '../r3f/frameProfile/jobRecorder.js';
import type { WorkerJobName } from '../workers/jobs.js';
import type { JobTrace } from '../workers/jobTrace.js';
import type { Scene } from './openScene.js';

/** @canonical the active job recording shared by the views of a scene */
export const jobStoreOf = perObject((_scene: Scene) =>
  createExternalStore<JobRecorder | undefined>(undefined)
);

let recordings = 0;
// A shared build may start in a scene with recording off. Keep only the lazy module's free function.
let sharedTrace: JobRecorder['trace'] | undefined;

export function setJobRecorder(scene: Scene, recorder?: JobRecorder): void {
  const store = jobStoreOf(scene);
  if (store.get()) recordings--;
  if (recorder) {
    recordings++;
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
