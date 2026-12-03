import { createExternalStore } from '@textscene/utils/externalStore';
import { perObject } from '@textscene/utils/perObject';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { Aabb } from '../../godot/math/aabb';
import type { CollisionInstance } from '../../shaders/particles/particleCollisions';

/** `renderer_scene_cull.cpp:283`. */
export interface SceneCollision {
  /** A field that has no Texture3D samples Godot's white default (`particles_storage.cpp:1095`). */
  readonly instance: CollisionInstance<THREE.Texture | null>;
  readonly cullMask: number;
  readonly worldAabb: Aabb;
}

/** The collision nodes of one scene, in the order they joined it. */
class SceneParticleCollisions {
  private readonly collisions = createExternalStore<ReadonlySet<SceneCollision>>(new Set());

  readonly subscribe = this.collisions.subscribe;
  readonly snapshot = this.collisions.get;

  add(collision: SceneCollision): void {
    this.collisions.set(new Set(this.collisions.get()).add(collision));
  }

  delete(collision: SceneCollision): void {
    const next = new Set(this.collisions.get());
    if (next.delete(collision)) this.collisions.set(next);
  }
}

const sceneParticleCollisions = perObject((_scene: THREE.Scene) => new SceneParticleCollisions());

/** Every collision node of the scene the caller renders in. */
export function useSceneParticleCollisions(): readonly SceneCollision[] {
  const collisions = sceneParticleCollisions(useThree((state) => state.scene));
  const joined = useSyncExternalStore(collisions.subscribe, collisions.snapshot);
  return useMemo(() => [...joined], [joined]);
}

/** A hidden node pairs with nothing (`renderer_scene_cull.cpp:1068`). */
export function useSceneParticleCollision(collision: SceneCollision | null): void {
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    if (!collision) return undefined;
    const collisions = sceneParticleCollisions(scene);
    collisions.add(collision);
    return () => collisions.delete(collision);
  }, [scene, collision]);
}
