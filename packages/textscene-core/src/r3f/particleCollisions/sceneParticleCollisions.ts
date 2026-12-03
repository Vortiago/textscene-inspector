import { perObject } from '@textscene/utils/perObject';
import { useEffect, useSyncExternalStore } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { Aabb } from '../../godot/math/aabb';
import type { CollisionInstance } from '../../shaders/particles/particleCollisions';

/** A collision or attractor node as the scene cull pairs it with an emitter (`renderer_scene_cull.cpp:283`). */
export interface SceneCollision {
  /** A field that has no Texture3D samples Godot's white default (`particles_storage.cpp:1095`). */
  readonly instance: CollisionInstance<THREE.Texture | null>;
  readonly cullMask: number;
  readonly worldAabb: Aabb;
}

/** The collision nodes of one scene, in the order they joined it. */
export class SceneParticleCollisions {
  private readonly entries = new Map<object, SceneCollision>();
  private readonly listeners = new Set<() => void>();
  /** Rebuilt by `snapshot` after a change, so a reader sees a new list only when one changed. */
  private current: readonly SceneCollision[] = [];

  set(owner: object, collision: SceneCollision): void {
    this.entries.set(owner, collision);
    this.changed();
  }

  delete(owner: object): void {
    if (this.entries.delete(owner)) this.changed();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly snapshot = (): readonly SceneCollision[] => this.current;

  private changed(): void {
    this.current = [...this.entries.values()];
    for (const listener of this.listeners) listener();
  }
}

export const sceneParticleCollisions = perObject((_scene: THREE.Scene) => new SceneParticleCollisions());

/** Every collision node of the scene the caller renders in. */
export function useSceneParticleCollisions(): readonly SceneCollision[] {
  const collisions = sceneParticleCollisions(useThree((state) => state.scene));
  return useSyncExternalStore(collisions.subscribe, collisions.snapshot);
}

/** Puts `collision` in the scene while the caller mounts: a hidden node pairs with nothing (`renderer_scene_cull.cpp:1068`). */
export function useSceneParticleCollision(collision: SceneCollision | null): void {
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    if (!collision) return undefined;
    const collisions = sceneParticleCollisions(scene);
    collisions.set(collision, collision);
    return () => collisions.delete(collision);
  }, [scene, collision]);
}
