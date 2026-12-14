import { useContext, useEffect, useMemo, useState } from 'react';
import type * as THREE from 'three';
import { useViewWork } from '../../resources/ResourceLoaderContext';
import { TiledUploadContext } from './TiledUploadContext';

type HoldViews = (sources: readonly THREE.Texture[]) => {
  textures: readonly THREE.Texture[];
  release(): void;
};

/** Some passes bind their sampler views at first draw. Hold those views while the rows arrive. */
export function useTiledUploads(textures: readonly THREE.Texture[], holdViews?: HoldViews): boolean {
  const queue = useContext(TiledUploadContext);
  const work = useViewWork()?.textures;
  const job = useMemo(() => {
    if (!queue || !textures.length) return null;
    const tiled = textures.filter((texture) => queue.needsTiling(texture));
    return tiled.length ? { id: Symbol(), queue, tiled, holdViews, work } : null;
  }, [queue, textures, holdViews, work]);
  // A completed upload must not keep the old scene or its source buffers alive.
  const [uploaded, setUploaded] = useState<symbol | null>(null);

  useEffect(() => {
    if (!job) return undefined;
    const held = job.holdViews?.(job.tiled);
    const sampled = held ? held.textures.filter((texture) => job.queue.needsTiling(texture)) : job.tiled;
    const uploads = sampled.map((texture) => job.queue.enqueue(texture));
    const endWork = job.work?.begin();
    let current = true;
    void Promise.all(uploads.map((upload) => upload.done)).then((results) => {
      endWork?.();
      if (current && results.every(Boolean)) setUploaded(job.id);
    });
    return () => {
      current = false;
      // Let the next sampler set join unchanged uploads before the old holders leave.
      queueMicrotask(() => {
        uploads.forEach((upload) => upload.cancel());
        held?.release();
        endWork?.();
      });
    };
  }, [job]);

  return !job || uploaded === job.id;
}
