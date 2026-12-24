import { useCallback, useMemo, useState, type RefCallback } from 'react';
import type * as THREE from 'three';
import type { Node3DProperties } from '../../../nodes/base/node3d/types';
import type { LiveNode } from '../../../resources/liveNode';
import { firstWith } from '../../../utils/keyedLookup';
import { publishDeclaredPose } from '../../animation/declaredPose';
import { bindNamedTracks, isJointProperty } from '../../animation/trackTargets';
import { transformFromNode3DProperties } from '../../nodeTransform';
import type { GlbObjectEntry } from './glbHierarchy';
import { posedAt } from './glbNodeTransform';
import { withImportedPlacement, withImportedVisibility } from './importedNodes';

const UNPLACED: LiveNode = { name: '', type: 'Node3D', children: [], rawProperties: {}, properties: {} };

function moveToOrigin(root: THREE.Object3D): void {
  // This keeps the first transform it reads of a root, so it has to read before the root moves.
  withImportedPlacement(UNPLACED, root);
  root.position.set(0, 0, 0);
  root.quaternion.identity();
  root.scale.set(1, 1, 1);
  root.updateMatrix();
}

interface InstancingNodeTransform {
  /** The instance, with what the import gives the root and the instance leaves unset. */
  readonly drawn: LiveNode;
  readonly group: THREE.Group | null;
  /** For the group that draws `drawn`. */
  readonly ref: RefCallback<THREE.Group>;
}

/** Leaves the transform of the GLB root `root` to the group of its instance, which declares it to clips. */
export function useInstancingNodeTransform(
  node: LiveNode,
  root: THREE.Object3D | undefined
): InstancingNodeTransform {
  const drawn = useMemo(() => {
    if (!root) return node;
    const placed = withImportedVisibility(withImportedPlacement(node, root), root);
    // Not in an effect: the effects of the children run first, and would read the transform twice.
    moveToOrigin(root);
    return placed;
  }, [node, root]);
  const properties = drawn.properties as Node3DProperties;
  const [group, setGroup] = useState<THREE.Group | null>(null);
  // Not an effect on `group`: a clip that plays at the mount binds the group before the next render.
  const ref = useCallback(
    (mounted: THREE.Group | null) => {
      if (!mounted) return;
      publishDeclaredPose(mounted, posedAt(transformFromNode3DProperties(properties)));
      setGroup(mounted);
    },
    [properties]
  );
  return { drawn, group, ref };
}

// GLTFLoader names a track by the name of its object, or by the uuid of an object with none.
const nameInClips = (object: THREE.Object3D) => object.name || object.uuid;
const entryNamed = firstWith(({ object }: GlbObjectEntry) => nameInClips(object));

/** Binds the tracks that `clips` still name by glTF node. A transform track of `root` moves `group`. */
export function bindInstanceClips(
  clips: readonly THREE.AnimationClip[],
  root: THREE.Object3D,
  entries: readonly GlbObjectEntry[],
  group: THREE.Group
): THREE.AnimationClip[] {
  const objectOf = (name: string, property: string) => {
    if (name !== nameInClips(root)) return entryNamed(entries, name)?.object;
    return isJointProperty(property) ? group : root;
  };
  return clips.map((clip) => bindNamedTracks(clip, objectOf));
}
