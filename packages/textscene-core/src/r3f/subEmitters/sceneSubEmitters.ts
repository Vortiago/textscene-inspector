import { createExternalStore, type ExternalStore } from '@textscene/utils/externalStore';
import { perObject } from '@textscene/utils/perObject';
import { useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import {
  concatenatedEmissions,
  NO_EMISSIONS,
  type ParticleEmissions,
} from '../../shaders/particles/particleEmissions';
import { useOptionalHierarchy } from '../contexts/HierarchyContext';
import { useNodePath } from '../contexts/NodePathContext';
import { compareTreeOrder, useTreeOrder, type TreeOrder } from '../contexts/TreeOrderContext';

interface Claim {
  readonly owner: object;
  /** The claimant's own node path, null outside the dispatcher. */
  readonly ownerPath: string | null;
  readonly order: TreeOrder;
  // Until the first process the target can emit on its own (particles_storage.cpp:1143-1146).
  readonly emissions: ParticleEmissions | null | undefined;
}

type ClaimsByPath = ReadonlyMap<string, readonly Claim[]>;
const NO_CLAIMS: readonly Claim[] = [];

// The last active parent before the target wins, else the last in tree order (particles_storage.cpp:1135).
/** @perFrame */
function claimTaken(claims: readonly Claim[], subOrder: TreeOrder): Claim | undefined {
  let last: Claim | undefined;
  let before: Claim | undefined;
  for (let i = 0; i < claims.length; i++) {
    const claim = claims[i]!;
    if (claim.emissions === undefined) continue;
    if (!last || compareTreeOrder(claim.order, last.order) >= 0) last = claim;
    if (
      compareTreeOrder(claim.order, subOrder) < 0 &&
      (!before || compareTreeOrder(claim.order, before.order) >= 0)
    )
      before = claim;
  }
  return before ?? last;
}

/** The sub-emitters of one scene, by node path, each with the parents that emit into it in mount order. */
class SceneSubEmitters {
  private readonly claims: ExternalStore<ClaimsByPath> = createExternalStore(new Map());
  /** Each owner's frames since its sub-emitter last took them, outside the store: a frame renders nothing. */
  private readonly frames = new WeakMap<object, ParticleEmissions>();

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

  /** A new settle starts a new run, so the frames of the earlier run go. */
  publish(path: string, owner: object, emissions: ParticleEmissions): void {
    this.frames.delete(owner);
    this.updateClaim(path, owner, (claim) => ({ ...claim, emissions }));
  }

  // A camera miss never gives back a target the parent has already taken over.
  defer(path: string, owner: object): void {
    const held = this.claimsAt(path).find((claim) => claim.owner === owner);
    if (held?.emissions === null)
      this.updateClaim(path, owner, (claim) => ({ ...claim, emissions: undefined }));
  }

  /** Keeps at most `max`, so frames that no sub-emitter takes, as in a cycle, hold no more than one take. */
  pushFrame(owner: object, emissions: ParticleEmissions, max: number): void {
    const queued = this.frames.get(owner);
    if (!queued?.count && !emissions.count) {
      this.frames.set(owner, NO_EMISSIONS);
      return;
    }
    this.frames.set(owner, concatenatedEmissions(queued ? [queued, emissions] : [emissions], max));
  }

  /** The claimant's frames since the last take, at most `max` emissions; null when it stepped no frame. */
  takeFrames(path: string, subOrder: TreeOrder, max: number): ParticleEmissions | null {
    const claimant = claimTaken(this.claimsAt(path), subOrder);
    if (!claimant) return null;
    const queued = this.frames.get(claimant.owner);
    if (!queued || this.isInCycle(path, claimant)) return null;
    this.frames.delete(claimant.owner);
    return queued.count <= max ? queued : concatenatedEmissions([queued], max);
  }

  /** Undefined when no parent emits into `path`, null while the claimant it takes from settles. */
  taken(path: string, subOrder: TreeOrder): ParticleEmissions | null | undefined {
    const claimant = claimTaken(this.claimsAt(path), subOrder);
    if (!claimant) return undefined;
    return this.isInCycle(path, claimant) ? NO_EMISSIONS : claimant.emissions;
  }

  // A chain longer than the number of targets has already repeated (particles_storage.cpp:1143-1145).
  /** @perFrame */
  private isInCycle(path: string, claimant: Claim): boolean {
    let at = claimant;
    for (let left = this.claims.get().size; left > 0 && at.ownerPath !== null; left--) {
      if (at.ownerPath === path) return true;
      const next = claimTaken(this.claimsAt(at.ownerPath), at.order);
      if (!next) return false;
      at = next;
    }
    return false;
  }

  private updateClaim(path: string, owner: object, update: (claim: Claim) => Claim): void {
    const claims = this.claimsAt(path);
    if (!claims.some((claim) => claim.owner === owner)) return;
    this.setClaims(
      path,
      claims.map((claim) => (claim.owner === owner ? update(claim) : claim))
    );
  }

  private claimsAt(path: string): readonly Claim[] {
    return this.claims.get().get(path) ?? NO_CLAIMS;
  }

  private setClaims(path: string, claims: readonly Claim[]): void {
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

/** What a parent hands its sub-emitter: the emissions of its settle, then those of each frame. */
export interface SubEmitterClaim {
  readonly defer: () => void;
  readonly publish: (emissions: ParticleEmissions) => void;
  /** `max` is the sub-emitter's amount. */
  readonly pushFrame: (emissions: ParticleEmissions, max: number) => void;
}

/** Claims before any settle starts, so a parent's emissions reach the sub-emitter. */
export function useSubEmitterClaim(path: string | null): SubEmitterClaim {
  const subEmitters = sceneSubEmitters(useThree((state) => state.scene));
  const order = useTreeOrder();
  const ownerPath = useNodePath();
  const graph = useOptionalHierarchy()?.sceneGraph;
  const source = path === null ? null : graph;
  // A file reload gives each parent a fresh claim. Live edits keep the existing one.
  const owner = useMemo(() => ({ source }), [source]);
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
  return useMemo(
    () => ({
      defer: () => {
        if (path !== null) subEmitters.defer(path, owner);
      },
      publish: (emissions: ParticleEmissions) => {
        if (path !== null) subEmitters.publish(path, owner, emissions);
      },
      pushFrame: (emissions: ParticleEmissions, max: number) => {
        if (path !== null) subEmitters.pushFrame(owner, emissions, max);
      },
    }),
    [subEmitters, path, owner]
  );
}

/** Takes the frames of the parent that the emitter at `path` takes from, as `takeFrames` answers. */
export function useFrameEmissionsTake(path: string | null): (max: number) => ParticleEmissions | null {
  const subEmitters = sceneSubEmitters(useThree((state) => state.scene));
  const order = useTreeOrder();
  return useCallback(
    (max: number) => (path === null ? null : subEmitters.takeFrames(path, order, max)),
    [subEmitters, path, order]
  );
}
