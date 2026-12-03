import type * as THREE from 'three';
import { centredAabb, cubeAabb } from '../../../../godot/math/aabb';
import { storedReal as f } from '../../../../godot/math/real';
import type { Transform3D } from '../../../../godot/math/transform3d';
import type { Vector3 } from '../../../../godot/math/vector';
import { ATTRACTOR_COLOR, BoxVolumeGizmo, COLLISION_COLOR, SdfVolumeGizmo, SphereVolumeGizmo } from './Gizmo';
import { collisionNode, useFieldTexture } from './CollisionNode';
import type {
  AttractorForce,
  BoxAttractorProperties,
  BoxCollisionProperties,
  HeightFieldProperties,
  SdfCollisionProperties,
  SphereAttractorProperties,
  SphereCollisionProperties,
  VectorFieldAttractorProperties,
} from './types';
import { useHeightFieldTexture } from './useHeightFieldTexture';

/** `set_box_extents(size / 2)` (`gpu_particles_collision_3d.cpp:124`). */
const extentsOf = ({ x, y, z }: Vector3): Vector3 => ({ x: f(x / 2), y: f(y / 2), z: f(z / 2) });

const forceOf = ({ strength, attenuation, directionality }: AttractorForce) => ({
  strength,
  attenuation,
  directionality,
});

const NO_TEXTURE = (): THREE.Texture | null => null;

export const SphereAttractorNode = collisionNode<SphereAttractorProperties>({
  aabbOf: ({ radius }) => cubeAabb(radius),
  gizmoOf: ({ radius }) => <SphereVolumeGizmo radius={radius} color={ATTRACTOR_COLOR} />,
  useTexture: NO_TEXTURE,
  instanceOf: (properties, transform: Transform3D) => ({
    type: 'sphere-attract',
    transform,
    radius: properties.radius,
    ...forceOf(properties),
  }),
});

export const BoxAttractorNode = collisionNode<BoxAttractorProperties>({
  aabbOf: ({ size }) => centredAabb(size),
  gizmoOf: ({ size }) => <BoxVolumeGizmo size={size} color={ATTRACTOR_COLOR} />,
  useTexture: NO_TEXTURE,
  instanceOf: (properties, transform) => ({
    type: 'box-attract',
    transform,
    extents: extentsOf(properties.size),
    ...forceOf(properties),
  }),
});

export const VectorFieldAttractorNode = collisionNode<VectorFieldAttractorProperties>({
  aabbOf: ({ size }) => centredAabb(size),
  gizmoOf: ({ size }) => <BoxVolumeGizmo size={size} color={ATTRACTOR_COLOR} />,
  useTexture: useFieldTexture,
  instanceOf: (properties, transform, texture) => ({
    type: 'vector-field-attract',
    transform,
    extents: extentsOf(properties.size),
    texture,
    ...forceOf(properties),
  }),
});

export const SphereCollisionNode = collisionNode<SphereCollisionProperties>({
  aabbOf: ({ radius }) => cubeAabb(radius),
  gizmoOf: ({ radius }) => <SphereVolumeGizmo radius={radius} color={COLLISION_COLOR} />,
  useTexture: NO_TEXTURE,
  instanceOf: ({ radius }, transform) => ({ type: 'sphere-collide', transform, radius }),
});

export const BoxCollisionNode = collisionNode<BoxCollisionProperties>({
  aabbOf: ({ size }) => centredAabb(size),
  gizmoOf: ({ size }) => <BoxVolumeGizmo size={size} color={COLLISION_COLOR} />,
  useTexture: NO_TEXTURE,
  instanceOf: ({ size }, transform) => ({ type: 'box-collide', transform, extents: extentsOf(size) }),
});

export const SdfCollisionNode = collisionNode<SdfCollisionProperties>({
  aabbOf: ({ size }) => centredAabb(size),
  gizmoOf: ({ size, resolution }) => <SdfVolumeGizmo size={size} resolution={resolution} />,
  useTexture: useFieldTexture,
  instanceOf: ({ size }, transform, texture) => ({
    type: 'sdf-collide',
    transform,
    extents: extentsOf(size),
    texture,
  }),
});

export const HeightFieldCollisionNode = collisionNode<HeightFieldProperties>({
  aabbOf: ({ size }) => centredAabb(size),
  gizmoOf: ({ size }) => <BoxVolumeGizmo size={size} color={COLLISION_COLOR} />,
  useTexture: useHeightFieldTexture,
  instanceOf: ({ size }, transform, texture) => ({
    type: 'heightfield-collide',
    transform,
    extents: extentsOf(size),
    texture,
  }),
});
