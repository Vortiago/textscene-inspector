import type { Rgba } from '../../../../godot/math/math.js';
import type { LiveScenePass } from '../../../../r3f/liveScenePass.js';
import type { LiveStep } from '../../../../r3f/liveSceneTree.js';
import { nodeReference, type ResourceSnapshot } from '../../../../resources/reading';
import { referenceAddress } from '../../../../resources/reading/scopedReference.js';
import { SHAPE_3D } from '../../../../resources/shapes/shape3d';
import { isLocalToScene } from '../../../../resources/textures/viewporttexture/localToScene.js';
import type { CollisionShape3DProperties } from './types.js';

/** The debug properties a shape holds, each left out where no node stores it. */
export interface DebugLook {
  color?: Rgba;
  isFilled?: boolean;
}

/** The debug properties of each CollisionShape3D: the last node on a shape to store one sets it for all. */
// collision_shape_3d.cpp:200-209, :252-279
export const debugLooks: LiveScenePass<DebugLook> = (tree, snapshot) => {
  const identityOf = shapeIdentities(snapshot);
  const lookByShape = new Map<string, DebugLook>();
  const lookByPath = new Map<string, DebugLook>();
  tree.fold<string, void>('', ({ step, path }, enclosingInstance, descend) => {
    const instance = step.isMerged ? path : enclosingInstance;
    if (step.node.type === 'CollisionShape3D') {
      const shape = identityOf(step, isOfMainScene(step) && !step.isMerged ? '' : instance);
      const look = lookByShape.get(shape) ?? {};
      Object.assign(look, storedLook(step.node.properties as CollisionShape3DProperties));
      lookByShape.set(shape, look);
      lookByPath.set(path, look);
    }
    descend(instance);
  });
  return lookByPath;
};

/** Whether the main scene writes the node, which can be below an instance it adds to. */
function isOfMainScene({ scope }: LiveStep): boolean {
  return !scope.instancedScenePaths?.length;
}

/** The debug properties a node stores itself. */
export function storedLook({ debugColor, debugFill }: CollisionShape3DProperties): DebugLook {
  return {
    ...(debugColor !== undefined && { color: debugColor }),
    ...(debugFill !== undefined && { isFilled: debugFill }),
  };
}

/** One text per Shape3D that Godot builds: a shape local to its scene is a copy in each `instance`. */
// packed_scene.cpp:701-729
function shapeIdentities(snapshot: ResourceSnapshot) {
  // Kept per shape, since every reader of the pass answers each of its reads again after a load.
  const isLocalAt = new Map<string, boolean>();
  return ({ node, scope }: LiveStep, instance: string): string => {
    const reference = nodeReference((node.properties as CollisionShape3DProperties).shape, scope);
    const address = referenceAddress(reference);
    let isLocal = isLocalAt.get(address);
    if (isLocal === undefined) {
      const shape = snapshot.read(reference, SHAPE_3D).value;
      isLocal = !!shape && isLocalToScene(shape);
      isLocalAt.set(address, isLocal);
    }
    return isLocal ? `${instance}|${address}` : address;
  };
}
