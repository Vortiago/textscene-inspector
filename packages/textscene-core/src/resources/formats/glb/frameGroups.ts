/**
 * Gives each Skeleton3D and BoneAttachment3D an object: a group below the object it follows, holding
 * what Godot puts below the node. Godot's node has a transform, a visibility and children, and three
 * has no object for it. The group is the identity until a scene writes to the node, and the walk of
 * the GLB's objects looks through it (`flattenGlbObjects`), so every path stays what it was.
 */

import * as THREE from 'three';
import {
  godotBoneRest,
  godotFrames,
  godotJoint,
  isUnderGodotSkeleton,
  markFrameGroup,
  separateSkeletonParent,
  type GodotFrame,
} from './godotNodes';

/** Call once on a loaded glTF, after `tagGodotNodes`. */
export function groupFrames(root: THREE.Object3D): THREE.Object3D {
  const hosts: THREE.Object3D[] = [];
  root.traverse((object) => {
    if (godotFrames(object).length || (isUnderGodotSkeleton(object) && object.children.length))
      hosts.push(object);
  });
  // Keep the children at the mesh’s original path before putting the frames around them.
  let result = root;
  for (const [index, node] of hosts.entries()) {
    if (!isUnderGodotSkeleton(node)) continue;
    const holder = separateSkeletonParent(node);
    hosts[index] = holder;
    if (node === root) result = holder;
  }
  for (const host of hosts) {
    for (const frame of godotFrames(host)) {
      // A promoted mesh keeps its children. A scene can attach siblings of the mesh to its bone.
      const needsEmptyAttachment = frame.kind === 'boneAttachment' && godotBoneRest(host) !== undefined;
      // eslint-disable-next-line work/no-nested-scan -- the frames are the skeletons and bone attachments of one node, read once per GLB load.
      const members = needsEmptyAttachment ? [] : host.children.filter((child) => belongsTo(child, frame));
      if (needsEmptyAttachment || members.length) groupAt(host, frame.path, members);
    }
  }
  return result;
}

/**
 * Whether Godot puts `child`, a child object of the frame's host, below the frame. A Skeleton3D
 * holds its root bones, and a BoneAttachment3D holds what hangs on its bone: no bone, and no skinned
 * mesh, which Godot moves to the Skeleton3D.
 */
function belongsTo(child: THREE.Object3D, { path, kind }: GodotFrame): boolean {
  const skeleton = godotJoint(child)?.skeleton;
  return kind === 'skeleton' ? skeleton === path : skeleton === undefined && !isUnderGodotSkeleton(child);
}

function groupAt(host: THREE.Object3D, framePath: string, members: THREE.Object3D[]): void {
  const group = new THREE.Group();
  markFrameGroup(group, framePath);
  if (!members.length) {
    group.matrixAutoUpdate = false;
    host.add(group);
    return;
  }
  const place = host.children.indexOf(members[0]!);
  group.add(...members);
  // `add` would append. The group takes the first member's place, so the tree order holds.
  host.children.splice(place, 0, group);
  group.parent = host;
}
