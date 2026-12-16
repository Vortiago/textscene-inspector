import { NodePathProvider } from '../../../r3f/contexts/NodePathContext.js';
import { Fragment, useLayoutEffect, useMemo } from 'react';
import { useExternalStoreValue } from '@textscene/utils/useExternalStore';
import { identityKey } from '../../../utils/identityKey.js';
import { imageSize } from '../../formats/image/imagePixels.js';
import { atlasTextureSize } from '../atlastexture/decode.js';
import { peelTexture2D } from '../texture2d/peel.js';
import { KNOWN_TEXTURE_2D_SIZE } from '../texture2d/sizeAtLoad.js';
import { textureSlotImage, useDecodedTexture2DSlot } from '../../useTexture2D.js';
import { useReferencedResource, type Read, type ScopedReference } from '../../reading/index.js';
import { UNAVAILABLE } from '../../reading/read.js';
import { TEXTURE_2D } from '../texture2d/kind.js';
import type { Texture2D } from '../texture2d/types.js';
import type { AnimatedTexturePlayer } from './player.js';
import type { AnimatedTexturePlayers } from './players.js';

// Starting a frame read at its own file must not make two players retain each other.
function reachesPlayer(read: Read<Texture2D>, identity: object, visited?: Set<object>): boolean {
  const inner = peelTexture2D(read).source;
  if (inner?.form !== 'animated' || visited?.has(inner.identity)) return false;
  if (inner.identity === identity) return true;
  const seen = visited ?? new Set<object>();
  seen.add(inner.identity);
  return inner.frames.some((frame) => reachesPlayer(frame, identity, seen));
}

function FrameSource({
  player,
  index,
  reference,
}: {
  player: AnimatedTexturePlayer;
  index: number;
  reference: ScopedReference;
}) {
  const { source } = player;
  const current = useReferencedResource(reference, TEXTURE_2D);
  const read = useMemo(
    () => (reachesPlayer(current, source.identity) ? UNAVAILABLE.cycle : current),
    [current, source.identity]
  );
  const slot = useDecodedTexture2DSlot(reference, read, 'plain', false);
  const { texture: backing, isArriving, size: reported, hasNoImage, animated: inner } = slot.result;
  const nested = slot.sourceForm;
  const atLoad = useReferencedResource(
    !isArriving && !backing && !reported && read !== UNAVAILABLE.cycle ? reference : null,
    KNOWN_TEXTURE_2D_SIZE
  );
  const image = useMemo(() => {
    if (isArriving || atLoad.status === 'pending') return undefined;
    const pixels = reported ?? imageSize(backing?.image);
    const size = slot.atlas ? atlasTextureSize(slot.atlas, pixels ?? null) : pixels;
    // texture_storage.cpp:1434-1440 refuses a proxy or a CanvasTexture as the proxy's base.
    const rid = slot.namesCanvasTexture || nested === 'animated' || nested === 'viewport' ? null : backing;
    const getImage = () =>
      textureSlotImage(inner ? inner.getImage() : hasNoImage ? null : backing, slot.atlas);
    return {
      rid,
      size: size ?? { width: atLoad.value?.x ?? 1, height: atLoad.value?.y ?? 1 },
      getImage,
      imageIdentity: slot.atlas ?? inner ?? backing,
    };
  }, [atLoad, nested, slot.atlas, slot.namesCanvasTexture, backing, isArriving, reported, inner, hasNoImage]);
  useLayoutEffect(() => {
    let release: (() => void) | undefined;
    if (image && inner) {
      release = inner.onSize((size) =>
        player.setImage(index, {
          ...image,
          size: slot.atlas ? (atlasTextureSize(slot.atlas, size) ?? image.size) : size,
        })
      );
    } else player.setImage(index, image);
    return () => {
      release?.();
      player.setImage(index, undefined);
    };
  }, [player, index, image, inner, slot.atlas]);
  return null;
}

export function AnimatedTextureFrameSources({ players }: { players: AnimatedTexturePlayers }) {
  const mounted = useExternalStoreValue(players.mounted);
  return mounted.map((player) => {
    const frames = player.source.references.map(
      (reference, index) =>
        reference.ref && <FrameSource key={index} player={player} index={index} reference={reference} />
    );
    return player.scenePath ? (
      <NodePathProvider key={identityKey(player)} path={player.scenePath}>
        {frames}
      </NodePathProvider>
    ) : (
      <Fragment key={identityKey(player)}>{frames}</Fragment>
    );
  });
}
