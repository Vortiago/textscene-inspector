import { EMPTY_AABB } from '../../../godot/math/aabb';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { WHOLE_FRAME } from '../../../r3f/spriteFrame';
import { useNodeResource } from '../../../resources/reading';
import { SPRITE_FRAMES } from '../../../resources/textures/spriteframes/kind';
import { SpriteBase3DQuad } from '../sprites/shared/SpriteBase3DQuad';
import { selectedFrameTexture } from './frameSelection';
import { useLoadedSprite } from '../../../resources/textures/spriteframes/useLoadedSprite';
import type { AnimatedSprite3DProperties } from './types';

export function AnimatedSprite3D({ node, children }: NodeComponentProps) {
  const { rawProperties } = node;
  const { value: spriteFrames, status } = useNodeResource(rawProperties.sprite_frames, SPRITE_FRAMES);
  const writtenSprite = useLoadedSprite(rawProperties);
  const frameReference = selectedFrameTexture(spriteFrames ? writtenSprite : null);
  return (
    <SpriteBase3DQuad
      name={node.name}
      properties={node.properties as AnimatedSprite3DProperties}
      textureReference={frameReference ?? null}
      frameProps={WHOLE_FRAME}
      framing="authored"
      emptyFrameAabb={status === 'pending' ? null : EMPTY_AABB}
      retainsGeometryBase={frameReference !== null}
    >
      {children}
    </SpriteBase3DQuad>
  );
}
