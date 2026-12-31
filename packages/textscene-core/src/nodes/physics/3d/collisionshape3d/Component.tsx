import { useMemo } from 'react';
import type { CollisionShape3DProperties } from './types';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { useNodePath } from '../../../../r3f/contexts/NodePathContext';
import { useLiveScenePass } from '../../../../r3f/liveScenePass';
import { node3dGroupSpread, transformFromNode3DProperties } from '../../../../r3f/nodeTransform';
import { useNodeResource } from '../../../../resources/reading';
import { SHAPE_3D, type Shape3DResource } from '../../../../resources/shapes/shape3d';
import { sameData } from '../../../../utils/sameData';
import { CollisionOverlay } from '../../shared/CollisionOverlay';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../shared/debugColor';
import { CollisionGizmo } from './CollisionGizmo';
import { debugLooks } from './debugLook';

export function CollisionShape3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as CollisionShape3DProperties;

  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);

  const shape = useNodeResource(properties.shape, SHAPE_3D).value;

  return (
    <group name={node.name} {...node3dGroupSpread(transform)}>
      {shape && (
        <CollisionOverlay isDisabled={properties.disabled === true}>
          <VisibleShape shape={shape} properties={properties} />
        </CollisionOverlay>
      )}
      {children}
    </group>
  );
}

interface VisibleShapeProps {
  shape: Shape3DResource;
  properties: CollisionShape3DProperties;
}

function VisibleShape({ shape, properties }: VisibleShapeProps) {
  const { color = DEFAULT_COLLISION_DEBUG_COLOR, isFilled = true } =
    useLiveScenePass(debugLooks, useNodePath(), sameData) ?? properties.debugLook;
  return <CollisionGizmo shape={shape} color={color} isFilled={isFilled} />;
}
