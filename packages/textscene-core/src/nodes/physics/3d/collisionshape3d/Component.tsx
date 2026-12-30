import { useMemo } from 'react';
import type { CollisionShape3DProperties } from './types';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { useNodePath } from '../../../../r3f/contexts/NodePathContext';
import { useLiveScenePassSelection } from '../../../../r3f/liveScenePass';
import { node3dGroupSpread, transformFromNode3DProperties } from '../../../../r3f/nodeTransform';
import { useNodeResource } from '../../../../resources/reading';
import { SHAPE_3D, type Shape3DResource } from '../../../../resources/shapes/shape3d';
import { useViewShow } from '../../../../r3f/viewShow/ViewShowContext';
import { sameData } from '../../../../utils/sameData';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../shared/debugColor';
import { CollisionGizmo } from './CollisionGizmo';
import { debugLooks, type DebugLook } from './debugLook';

export function CollisionShape3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as CollisionShape3DProperties;
  const { collisions: showCollisions } = useViewShow();

  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);

  const shape = useNodeResource(properties.shape, SHAPE_3D).value;

  return (
    <group name={node.name} {...node3dGroupSpread(transform)}>
      {showCollisions && shape ? <VisibleShape shape={shape} properties={properties} /> : null}
      {children}
    </group>
  );
}

interface VisibleShapeProps {
  shape: Shape3DResource;
  properties: CollisionShape3DProperties;
}

function VisibleShape({ shape, properties }: VisibleShapeProps) {
  const own: DebugLook = { color: properties.debugColor, isFilled: properties.debugFill };
  const { color = DEFAULT_COLLISION_DEBUG_COLOR, isFilled = true } = useSharedDebugLook() ?? own;
  return <CollisionGizmo shape={shape} color={color} isFilled={isFilled} />;
}

/** The look the node shares with each node on its shape, undefined outside a live tree. */
function useSharedDebugLook(): DebugLook | undefined {
  const path = useNodePath();
  const select = useMemo(
    () => (path === null ? null : (looks: ReadonlyMap<string, DebugLook>) => looks.get(path)),
    [path]
  );
  return useLiveScenePassSelection(debugLooks, select, sameData);
}
