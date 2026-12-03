import { heldResource } from '../../../../godot/scene/resourceLiteral';
import type { FieldTexture } from './types';

export function parseFieldTexture(properties: Record<string, string>): FieldTexture {
  return { texture: heldResource(properties.texture) };
}
