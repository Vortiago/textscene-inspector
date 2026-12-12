import { useContext, useEffect, useMemo, useState } from 'react';
import type * as THREE from 'three';
import { useViewWork } from '../../resources/ResourceLoaderContext';
import { TiledUploadContext } from './TiledUploadContext';

/** Whether each of `textures`, the exact ones a material samples, that uploads in bands is on the GPU. */
export function useTiledUploads(textures: readonly THREE.Texture[]): boolean {
  const queue = useContext(TiledUploadContext);
  const tiled = useMemo(
    () => (queue ? textures.filter((texture) => queue.needsTiling(texture)) : []),
    [queue, textures]
  );
  /** The list whose uploads all finished. Set only there. */
  const [uploaded, setUploaded] = useState<readonly THREE.Texture[] | null>(null);
  const work = useViewWork()?.textures;

  useEffect(() => {
    if (!queue || tiled.length === 0) return undefined;
    const uploads = tiled.map((texture) => queue.enqueue(texture));
    const endWork = work?.begin();
    let current = true;
    void Promise.all(uploads.map((upload) => upload.done)).then((results) => {
      endWork?.();
      if (current && results.every(Boolean)) setUploaded(tiled);
    });
    return () => {
      current = false;
      uploads.forEach((upload) => upload.cancel());
      endWork?.();
    };
  }, [queue, tiled, work]);

  return tiled.length === 0 || uploaded === tiled;
}
