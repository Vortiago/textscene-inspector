import { useMemo, type ReactNode } from 'react';
import type * as THREE from 'three';
import {
  EDITOR_GIZMO_SPRING_BONE_COLLISION_COLOR,
  EDITOR_GIZMO_SPRING_BONE_INSIDE_COLLISION_COLOR,
} from '../../../../godot/editors/editorSettings';
import { FLOATS_PER_SEGMENT } from '../../../../godot/math/vector';
import type { TscnNode } from '../../../../parser/types';
import { finiteGeometry } from '../../../../r3f/components/finiteGeometry';
import { GIZMO_RENDER_ORDER, GizmoGroup } from '../../../../r3f/components/GizmoGroup';
import { useNodePath } from '../../../../r3f/contexts/NodePathContext';
import { vertexColorGizmoLooks } from '../../../../r3f/gizmo/vertexColorGizmoLooks';
import { useGizmoState } from '../../../../r3f/hooks/useGizmoState';
import { useLiveScenePass } from '../../../../r3f/liveScenePass';
import { drawnElementOf } from '../../../../r3f/materials/nextPass';
import { node3dGroupSpread } from '../../../../r3f/nodeTransform';
import { SpatialShaderSlot } from '../../../../r3f/spatialShader/SpatialShaderSlot';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { vertexColourAttribute } from '../../../../r3f/vertexColour';
import { markDrawnPrimitive } from '../../../../resources/meshes/godotSurface';
import { NO_RAYCAST } from '../../../../shaders/pipeline/noRaycast';
import { useSeatedGroup } from '../../skeleton3d/useSeatedGroup';
import { seatSpringBoneCollisions } from './collisionSeats';
import type { SpringBoneCollision3DProperties } from './types';

// spring_bone_3d_gizmo_plugin.cpp:303
const LOOKS = vertexColorGizmoLooks(EDITOR_GIZMO_SPRING_BONE_COLLISION_COLOR);

const { Drawn, skin } = drawnElementOf('lines', null);

interface SeatedCollisionProps {
  node: TscnNode;
  lines: Float32Array;
  inside?: boolean;
  children?: ReactNode;
}

/** A collider that stands on its bone under an active simulator, else at its own transform. */
export function SeatedCollision({ node, lines, inside, children }: SeatedCollisionProps) {
  const { transform } = node.properties as SpringBoneCollision3DProperties;
  const seat = useLiveScenePass(seatSpringBoneCollisions, useNodePath());
  const { group, parts } = useSeatedGroup(seat, transform);
  return (
    <group ref={group} name={node.name} {...node3dGroupSpread(parts)}>
      <CollisionGizmo lines={lines} inside={inside} />
      {children}
    </group>
  );
}

interface CollisionGizmoProps {
  /** Flat segment ends in the space of the collider. */
  lines: Float32Array;
  /** Whether the collider keeps the bones in, rather than out. */
  inside?: boolean;
}

function CollisionGizmo({ lines, inside = false }: CollisionGizmoProps) {
  const variant = useGizmoState('every-node');
  const geometry = useMemo(() => linesGeometry(lines, inside), [lines, inside]);
  useDisposeOnRelease(geometry);
  if (!geometry || variant === 'hidden') return null;
  return (
    <GizmoGroup>
      <Drawn {...skin} raycast={NO_RAYCAST} renderOrder={GIZMO_RENDER_ORDER}>
        <primitive object={geometry} attach="geometry" />
        <SpatialShaderSlot source={LOOKS[variant]} />
      </Drawn>
    </GizmoGroup>
  );
}

function linesGeometry(lines: Float32Array, inside: boolean): THREE.BufferGeometry | null {
  const geometry = finiteGeometry(lines, FLOATS_PER_SEGMENT);
  if (!geometry) return null;
  const color = inside
    ? EDITOR_GIZMO_SPRING_BONE_INSIDE_COLLISION_COLOR
    : EDITOR_GIZMO_SPRING_BONE_COLLISION_COLOR;
  const { count } = geometry.getAttribute('position');
  geometry.setAttribute('color', vertexColourAttribute(count, { ...color, a: 1 }));
  markDrawnPrimitive(geometry, 'lines');
  return geometry;
}
