import { PropertyBinding, type AnimationAction, type AnimationClip, type Mesh } from 'three';
import { perObject } from '@textscene/utils/perObject';
import { renderedBlendShapeWeight } from '../../godot/rendering/meshBlendShapes';
import { declaredTracks, declaredWrites, releaseStoppedChannels, type AfterMix } from './declaredPose';
import { splitTrackName } from './trackTargets';
import { trackBlendShapePlayback } from './authoredBlendShapes';

type Actions = ReadonlyMap<string, AnimationAction>;
/** Written only by the mixer write that tracks blend shapes. Collected with its actions. */
// eslint-disable-next-line no-restricted-syntax -- teardown reads only trackers a mixer published while writing
const sampledBlendShapes = new WeakMap<Actions, () => void>();

const targetsDrivenBy = perObject((clip: AnimationClip) => {
  const paths = new Set<string>();
  let morphMeshes: Set<string> | undefined;
  for (const track of clip.tracks) {
    const { path, property } = splitTrackName(track.name);
    paths.add(path);
    if (property === '.morphTargetInfluences') (morphMeshes ??= new Set()).add(path);
  }
  return { paths, morphMeshes };
});

/** Cache the driven objects and their declared writes for the lifetime of this mixer. */
export const mixerOutputs = perObject((actions: Actions) => {
  const uuids = new Set<string>();
  let morphSources: Map<number[], AnimationAction[]> | undefined;
  let afterMix: AfterMix | undefined;
  for (const action of actions.values()) {
    afterMix ??= declaredTracks.get(action.getClip())?.afterMix;
    const { paths, morphMeshes } = targetsDrivenBy(action.getClip());
    for (const path of paths) uuids.add(path);
    if (!morphMeshes) continue;
    for (const path of morphMeshes) {
      const mesh = PropertyBinding.findNode(action.getRoot(), path) as Mesh | null;
      const weights = mesh?.morphTargetInfluences;
      if (!weights) continue;
      morphSources ??= new Map();
      const sources = morphSources.get(weights);
      if (sources) sources.push(action);
      else morphSources.set(weights, [action]);
    }
  }
  const blendShapes = morphSources ? trackMixerBlendShapes(morphSources) : undefined;
  if (blendShapes) sampledBlendShapes.set(actions, blendShapes);
  return { uuids, declared: declaredWrites(actions), blendShapes, afterMix };
});

function trackMixerBlendShapes(sources: ReadonlyMap<number[], AnimationAction[]>): () => void {
  const surfaces = Array.from(sources, ([weights, actions]) => ({
    weights,
    update: trackBlendShapePlayback(weights, actions),
  }));
  return () => {
    for (const { weights, update } of surfaces) {
      update();
      applyBlendShapeCutoff(weights);
    }
  };
}

/**
 * Releases channels after a clip change or driver teardown outside a mixer write.
 * @perFrame
 */
export function releaseStoppedMixerOutputs(actions: Actions): void {
  releaseStoppedChannels(actions);
  sampledBlendShapes.get(actions)?.();
}

function applyBlendShapeCutoff(weights: number[]): void {
  for (let index = 0; index < weights.length; index++) {
    const weight = weights[index]!;
    const rendered = renderedBlendShapeWeight(weight);
    if (rendered !== weight) weights[index] = rendered;
  }
}
