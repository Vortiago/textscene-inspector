import { heldResource } from '../../../godot/scene/resourceLiteral.js';
import { propertyWrites } from '../../../parser/overridePropertyWrites.js';

/** The SpriteFrames held at the last write of `key`: writes apply in order (packed_scene.cpp:369-492). */
export function spriteFramesWhenApplied(rawProps: Record<string, string>, key: string): string | undefined {
  let held: string | undefined;
  let heldAtKey: string | undefined;
  for (const [property, text] of propertyWrites(rawProps)) {
    if (property === 'sprite_frames') held = heldResource(text);
    else if (property === key) heldAtKey = held;
  }
  return heldAtKey;
}
