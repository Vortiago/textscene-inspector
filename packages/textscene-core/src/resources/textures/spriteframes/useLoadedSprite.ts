import { useCallback, useMemo } from 'react';
import { heldResource } from '../../../godot/scene/resourceLiteral';
import { propertyWrites } from '../../../parser/overridePropertyWrites';
import { useSnapshotRead, type Read, type ScopedReference } from '../../reading';
import { SPRITE_FRAMES, type SpriteFrames } from './kind';
import { loadedSprite, type LoadingSprite } from './loadingSprite';
import type { SpriteFramesAnimation } from './types';

/**
 * The sprite the file writes leave, each SpriteFrames read by its own ref. Null while one loads.
 * @canonical The loading sprite an AnimatedSprite2D or AnimatedSprite3D view draws
 */
export function useLoadedSprite(
  raw: Readonly<Record<string, string>>
): LoadingSprite<SpriteFramesAnimation<ScopedReference>> | null {
  const writes = useMemo(() => propertyWrites(raw), [raw]);
  return useSnapshotRead(
    useCallback(
      (read) => {
        const reads = new Map<string, Read<SpriteFrames>>();
        for (const [property, text] of writes) {
          const ref = property === 'sprite_frames' ? heldResource(text) : undefined;
          if (ref !== undefined && !reads.has(ref)) reads.set(ref, read(ref, SPRITE_FRAMES));
        }
        if ([...reads.values()].some(({ status }) => status === 'pending')) return null;
        return loadedSprite(writes, (ref) => reads.get(ref)?.value?.animations ?? null);
      },
      [writes]
    )
  );
}
