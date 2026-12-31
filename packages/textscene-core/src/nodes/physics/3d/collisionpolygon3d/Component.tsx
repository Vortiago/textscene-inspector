import { useMemo } from 'react';
import { useOptionalHierarchy } from '../../../../r3f/contexts/HierarchyContext';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { node3dGroupSpread, transformFromNode3DProperties } from '../../../../r3f/nodeTransform';
import { memoisedImport } from '../../../../resources/memoisedImport';
import { useLazyModule } from '../../../../resources/useLazyModule';
import { CollisionOverlay } from '../../shared/CollisionOverlay';
import { ConvexHullMesh } from '../../shared/ConvexHullMesh';
import type { CollisionPolygon3DProperties } from './types';

// Lazy: the convex partition stays off the first paint until a polygon shows.
const loadPolygonPrisms = memoisedImport(() => import('./polygonPrisms'));

export function CollisionPolygon3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as CollisionPolygon3DProperties;
  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);
  return (
    <group name={node.name} {...node3dGroupSpread(transform)}>
      <CollisionOverlay isDisabled={properties.disabled}>
        <PrismMeshes {...properties} />
      </CollisionOverlay>
      {children}
    </group>
  );
}

function PrismMeshes({ polygon, depth, debugColor, isFilled }: CollisionPolygon3DProperties) {
  const scene = useOptionalHierarchy()?.sceneGraph ?? polygon;
  const prisms = useLazyModule(loadPolygonPrisms)?.polygonPrisms(polygon, depth, scene);
  return prisms?.map((points, index) => (
    <ConvexHullMesh key={index} points={points} color={debugColor} isFilled={isFilled} />
  ));
}
