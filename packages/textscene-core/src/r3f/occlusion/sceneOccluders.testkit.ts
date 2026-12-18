import type * as THREE from 'three';
import type { OccluderMesh } from '../../godot/scene/occluder';
import type { JobRunner } from '../../resources/textures/proceduralBuilds';
import { WORKER_JOBS } from '../../workers/jobs';
import { registerOccluder } from './sceneOccluders';

/** Runs each job on the calling thread and answers in the next microtask, as a warm worker answers later. */
export const settlingJobs: JobRunner = {
  run: ((name: keyof typeof WORKER_JOBS, input: never) =>
    Promise.resolve().then(() => WORKER_JOBS[name].run(input))) as JobRunner['run'],
};

/** Lets every build that `settlingJobs` started land. */
export function settleBuilds(): Promise<void> {
  return new Promise((resume) => setTimeout(resume));
}

/** Registers `mesh` under `object` with builds on `settlingJobs`, until the returned function runs. */
export function registerSettlingOccluder(
  scene: THREE.Scene,
  mesh: OccluderMesh,
  object: THREE.Object3D,
  onBuilt: () => void = () => {}
): () => void {
  return registerOccluder(scene, {
    mesh,
    object,
    jobs: settlingJobs,
    onBuilt,
    work: null,
    isCulledByRoot: true,
  });
}
