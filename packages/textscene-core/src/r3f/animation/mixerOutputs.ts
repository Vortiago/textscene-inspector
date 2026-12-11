import { PropertyBinding, type AnimationAction, type AnimationClip, type Mesh } from 'three';
import { perObject } from '@textscene/utils/perObject';
import { renderedBlendShapeWeight } from '../../godot/rendering/meshBlendShapes';
import { declaredWrites } from './declaredPose';
import { splitTrackName } from './trackTargets';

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
export const mixerOutputs = perObject((actions: ReadonlyMap<string, AnimationAction>) => {
  const uuids = new Set<string>();
  let morphInfluences: Set<number[]> | undefined;
  for (const action of actions.values()) {
    const { paths, morphMeshes } = targetsDrivenBy(action.getClip());
    for (const path of paths) uuids.add(path);
    if (!morphMeshes) continue;
    for (const path of morphMeshes) {
      const mesh = PropertyBinding.findNode(action.getRoot(), path) as Mesh | null;
      if (mesh?.morphTargetInfluences) (morphInfluences ??= new Set()).add(mesh.morphTargetInfluences);
    }
  }
  return { uuids, declared: declaredWrites(actions), morphInfluences };
});

export function applyBlendShapeCutoff(influences: ReadonlySet<number[]>): void {
  for (const weights of influences) {
    for (let index = 0; index < weights.length; index++) {
      const weight = weights[index]!;
      const rendered = renderedBlendShapeWeight(weight);
      if (rendered !== weight) weights[index] = rendered;
    }
  }
}
