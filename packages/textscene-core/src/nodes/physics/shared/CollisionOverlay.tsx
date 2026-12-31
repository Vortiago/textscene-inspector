import type { ReactNode } from 'react';
import { descendsFromClass } from '../../../godot/classdb/classBaseTypes';
import { useAnimatedValue } from '../../../r3f/contexts/AnimatedValueContext';
import { useOwnParentType, VisibleOverlay } from '../../../r3f/parentSpaceScope';
import { useViewShow } from '../../../r3f/viewShow/ViewShowContext';

interface CollisionOverlayProps {
  /** The authored `disabled` of the node. */
  isDisabled: boolean;
  /** Mounted only while the shapes of the node draw. */
  children: ReactNode;
}

/** The debug meshes of a collision node, for the nodes that Visible Collision Shapes draws. */
// collision_object_3d.cpp:347-389
export function CollisionOverlay({ isDisabled, children }: CollisionOverlayProps) {
  const { collisions: isShown } = useViewShow();
  const parentType = useOwnParentType();
  const animatedDisabled = useAnimatedValue('disabled', ([value]) => value !== 0);
  const isInBody = parentType !== null && descendsFromClass(parentType, 'CollisionObject3D');
  if (!isShown || !isInBody || (animatedDisabled ?? isDisabled)) return null;
  return <VisibleOverlay>{children}</VisibleOverlay>;
}
