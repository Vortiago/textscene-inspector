/**
 * The async seam for a procedural texture that builds as a worker job. A lookup
 * is ready from the cache, or pending with a build its holders start and
 * release. A build is keyed on its content, not its resource, so an edit that
 * leaves a texture unchanged reuses it instead of building it again.
 */

import type * as THREE from 'three';
import type { WorkerJobRunner } from '../../workers/WorkerJobRunner';
import type { WorkerJob, WorkerJobInput, WorkerJobName, WorkerJobOutput } from '../../workers/jobs';
import type { WorkerJobTable } from '../../workers/loadWorkerJobs';
import type { JobTrace } from '../../workers/jobTrace';
import type { JobInterest, JobView } from '../../r3f/frameProfile/jobRecorder';
import { traceSharedJob } from '../../scene/jobStore';
import { unlessAllocationFails } from './pixelAllocation';
import { allocationLabel } from './rasterizedTexture';
import { applyTexture, texelBuffer } from './texelOrigin';
import {
  cachedProceduralTexture,
  cacheProceduralTexture,
  clearProceduralTextures,
} from './proceduralTextureCache';

export type JobRunner = Pick<WorkerJobRunner, 'run'>;

/** What a slice builds for one sub-resource: the job, and how its output becomes a texture. */
export interface ProceduralBuildPlan<Name extends WorkerJobName = WorkerJobName> {
  job: Name;
  input: WorkerJobInput<Name>;
  /** Equal for equal pixels, whatever file or id the texture came from. */
  contentKey: string;
  /** Small enough to build in the render that first reads it, as Godot builds every first image. */
  buildsAtOnce: boolean;
  wrap(output: WorkerJobOutput<Name>): THREE.Texture;
  /**
   * For a holder that draws more than the built texture: its own texture, over the same bytes. It is
   * keyed apart (`suffix`), so a holder that wants it re-runs no job when the built texture is cached.
   */
  derived?: {
    suffix: string;
    derive(built: THREE.Texture): THREE.Texture;
  };
}

/** A holder's share of a build. Release it when the texture is no longer wanted. */
interface ProceduralBuildHandle {
  interest?: JobInterest;
  /** The built texture, or null when the build was aborted or could not be allocated. */
  settled: Promise<THREE.Texture | null>;
  release(): void;
}

export type ProceduralTextureLookup =
  | { status: 'ready'; texture: THREE.Texture; key: string }
  | {
      status: 'pending';
      key: string;
      isBuilding(): boolean;
      start(runner: JobRunner, view?: JobView): ProceduralBuildHandle;
      /** Null for a plan too large to build at once. The texture is null when allocation fails. */
      buildNow: ((jobs: WorkerJobTable, view?: JobView) => THREE.Texture | null) | null;
    };

interface Build {
  trace?: JobTrace;
  holders: number;
  settled: Promise<THREE.Texture | null>;
  controller: AbortController;
}

/**
 * Written by `joinBuild`. An entry leaves when its build settles, its last holder aborts it, or
 * the cache resets.
 */
const builds = new Map<string, Build>();

/**
 * Aborts every build in flight and drops every cached texture. Only tests call it, to start from
 * an empty cache: the one reset, owned beside both, so no test resets half of it.
 */
export function resetProceduralTextures(): void {
  for (const build of builds.values()) build.controller.abort();
  builds.clear();
  clearProceduralTextures();
}

/**
 * The build `plan` describes, ready from the cache or pending. Null for no plan, which leaves the
 * caller's other paths untouched. A caller plans once per decoded value, as a plan serialises its
 * input. A ready texture is borrowed: pin `key`, never dispose it.
 */
export function proceduralBuild(
  typeName: string,
  plan: ProceduralBuildPlan | null
): ProceduralTextureLookup | null {
  if (!plan) return null;

  const key = plan.contentKey + (plan.derived?.suffix ?? '');
  const texture = cachedProceduralTexture(key);
  if (texture) return { status: 'ready', texture, key };
  const label = allocationLabel(typeName);
  return {
    status: 'pending',
    key,
    isBuilding: () => builds.has(plan.contentKey),
    start: (runner, view) => joinDerived(key, plan, label, runner, view),
    buildNow: plan.buildsAtOnce ? (jobs, view) => buildNow(key, plan, label, jobs, view) : null,
  };
}

