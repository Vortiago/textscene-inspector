/**
 * The bookkeeping behind the light pass's `register*` calls: the lights on the canvas with their
 * ordinals, and the placements of the lit items. No GPU.
 */

import { useCallback, useRef, useState } from 'react';
import {
  placementId,
  type CanvasLightDeclaration,
  type ItemPlacement,
  type LitItemRead,
  type PlacementDeclarations,
} from './itemLightList.js';
import type { CanvasLightSlot } from './lightPassContext.js';

/** The lowest ordinal `taken` has not handed out. */
function freeOrdinal(taken: ReadonlyMap<number, unknown>): number {
  let ordinal = 0;
  while (taken.has(ordinal)) ordinal += 1;
  return ordinal;
}

/**
 * The declared lights by ordinal. The lowest free ordinal is reused, so ordinals stay dense.
 */
export function useLightRegistry(): [
  ReadonlyMap<number, CanvasLightDeclaration>,
  (declaration: CanvasLightDeclaration) => CanvasLightSlot,
] {
  const [lights, setLights] = useState<ReadonlyMap<number, CanvasLightDeclaration>>(() => new Map());
  const taken = useRef(new Map<number, CanvasLightDeclaration>()).current;

  const declare = useCallback(
    (declaration: CanvasLightDeclaration): CanvasLightSlot => {
      const ordinal = freeOrdinal(taken);
      taken.set(ordinal, declaration);
      setLights(new Map(taken));

      // A second release must not free the ordinal a later light has since been given: React's
      // strict double-invoke replays the cleanup.
      let released = false;
      return {
        ordinal,
        release: () => {
          if (released) return;
          released = true;
          taken.delete(ordinal);
          setLights(new Map(taken));
        },
      };
    },
    [taken]
  );

  return [lights, declare];
}

interface PlacementCount {
  placement: ItemPlacement;
  /** How many of the placement's items read each accumulation. */
  readers: Map<LitItemRead, number>;
}

/**
 * The placements of the lit items by `placementId`, counted so each stands while an item holds it.
 * Not React state: the cap moves an item in the frame it lists it, and the pass plans in that frame.
 */
export class PlacementRegistry {
  private readonly counts = new Map<string, PlacementCount>();
  /** Moves when a placement or one of its reads comes or goes, so the pass plans again. */
  version = 0;

  /** Each placement and what its items read, built for a plan. */
  declarations(): ReadonlyMap<string, PlacementDeclarations> {
    const declarations = new Map<string, PlacementDeclarations>();
    for (const [id, { placement, readers }] of this.counts)
      declarations.set(id, { placement, reads: new Set(readers.keys()) });
    return declarations;
  }

  /** Declares an item at `placement` that reads `read`, until the returned release runs. */
  readonly declare = (placement: ItemPlacement, read: LitItemRead): (() => void) => {
    const id = placementId(placement);
    const count = this.counts.get(id) ?? { placement, readers: new Map<LitItemRead, number>() };
    const readers = count.readers.get(read) ?? 0;
    count.readers.set(read, readers + 1);
    this.counts.set(id, count);
    if (readers === 0) this.version += 1;

    // StrictMode replays a cleanup, and a second decrement would drop a live declaration.
    let isReleased = false;
    return () => {
      if (isReleased) return;
      isReleased = true;
      const left = count.readers.get(read)! - 1;
      if (left > 0) {
        count.readers.set(read, left);
        return;
      }
      count.readers.delete(read);
      if (count.readers.size === 0) this.counts.delete(id);
      this.version += 1;
    };
  };
}
