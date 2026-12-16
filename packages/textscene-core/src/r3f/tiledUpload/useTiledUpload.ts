/**
 * The draw-site half of the tiled upload. A consumer passes the exact texture it
 * draws, since three uploads each clone with its own sampler settings separately,
 * and gets it back once every row is on the GPU. Until then it keeps getting the
 * texture it had, so an edit never blanks the slot.
 */

import { useContext, useEffect, useRef, useState } from 'react';
import type * as THREE from 'three';
import { hasChangingBacking } from '../../shaders/uniforms/changingBacking.js';
import { useViewWork } from '../../resources/ResourceLoaderContext';
import { useViewportAnisotropy } from '../viewportAnisotropy';
import { TiledUploadContext, type TiledUploads } from './TiledUploadContext';

/**
 * `texture` once it is on the GPU, else the texture shown before it, else null. The caller frees
 * what it passed in: a texture on screen may be an earlier input.
 */
export function useTiledUpload<T extends THREE.Texture>(texture: T | null, owner?: object): T | null {
  const queue = useContext(TiledUploadContext);
  const isTiled =
    texture !== null && queue !== null && !hasChangingBacking(texture) && queue.needsTiling(texture);
  /** The newest tiled texture whose upload finished. Set only there, so a pass-through never renders twice. */
  const [uploaded, setUploaded] = useState<{ texture: T; queue: TiledUploads } | null>(null);
  /** Written after each commit: what the hook showed, kept while a tiled texture uploads. */
  const lastShown = useRef<{ texture: T | null; queue: TiledUploads | null; owner?: object }>({
    texture: null,
    queue: null,
  });
  const textures = useViewWork()?.textures;

  useEffect(() => {
    if (!isTiled || !texture || !queue) return undefined;
    const upload = queue.enqueue(texture);
    const endWork = textures?.begin();
    let current = true;
    void upload.done.then((isUploaded) => {
      endWork?.();
      if (current && isUploaded) setUploaded({ texture, queue });
    });
    return () => {
      current = false;
      upload.cancel();
      endWork?.();
    };
  }, [texture, queue, isTiled, textures]);

  const ready = uploaded?.texture === texture && uploaded?.queue === queue;
  // One hook can switch between several resource properties, each with its own draw dimensions.
  const previous = lastShown.current;
  const fallback = previous.queue === queue && previous.owner === owner ? previous.texture : null;
  const shown = !isTiled || ready ? texture : fallback;
  useEffect(() => {
    lastShown.current.texture = shown;
    lastShown.current.queue = queue;
    lastShown.current.owner = owner;
  });
  // After the effect above, which allocates a large texture's storage empty.
  useViewportAnisotropy(texture);
  return shown;
}
