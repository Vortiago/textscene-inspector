import { useEffect, useMemo, useRef, useState } from 'react';
import type * as THREE from 'three';
import { inThreadJobRunner } from '../workers/resourceJobs.js';
import { loadWorkerJobs } from '../workers/loadWorkerJobs.js';
import { moduleOf, useLazyModuleState } from './useLazyModule.js';
import { usePendingWhile } from './usePendingWhile.js';
import { useResourceLoader } from './ResourceLoaderContext.js';
import { withKey } from '@textscene/utils/keySet';
import type { ProceduralTextureLookup } from './textures/proceduralBuilds.js';
import { pinProceduralTexture, unpinProceduralTexture } from './textures/proceduralTextureCache.js';
import { useOptionalHierarchy } from '../r3f/contexts/HierarchyContext.js';
import { useByValue } from '../r3f/hooks/useByValue.js';
import { sameData } from '../utils/sameData.js';
import { referenceAddress, type ScopedReference } from './reading/scopedReference.js';

/** One slot's procedural texture. */
export interface ProceduralSlot {
  /** Stable while this resource rebuilds, even when a new parse replaces the tables. */
  textureOwner?: object;
  /** Matches this slot's request across copies and the draw that samples them. */
  jobSlot?: object;
  /** The texture to draw: the built one, or while a build runs, the one the slot had before. */
  texture: THREE.Texture | null;
  /** The reference names a procedural texture, so no path resolver should look for it. */
  claimed: boolean;
  /** A build for the current reference runs, or waits for the job table. False once it lands or fails. */
  building: boolean;
}

interface Shown {
  texture: THREE.Texture;
  key: string;
}

/**
 * The texture `lookup` gives, held resident while the caller is mounted, and its build started
 * when it is pending. Unclaimed for no lookup, which the caller's other paths handle. The caller
 * keeps `lookup` in a memo on the decoded value it came from.
 */
export function useProceduralTexture(
  lookup: ProceduralTextureLookup | null,
  reference?: ScopedReference | null,
  form?: string,
  layers?: readonly object[],
  file?: string | null
): ProceduralSlot {
  const hierarchy = useOptionalHierarchy();
  const view = hierarchy?.jobs;
  const scene = hierarchy?.scene;
  const loader = useResourceLoader();
  const resource = lookup || file ? reference : null;
  const address = useMemo(() => (resource?.ref ? referenceAddress(resource) : undefined), [resource]);
  const ref = resource?.ref;
  const origin = resource?.origin;
  const local = resource?.isHeldLocally;
  const wrappers = useByValue(resource ? layers : undefined, sameData);
  // The scope and binding survive a reparse, even when a seed edit or a file save replaces all pixels.
  const textureOwner = useMemo(
    () => (address ? { address, ref, origin, local, form, wrappers, file, loader, scene } : undefined),
    [address, ref, origin, local, form, wrappers, file, loader, scene]
  );
  // A build that finished after `lookup` read the cache. Scoped to that lookup: a new read of
  // the cache answers for itself, and an entry evicted since is never shown.
  const [landed, setLanded] = useState<Landed | null>(null);
  const landedTexture = landed?.lookup === lookup ? landed.texture : null;
  const [failedKeys, setFailedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [buildError, setBuildError] = useState<{ error: unknown } | null>(null);
  if (buildError) throw buildError.error;

  const hasFailed = lookup !== null && failedKeys.has(lookup.key);
  const unbuilt = lookup?.status === 'pending' && !hasFailed && !landedTexture ? lookup : null;

  /** Written after each commit: the texture the slot showed, kept while a new build runs. */
  const lastShown = useRef<{ image: Shown | null; owner?: object } | null>(null);
  const previous = lastShown.current;
  const held = previous && previous.owner === textureOwner ? previous.image : null;
  // A reassignment with no usable image can build at once, unless it can join an existing build.
  const buildNow = unbuilt && !held && (!previous || !unbuilt.isBuilding()) ? unbuilt.buildNow : null;
  const jobsState = useLazyModuleState(loadWorkerJobs, buildNow !== null);
  const jobs = moduleOf(jobsState);
  if (unbuilt && buildNow && jobs) {
    // A state update in render: React renders again before it commits, so the first commit shows it.
    const texture = buildNow(jobs, view);
    if (texture) setLanded({ lookup: unbuilt, texture });
    else setFailedKeys((keys) => withKey(keys, unbuilt.key));
  }
  // The worker takes a build the calling thread does not: a rebuild, a large one, or one with no job table.
  const build = unbuilt && (buildNow === null || jobsState === 'failed') ? unbuilt : null;
  const shown = shownTexture(lookup, hasFailed, landedTexture, held);
  useEffect(() => {
    // Remember a replacement while the job table loads so it can join a build that starts meanwhile.
    lastShown.current = shown || (previous && unbuilt) ? { image: shown, owner: textureOwner } : null;
  });
  const texture = shown?.texture;
  useEffect(() => (texture ? view?.hold(texture, lastShown) : undefined), [view, texture]);

  const runner = loader?.jobRunner ?? inThreadJobRunner;
  useEffect(() => {
    if (!build) return undefined;
    let current = true;
    const handle = build.start(runner, view);
    handle.settled.then(
      (texture) => {
        if (!current) return;
        // Null while this effect still holds the build means it could not be allocated.
        if (texture) {
          handle.interest?.delivered(texture, lastShown);
          setLanded({ lookup: build, texture });
        } else setFailedKeys((keys) => withKey(keys, build.key));
      },
      (error: unknown) => {
        if (current) setBuildError({ error });
      }
    );
    return () => {
      current = false;
      handle.release();
    };
  }, [build, runner, view]);

  usePendingWhile(build !== null);
  // Ends in the commit that shows the texture, where its upload begins, so the count never reads zero.
  usePendingWhile(build !== null || jobsState === 'loading', 'textures');
  // Starting another job must not drop the last pin of a replaced image still on screen.
  usePinnedKeys(shown?.key);
  usePinnedKeys(build?.key);

  return {
    texture: shown?.texture ?? null,
    claimed: lookup !== null,
    building: build !== null || jobsState === 'loading',
    textureOwner,
    jobSlot: view && lastShown,
  };
}

/** The texture the slot shows: the ready one, the landed build, or while a build runs, the last one. */
function shownTexture(
  lookup: ProceduralTextureLookup | null,
  hasFailed: boolean,
  landedTexture: THREE.Texture | null,
  lastShown: Shown | null
): Shown | null {
  if (lookup === null || hasFailed) return null;
  // Re-reading unchanged content can find another slot's independent build in the cache.
  if (lookup.status === 'ready') return lastShown?.key === lookup.key ? lastShown : lookup;
  return landedTexture ? { texture: landedTexture, key: lookup.key } : lastShown;
}

interface Landed {
  lookup: ProceduralTextureLookup;
  texture: THREE.Texture;
}

/**
 * Holds every key resident while the caller is mounted. Keyed on the joined keys, not the array: an unpin and pin per render would flush the
 * disposals a pinned replace deferred. A key is `identity:typeName` or a content key, whose
 * JSON escapes every newline, so it holds none.
 */
export function useProceduralTexturePins(keys: readonly string[]): void {
  usePinnedKeys([...new Set(keys)].join('\n'));
}

function usePinnedKeys(pinnedKeys?: string): void {
  useEffect(() => {
    if (!pinnedKeys) return undefined;
    const held = pinnedKeys.split('\n');
    held.forEach(pinProceduralTexture);
    return () => held.forEach(unpinProceduralTexture);
  }, [pinnedKeys]);
}
