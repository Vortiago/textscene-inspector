import { useMemo } from 'react';
import type * as THREE from 'three';
import type { Transform3D } from '../../../../godot/math/transform3d';
import { useSceneParticleCollisions } from '../../../../r3f/particleCollisions/sceneParticleCollisions';
import {
  pairsWith,
  particleCollisionsOf,
  worldAabbOf,
  type ParticleCollisions,
} from '../../../../shaders/particles/particleCollisions';
import type { GPUParticles3DProperties } from './types';

/** The attractors and colliders the scene cull pairs with the emitter (`renderer_scene_cull.cpp:283-288`). */
export function useEmitterCollisions(
  { visibilityAabb, layers, emitter, collisionBaseSize }: GPUParticles3DProperties,
  emissionTransform: Transform3D | null
): ParticleCollisions<THREE.Texture | null> | null {
  const scene = useSceneParticleCollisions();
  return useMemo(() => {
    if (!emissionTransform) return null;
    const emitterAabb = worldAabbOf(emissionTransform, visibilityAabb);
    const paired = scene.filter(({ worldAabb, cullMask }) =>
      pairsWith(emitterAabb, layers, worldAabb, cullMask)
    );
    return particleCollisionsOf(
      { localCoords: emitter.localCoords, emissionTransform, collisionBaseSize },
      paired.map(({ instance }) => instance)
    );
  }, [scene, visibilityAabb, layers, emitter.localCoords, collisionBaseSize, emissionTransform]);
}
