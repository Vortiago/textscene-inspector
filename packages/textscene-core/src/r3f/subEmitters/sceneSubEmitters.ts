import { createExternalStore, type ExternalStore } from '@textscene/utils/externalStore';
import { perObject } from '@textscene/utils/perObject';
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { NO_EMISSIONS, type ParticleEmissions } from '../../shaders/particles/particleEmissions';
import { useNodePath } from '../contexts/NodePathContext';
import { compareTreeOrder, useTreeOrder, type TreeOrder } from '../contexts/TreeOrderContext';

/** A parent's claim on a sub-emitter: its emissions, null until its settle has run. */
interface SubEmitterClaim {
  readonly owner: object;
  /** The claimant's own node path, null outside the dispatcher. */
  readonly ownerPath: string | null;
  readonly order: TreeOrder;
  readonly emissions: ParticleEmissions | null;
}

type ClaimsByPath = ReadonlyMap<string, readonly SubEmitterClaim[]>;

/** The last parent before the sub-emitter wins, else the last in tree order: `particles_storage.cpp:1135`. */
function claimTaken(claims: readonly SubEmitterClaim[], subOrder: TreeOrder): SubEmitterClaim {
  const inTreeOrder = [...claims].sort((a, b) => compareTreeOrder(a.order, b.order));
  const before = inTreeOrder.filter((claim) => compareTreeOrder(claim.order, subOrder) < 0);
  return (before.length > 0 ? before : inTreeOrder).at(-1)!;
}

/** The sub-emitters of one scene, by node path, each with the parents that emit into it in mount order. */
class SceneSubEmitters {
  private readonly claims: ExternalStore<ClaimsByPath> = createExternalStore(new Map());

  readonly subscribe = this.claims.subscribe;

  claim(path: string, owner: object, ownerPath: string | null, order: TreeOrder): void {
    this.setClaims(path, [...this.claimsAt(path), { owner, ownerPath, order, emissions: null }]);
  }

  /** Moves a claim in tree order and keeps the emissions it holds. */
  reorder(path: string, owner: object, order: TreeOrder): void {
    const claim = this.claimsAt(path).find((each) => each.owner === owner);
    if (!claim || compareTreeOrder(claim.order, order) === 0) return;
    this.updateClaim(path, owner, () => ({ ...claim, order }));
  }

  release(path: string, owner: object): void {
    this.setClaims(
      path,
      this.claimsAt(path).filter((claim) => claim.owner !== owner)
    );
  }

  publish(path: string, owner: object, emissions: ParticleEmissions): void {
    this.updateClaim(path, owner, (claim) => ({ ...claim, emissions }));
  }

  /** Undefined when no parent emits into `path`, null while the claimant it takes from settles. */
  taken(path: string, subOrder: TreeOrder): ParticleEmissions | null | undefined {
    const claims = this.claimsAt(path);
    if (claims.length === 0) return undefined;
    const claimant = claimTaken(claims, subOrder);
    return this.isInCycle(path, claimant) ? NO_EMISSIONS : claimant.emissions;
  }

  /** A cycle of sub-emitters never emits: Godot stops each one emitting (particles_storage.cpp:1143-1145). */
  private isInCycle(path: string, claimant: SubEmitterClaim): boolean {
    const visited = new Set<string>();
    for (let at = claimant; at.ownerPath !== null && !visited.has(at.ownerPath);) {
      if (at.ownerPath === path) return true;
      visited.add(at.ownerPath);
      const claims = this.claimsAt(at.ownerPath);
      if (claims.length === 0) return false;
      at = claimTaken(claims, at.order);
    }
    return false;
  }

  private updateClaim(
    path: string,
    owner: object,
    update: (claim: SubEmitterClaim) => SubEmitterClaim
  ): void {
    const claims = this.claimsAt(path);
    if (!claims.some((claim) => claim.owner === owner)) return;
    this.setClaims(
      path,
      claims.map((claim) => (claim.owner === owner ? update(claim) : claim))
    );
  }

  private claimsAt(path: string): readonly SubEmitterClaim[] {
    return this.claims.get().get(path) ?? [];
  }

  private setClaims(path: string, claims: readonly SubEmitterClaim[]): void {
    const next = new Map(this.claims.get());
    if (claims.length > 0) next.set(path, claims);
    else next.delete(path);
    this.claims.set(next);
  }
}

const sceneSubEmitters = perObject((_scene: THREE.Scene) => new SceneSubEmitters());

/** The emissions the emitter at `path` takes from its parent, as `SceneSubEmitters.taken` answers. */
export function useTakenEmissions(path: string | null): ParticleEmissions | null | undefined {
  const subEmitters = sceneSubEmitters(useThree((state) => state.scene));
  const order = useTreeOrder();
  const taken = useCallback(
    () => (path === null ? undefined : subEmitters.taken(path, order)),
    [subEmitters, path, order]
  );
  return useSyncExternalStore(subEmitters.subscribe, taken);
}

/** Claims before any settle starts, so a parent's emissions reach the sub-emitter. */
export function useSubEmitterClaim(path: string | null): (emissions: ParticleEmissions) => void {
  const subEmitters = sceneSubEmitters(useThree((state) => state.scene));
  const order = useTreeOrder();
  const ownerPath = useNodePath();
  const [owner] = useState(() => ({}));
  // A move in tree order keeps the claim, so the emissions it holds stay.
  const orderAtClaim = useRef(order);
  orderAtClaim.current = order;
  useLayoutEffect(() => {
    if (path === null) return undefined;
    subEmitters.claim(path, owner, ownerPath, orderAtClaim.current);
    return () => subEmitters.release(path, owner);
  }, [subEmitters, path, owner, ownerPath]);
  useLayoutEffect(() => {
    if (path !== null) subEmitters.reorder(path, owner, order);
  }, [subEmitters, path, owner, order]);
  return useCallback(
    (emissions: ParticleEmissions) => {
      if (path !== null) subEmitters.publish(path, owner, emissions);
    },
    [subEmitters, path, owner]
  );
}
