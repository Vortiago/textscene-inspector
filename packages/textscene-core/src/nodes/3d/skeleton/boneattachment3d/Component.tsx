/**
 * <BoneAttachment3D>: an invisible group that applies the seat its bone gives
 * (`bone_attachment_3d.cpp:294-322`), so its children ride the bone. The seat pass composes the
 * transform once per live path, and the poses a clip pushes on the skeleton move it in place.
 */

import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { invisibleBase } from '../../../../r3f/invisibleBase';
import { useNodePath } from '../../../../r3f/contexts/NodePathContext';
import { useLiveScenePass } from '../../../../r3f/liveScenePass';
import { node3dGroupSpread } from '../../../../r3f/nodeTransform';
import { useSeatedGroup } from '../../skeleton3d/useSeatedGroup';
import { seatBoneAttachments } from './boneAttachmentSeats';
import type { BoneAttachment3DProperties } from './types';

/** The seat draws nothing of its own: the group holds its children's transform space. */
export const BoneAttachment3D = invisibleBase(function SeatedBoneAttachment({
  node,
  children,
}: NodeComponentProps) {
  const properties = node.properties as BoneAttachment3DProperties;
  const seat = useLiveScenePass(seatBoneAttachments, useNodePath());
  // An unbound node takes the authored transform it would keep in Godot.
  const { group, parts } = useSeatedGroup(seat, properties.transform);

  return (
    <group ref={group} name={node.name} {...node3dGroupSpread(parts)}>
      {children}
    </group>
  );
});
