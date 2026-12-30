import type { Rgba } from '../../../../godot/math/math.js';
import { boolSlotValue } from '../../../../godot/variant/variantBool.js';
import type { LiveScenePass } from '../../../../r3f/liveScenePass.js';
import type { LiveStep } from '../../../../r3f/liveSceneTree.js';
import { nodeReference, type ResourceSnapshot } from '../../../../resources/reading';
import { referenceAddress } from '../../../../resources/reading/scopedReference.js';
import { SHAPE_3D } from '../../../../resources/shapes/shape3d';
import type { CollisionShape3DProperties } from './types.js';

/** The debug properties a shape holds, each left out where no node stores it. */
export interface DebugLook {
  color?: Rgba;
  isFilled?: boolean;
}

/** The debug properties of each CollisionShape3D: the last node on a shape to store one sets it for all. */
// collision_shape_3d.cpp:200-209, :252-279
export const debugLooks: LiveScenePass<DebugLook> = (tree, snapshot) => {
  const lookByShape = new Map<string, DebugLook>();
  const lookByPath = new Map<string, DebugLook>();
  tree.fold<string, void>('', ({ step, path }, enclosingInstance, descend) => {
    const instance = step.isMerged ? path : enclosingInstance;
    if (step.node.type === 'CollisionShape3D') {
      const shape = shapeIdentity(step, instance, snapshot);
      const look = lookByShape.get(shape) ?? {};
      storeOwn(look, step.node.properties as CollisionShape3DProperties);
      lookByShape.set(shape, look);
      lookByPath.set(path, look);
    }
    descend(instance);
  });
  return lookByPath;
};

function storeOwn(look: DebugLook, { debugColor, debugFill }: CollisionShape3DProperties): void {
  if (debugColor !== undefined) look.color = debugColor;
  if (debugFill !== undefined) look.isFilled = debugFill;
}

/** One text per Shape3D that Godot builds: a shape local to its scene is a copy in each `instance`. */
// packed_scene.cpp:701-729
function shapeIdentity({ node, scope }: LiveStep, instance: string, snapshot: ResourceSnapshot): string {
  const reference = nodeReference((node.properties as CollisionShape3DProperties).shape, scope);
  const address = referenceAddress(reference);
  const isLocal = boolSlotValue(snapshot.read(reference, SHAPE_3D).value?.data.resource_local_to_scene);
  return isLocal ? `${instance}|${address}` : address;
}
