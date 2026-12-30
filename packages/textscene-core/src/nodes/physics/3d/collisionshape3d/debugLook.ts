import type { LiveScenePass } from '../../../../r3f/liveScenePass.js';
import { compareLoadOrder, loadOrderOf, type LoadOrder } from '../../../../r3f/loadOrder.js';
import { ownerLinkOf } from '../../../../r3f/liveOwner.js';
import type { LiveLink, LiveStep } from '../../../../r3f/liveSceneTree.js';
import { nodeReference, type ResourceSnapshot } from '../../../../resources/reading';
import { referenceAddress } from '../../../../resources/reading/scopedReference.js';
import { SHAPE_3D } from '../../../../resources/shapes/shape3d';
import { isLocalToScene } from '../../../../resources/textures/viewporttexture/localToScene.js';
import type { CollisionShape3DProperties, DebugLook } from './types.js';

/** The debug properties of each CollisionShape3D: the last write to a shape sets them for each node on it. */
// collision_shape_3d.cpp:200-209, :252-279
export const debugLooks: LiveScenePass<DebugLook> = (tree, snapshot) => {
  const identityOf = shapeIdentities(snapshot);
  const lookByShape = new Map<string, DebugLook>();
  const lookByPath = new Map<string, DebugLook>();
  const writes: { order: LoadOrder; shared: DebugLook; look: DebugLook }[] = [];
  tree.fold<readonly LiveLink[], void>([], (link, ancestors, descend) => {
    const { step, path } = link;
    if (step.node.type === 'CollisionShape3D') {
      const localRoot = step.isMerged ? link : (ownerLinkOf(tree, link, ancestors) ?? link);
      const shape = identityOf(step, localRoot.path);
      const shared = lookByShape.get(shape) ?? {};
      lookByShape.set(shape, shared);
      lookByPath.set(path, shared);
      for (const write of (step.node.properties as CollisionShape3DProperties).debugLookWrites) {
        writes.push({ order: loadOrderOf(link, tree, write), shared, look: write.look });
      }
    }
    descend([...ancestors, link]);
  });
  writes.sort((a, b) => compareLoadOrder(a.order, b.order));
  for (const { shared, look } of writes) Object.assign(shared, look);
  return lookByPath;
};

/** One text per Shape3D that Godot builds: a shape local to its scene is a copy below each `localRoot`. */
// packed_scene.cpp:701-729
function shapeIdentities(snapshot: ResourceSnapshot) {
  // Kept per shape, since every reader of the pass answers each of its reads again after a load.
  const isLocalAt = new Map<string, boolean>();
  return ({ node, scope }: LiveStep, localRoot: string): string => {
    const reference = nodeReference((node.properties as CollisionShape3DProperties).shape, scope);
    const address = referenceAddress(reference);
    let isLocal = isLocalAt.get(address);
    if (isLocal === undefined) {
      const shape = snapshot.read(reference, SHAPE_3D).value;
      isLocal = !!shape && isLocalToScene(shape);
      isLocalAt.set(address, isLocal);
    }
    return isLocal ? `${localRoot}|${address}` : address;
  };
}
