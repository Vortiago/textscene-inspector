import { useMemo } from 'react';
import type * as THREE from 'three';
import { sameTransform3D, type Transform3D } from '../../../../godot/math/transform3d';
import { useByValue } from '../../../../r3f/hooks/useByValue';
import { useSceneParticleCollisions } from '../../../../r3f/particleCollisions/sceneParticleCollisions';
import {
  particleCollisionsOf,
  type ParticleCollisions,
} from '../../../../shaders/particles/particleCollisions';
import { pairsWith, worldAabbOf } from '../../../../shaders/particles/collisionInstance';
import { sameElements } from '../../../../utils/sameElements';
import type { GPUParticles3DProperties } from './types';

/** The attractors and colliders the scene cull pairs with the emitter (`renderer_scene_cull.cpp:283-288`). */
export function useEmitterCollisions(
  { visibilityAabb, layers, emitter, collisionBaseSize }: GPUParticles3DProperties,
  emissionTransform: Transform3D | null
): ParticleCollisions<THREE.Texture | null> | null {
  const scene = useSceneParticleCollisions();
  const transform = useByValue(
    emissionTransform,
    (a, b) => a !== null && b !== null && sameTransform3D(a, b)
  );
  // A new result restarts the settle of the emitter, so a collision that does not pair keeps the old one.
  const paired = useByValue(
    useMemo(() => {
      if (!transform) return [];
      const emitterAabb = worldAabbOf(transform, visibilityAabb);
      return scene.filter(({ worldAabb, cullMask }) => pairsWith(emitterAabb, layers, worldAabb, cullMask));
    }, [scene, visibilityAabb, layers, transform]),
    sameElements
  );
  return useMemo(
    () =>
      transform
        ? particleCollisionsOf(
            { localCoords: emitter.localCoords, emissionTransform: transform, collisionBaseSize },
            paired.map(({ instance }) => instance)
          )
        : null,
    [paired, transform, emitter.localCoords, collisionBaseSize]
  );
}
