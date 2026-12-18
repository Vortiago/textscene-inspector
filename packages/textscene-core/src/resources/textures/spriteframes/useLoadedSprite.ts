import { useCallback, useMemo } from 'react';
import { heldResource } from '../../../godot/scene/resourceLiteral';
import { propertyWrites } from '../../../parser/overridePropertyWrites';
import { useSnapshotRead, type Read, type ResourceKind } from '../../reading';
import { decodeSpriteFrames } from './decode';
import { loadedSprite, type Animations, type LoadingSprite } from './loadingSprite';

const SPRITE_FRAMES_ANIMATIONS: ResourceKind<Animations> = {
  name: 'SpriteFramesAnimations',
  accepts: (type) => type === 'SpriteFrames',
  decode: ({ properties }) => decodeSpriteFrames(properties)?.animations ?? null,
};

/**
 * The sprite the file writes leave, each SpriteFrames read by its own ref. Null while one loads.
 * @canonical The loading sprite an AnimatedSprite2D or AnimatedSprite3D view draws
 */
export function useLoadedSprite(raw: Readonly<Record<string, string>>): LoadingSprite | null {
  const writes = useMemo(() => propertyWrites(raw), [raw]);
  return useSnapshotRead(
    useCallback(
      (read) => {
        const reads = new Map<string, Read<Animations>>();
        for (const [property, text] of writes) {
          const ref = property === 'sprite_frames' ? heldResource(text) : undefined;
          if (ref !== undefined && !reads.has(ref)) reads.set(ref, read(ref, SPRITE_FRAMES_ANIMATIONS));
        }
        if ([...reads.values()].some(({ status }) => status === 'pending')) return null;
        return loadedSprite(writes, (ref) => reads.get(ref)?.value ?? null);
      },
      [writes]
    )
  );
}
