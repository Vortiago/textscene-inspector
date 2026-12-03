import { perObject } from '@textscene/utils/perObject';
import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { ParticleEmissions } from '../../shaders/particles/particleEmissions';

/** A parent's claim on a sub-emitter: its emissions, null until its settle has run. */
interface SubEmitterClaim {
  readonly owner: object;
  emissions: ParticleEmissions | null;
}

/** The sub-emitters of one scene, by node path, each with the parents that emit into it in mount order. */
export class SceneSubEmitters {
  private readonly claims = new Map<string, SubEmitterClaim[]>();
  private readonly listeners = new Set<() => void>();
  /** Grown by every change, so a reader's snapshot moves only when a claim changed. */
  private version = 0;

  claim(path: string, owner: object): void {
    const claims = this.claims.get(path) ?? [];
    this.claims.set(path, [...claims, { owner, emissions: null }]);
    this.changed();
  }

  release(path: string, owner: object): void {
    const claims = (this.claims.get(path) ?? []).filter((claim) => claim.owner !== owner);
    if (claims.length > 0) this.claims.set(path, claims);
    else this.claims.delete(path);
    this.changed();
  }

  publish(path: string, owner: object, emissions: ParticleEmissions): void {
    const claim = this.claims.get(path)?.find((each) => each.owner === owner);
    if (!claim) return;
    claim.emissions = emissions;
    this.changed();
  }

  /**
   * Undefined when no parent emits into `path`, null while the first claimant settles. With several
   * parents, the first claimant's emissions reach the sub-emitter.
   */
  taken(path: string): ParticleEmissions | null | undefined {
    const [first] = this.claims.get(path) ?? [];
    return first && first.emissions;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly snapshot = (): number => this.version;

  private changed(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}

export const sceneSubEmitters = perObject((_scene: THREE.Scene) => new SceneSubEmitters());

/** The emissions the emitter at `path` takes from its parent, as `SceneSubEmitters.taken` answers. */
export function useTakenEmissions(path: string | null): ParticleEmissions | null | undefined {
  const subEmitters = sceneSubEmitters(useThree((state) => state.scene));
  useSyncExternalStore(subEmitters.subscribe, subEmitters.snapshot);
  return path === null ? undefined : subEmitters.taken(path);
}

/**
 * Claims the sub-emitter at `path` while the caller mounts, before any settle starts, and answers
 * the call that hands it the caller's emissions.
 */
export function useSubEmitterClaim(path: string | null): (emissions: ParticleEmissions) => void {
  const subEmitters = sceneSubEmitters(useThree((state) => state.scene));
  const [owner] = useState(() => ({}));
  useLayoutEffect(() => {
    if (path === null) return undefined;
    subEmitters.claim(path, owner);
    return () => subEmitters.release(path, owner);
  }, [subEmitters, path, owner]);
  return useCallback(
    (emissions: ParticleEmissions) => {
      if (path !== null) subEmitters.publish(path, owner, emissions);
    },
    [subEmitters, path, owner]
  );
}