/** A build that may have landed since the lookup read the cache is taken from it, not run again. */
function buildNow(
  key: string,
  plan: ProceduralBuildPlan,
  label: string,
  jobs: WorkerJobTable,
  view?: JobView
): THREE.Texture | null {
  const cached = cachedProceduralTexture(key);
  if (cached) return cached;
  const built =
    cachedProceduralTexture(plan.contentKey) ??
    unlessAllocationFails(label, () => {
      const job = jobs[plan.job] as WorkerJob<WorkerJobInput<WorkerJobName>, WorkerJobOutput<WorkerJobName>>;
      const interest = view?.interest();
      const trace = view?.create(plan.job, plan.input);
      // React can commit in a later task. Only the committed slot holds this synchronous result.
      const request = interest?.request(trace);
      trace?.start('sync', 0);
      trace?.execute();
      let output: WorkerJobOutput<WorkerJobName>;
      try {
        output = job.run(plan.input);
      } catch (error) {
        trace?.finish('failed');
        throw error;
      }
      trace?.finish('success', output);
      const texture = trace ? applyTexture(trace, () => plan.wrap(output)) : plan.wrap(output);
      if (request) view?.delivered(texture, trace, request);
      cacheProceduralTexture(plan.contentKey, texture);
      return texture;
    });
  return built && plan.derived ? cacheDerived(key, label, plan.derived.derive, built) : built;
}

/**
 * `joinBuild` on the built texture's key, and the derived texture of its result. A plan with none
 * is the build itself. Holders of a built texture and of its derivations share one run.
 */
function joinDerived(
  key: string,
  plan: ProceduralBuildPlan,
  label: string,
  runner: JobRunner,
  view?: JobView
): ProceduralBuildHandle {
  const handle = joinBuild(plan.contentKey, plan, label, runner, view);
  const { derived } = plan;
  if (!derived) return handle;
  const derivedTexture = (built: THREE.Texture | null) => {
    if (!built) return null;
    // A synchronous first image can fill this key while a rebuild of the same content is in flight.
    const cached = cachedProceduralTexture(key);
    const buffer = cached && texelBuffer(cached);
    if (cached && buffer && buffer === texelBuffer(built)) return cached;
    return cacheDerived(key, label, derived.derive, built);
  };
  return { ...handle, settled: handle.settled.then(derivedTexture) };
}

function cacheDerived(
  key: string,
  label: string,
  derive: (built: THREE.Texture) => THREE.Texture,
  built: THREE.Texture
): THREE.Texture | null {
  const texture = unlessAllocationFails(label, () => derive(built));
  if (texture) cacheProceduralTexture(key, texture);
  return texture;
}

function joinBuild(
  key: string,
  plan: ProceduralBuildPlan,
  label: string,
  runner: JobRunner,
  view?: JobView
): ProceduralBuildHandle {
  const inFlight = builds.get(key);
  // A build can land between a holder's lookup and its start. A second run would
  // repeat the work and replace the cached texture that other holders draw.
  const landed = inFlight ? undefined : cachedProceduralTexture(key);
  if (landed) return { settled: Promise.resolve(landed), release: () => {} };
  const interest = view?.interest();
  const build = inFlight ?? startBuild(key, plan, label, runner, view);
  interest?.start(build.trace);
  build.holders += 1;
  let released = false;
  return {
    interest,
    settled: build.settled,
    release: () => {
      if (released) return;
      released = true;
      interest?.release();
      build.holders -= 1;
      // A microtask, not now: StrictMode and a re-render release and take a build
      // again in one task, and that must not cancel it.
      queueMicrotask(() => {
        if (build.holders > 0 || builds.get(key) !== build) return;
        builds.delete(key);
        build.controller.abort();
      });
    },
  };
}

function startBuild(
  key: string,
  plan: ProceduralBuildPlan,
  label: string,
  runner: JobRunner,
  view?: JobView
): Build {
  const controller = new AbortController();
  const trace = traceSharedJob(view, plan.job, plan.input);
  const settled = runner.run(plan.job, plan.input, controller.signal, trace).then(
    (output) => {
      const texture = trace ? applyTexture(trace, () => plan.wrap(output)) : plan.wrap(output);
      cacheProceduralTexture(key, texture);
      return texture;
    },
    (error: unknown) => {
      if (controller.signal.aborted) return null;
      return unlessAllocationFails(label, () => {
        throw error;
      });
    }
  );
  const build: Build = { holders: 0, settled, controller, trace };
  builds.set(key, build);
  const finish = () => {
    if (builds.get(key) === build) builds.delete(key);
  };
  settled.then(finish, finish);
  return build;
}
