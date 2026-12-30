import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { REFLECTION_PROBE_CAPTURE_FACES } from '../../godot/rendering/environment/reflectionProbe.js';
import { type Environment, ownEnvironmentOf } from '../environment/sceneEnvironment.js';

/** The radiance of the sky an ALWAYS probe captures. */
export interface CapturedSky {
  /** Steps the radiance as a capture render with `cullMask` does. */
  step(cullMask: number): void;
  /** What the next step starts from: equal states give equal ALWAYS captures. */
  state(): string;
}

/** Written only by `registerCapturedSky`. */
const skiesOf = perObject((_: THREE.Scene) => new Map<Environment, CapturedSky>());

/** The cull mask of each capture render the frame has not drawn yet, in the order Godot draws them. */
const pendingMasks = perObject((_: THREE.Scene): number[] => []);

/** Names `sky` the one `environment` draws on `scene`, until the returned function runs. */
export function registerCapturedSky(
  scene: THREE.Scene,
  environment: Environment,
  sky: CapturedSky
): () => void {
  const skies = skiesOf(scene);
  skies.set(environment, sky);
  return () => {
    if (skies.get(environment) === sky) skies.delete(environment);
  };
}

/**
 * renderer_scene_cull.cpp:3692
 * @perFrame
 */
function worldSkyOf(scene: THREE.Scene): CapturedSky | undefined {
  const own = ownEnvironmentOf(scene);
  return own ? skiesOf(scene).get(own) : undefined;
}

/**
 * Notes that `scene` draws a probe that updates ALWAYS for each of `cullMasks` in this frame.
 * @perFrame
 */
export function noteRealTimeProbes(scene: THREE.Scene, cullMasks: readonly number[]): void {
  const pending = pendingMasks(scene);
  let count = 0;
  for (let probe = 0; probe < cullMasks.length; probe++) {
    for (let face = 0; face < REFLECTION_PROBE_CAPTURE_FACES; face++) pending[count++] = cullMasks[probe]!;
  }
  truncate(pending, count);
}

/** Takes a pending render with `cullMask` for an ALWAYS face that draws: false when none is left. */
export function takeRealTimeCapture(scene: THREE.Scene, cullMask: number): boolean {
  const pending = pendingMasks(scene);
  const taken = pending.indexOf(cullMask);
  if (taken === -1) return false;
  pending.copyWithin(taken, taken + 1);
  pending.pop();
  return true;
}

/**
 * Steps the world's sky for each pending render, whose face ours does not draw.
 * @perFrame
 */
export function stepSkippedCaptures(scene: THREE.Scene): void {
  const pending = pendingMasks(scene);
  const sky = worldSkyOf(scene);
  if (sky) for (let index = 0; index < pending.length; index++) sky.step(pending[index]!);
  truncate(pending, 0);
}

/**
 * The state of the radiance of the world's own sky, empty for a world with none.
 * @perFrame
 */
export function realTimeSkyState(scene: THREE.Scene): string {
  return worldSkyOf(scene)?.state() ?? '';
}
