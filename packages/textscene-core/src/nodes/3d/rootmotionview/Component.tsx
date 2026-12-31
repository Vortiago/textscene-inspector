import { useMemo } from 'react';
import * as THREE from 'three';
import type { Aabb } from '../../../godot/math/aabb';
import { FLOATS_PER_VERTEX } from '../../../godot/math/vector';
import { ROOT_MOTION_VIEW_AABB_HEIGHT, ROOT_MOTION_VIEW_MATERIAL } from '../../../godot/scene/rootMotionView';
import { godotAabbUserData } from '../../../r3f/bounds';
import { NodeAabb } from '../../../r3f/components/NodeAabb';
import { useGizmoDrawn } from '../../../r3f/hooks/useGizmoState';
import { drawnUserData } from '../../../r3f/instanceUniforms/drawnUserData';
import { drawnElementOf } from '../../../r3f/materials/nextPass';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { SpatialShaderSlot } from '../../../r3f/spatialShader/SpatialShaderSlot';
import type { SurfaceShaderSource } from '../../../r3f/spatialShader/surfaceShader';
import { useDisposeOnRelease } from '../../../r3f/useDisposeOnRelease';
import { markDrawnPrimitive } from '../../../resources/meshes/godotSurface';
import { RGBA_BYTES } from '../../../resources/processing/mipChain';
import { NO_RAYCAST } from '../../../shaders/pipeline/noRaycast';
import { Node3D } from '../../base/node3d/Component';
import { rootMotionGrid, type RootMotionGrid } from './rootMotionGrid';
import type { RootMotionViewProperties } from './types';

export function RootMotionView({ node, children }: NodeComponentProps) {
  const { radius, cell_size, color, layers } = node.properties as RootMotionViewProperties;
  const isDrawn = useGizmoDrawn('every-node');
  const aabb = useMemo(() => viewAabb(radius), [radius]);
  const grid = useMemo(
    () => (isDrawn ? rootMotionGrid({ radius, cell_size, color }) : null),
    [isDrawn, radius, cell_size, color]
  );
  return (
    <Node3D node={node}>
      <NodeAabb aabb={aabb} />
      {grid && <GridLines grid={grid} aabb={aabb} layers={layers} />}
      {children}
    </Node3D>
  );
}

// root_motion_view.cpp:170
function viewAabb(radius: number): Aabb {
  // transform_3d.h:209
  const reach = Math.abs(radius);
  return {
    position: { x: -reach, y: 0, z: -reach },
    size: { x: 2 * reach, y: ROOT_MOTION_VIEW_AABB_HEIGHT, z: 2 * reach },
  };
}

const MATERIAL: SurfaceShaderSource = {
  baseMaterial: {
    materialClass: 'StandardMaterial3D',
    address: null,
    properties: ROOT_MOTION_VIEW_MATERIAL,
    resources: {},
  },
};

const { Drawn, skin } = drawnElementOf('lines', null);

/** A surface of its node, not a gizmo above the scene, so it sorts and hides as a mesh does. */
function GridLines({ grid, aabb, layers }: { grid: RootMotionGrid; aabb: Aabb; layers: number }) {
  const geometry = useMemo(() => linesGeometry(grid), [grid]);
  useDisposeOnRelease(geometry);
  const userData = useMemo(
    () => ({ ...drawnUserData(layers, null), ...godotAabbUserData(aabb) }),
    [layers, aabb]
  );
  return (
    <Drawn {...skin} raycast={NO_RAYCAST} userData={userData}>
      <primitive object={geometry} attach="geometry" />
      <SpatialShaderSlot source={MATERIAL} />
    </Drawn>
  );
}

function linesGeometry({ positions, colors }: RootMotionGrid): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(positions, FLOATS_PER_VERTEX))
    .setAttribute('color', new THREE.BufferAttribute(colors, RGBA_BYTES, true));
  markDrawnPrimitive(geometry, 'lines');
  return geometry;
}
