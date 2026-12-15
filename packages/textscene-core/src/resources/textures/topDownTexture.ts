import * as THREE from 'three';
import { isBottomUp, reversedRows } from '../../utils/reversedRows';
import { perObject } from '@textscene/utils/perObject';
import { inheritTexelOrigin } from './texelOrigin';
import { HOLD_TEXTURE, type HoldableTexture } from './textureHold';

interface Pixels {
  data: Uint8Array | Uint16Array | Float32Array;
  width: number;
  height: number;
}

/** One copy for each source, refilled on each change, so an edit leaves no stale copy on the GPU. */
interface TopDownCopy {
  readonly copy: THREE.Texture;
  version: number;
}

const topDownCopyOf = perObject((texture: HoldableTexture): TopDownCopy => {
  const copy = texture.clone();
  if (texture[HOLD_TEXTURE]) copy[HOLD_TEXTURE] = texture[HOLD_TEXTURE];
  texture.addEventListener('dispose', () => copy.dispose());
  return { copy, version: -1 };
});

/** A transpiled shader samples with Godot's top-left origin, so a bottom-up typed array reverses its rows. */
export function topDownTexture(texture: THREE.Texture): THREE.Texture {
  if (!isBottomUp(texture) || texture.format !== THREE.RGBAFormat) return texture;
  const held = topDownCopyOf(texture);
  if (held.version !== texture.version) refill(held, texture);
  return held.copy;
}

function refill(held: TopDownCopy, texture: THREE.Texture): void {
  const pixels = texture.image as Pixels;
  held.copy.source = new THREE.TextureSource(topDownPixels(pixels));
  held.copy.mipmaps = texture.mipmaps.map((level) => topDownPixels(level as Pixels));
  inheritTexelOrigin(held.copy, pixels.data);
  held.copy.needsUpdate = true;
  held.version = texture.version;
}

function topDownPixels({ data, width, height }: Pixels): Pixels {
  return { data: reversedRows(data, width, height), width, height };
}
