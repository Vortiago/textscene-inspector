/**
 * An OpenEXR image decoded to half-float RGBA, as Godot's `Image::load_exr` reads the HDR atlas a
 * lightmap bake saves (`scene/3d/lightmap_gi.cpp:879`). three's EXRLoader loads on demand, so it
 * stays out of the bundle a scene without a lightmap loads.
 */

import * as THREE from 'three';
import { reversedRows } from '../../../utils/reversedRows';
import { fileExtension } from '../../fileExtension';

/** RGBA half-float bits, top row first. */
export interface HalfFloatPixels {
  data: Uint16Array;
  width: number;
  height: number;
}

export const isOpenExr = (path: string): boolean => fileExtension(path) === '.exr';

/**
 * Half floats, not floats: a bake saves half floats (`Image::FORMAT_RGBAH`,
 * `lightmapper_rd.cpp:851`), so no value is lost, and the bits upload with no per-texel conversion.
 */
export async function decodeExr(bytes: ArrayBuffer): Promise<HalfFloatPixels> {
  const { EXRLoader } = await import('three/addons/loaders/EXRLoader.js');
  const redOnly = redOnlyAsLuminance(bytes);
  const decoded = new EXRLoader().setDataType(THREE.HalfFloatType).parse(redOnly ?? bytes);
  if (decoded.format !== THREE.RGBAFormat) {
    throw new Error(`expected an RGB or RGBA OpenEXR image, got three format ${String(decoded.format)}`);
  }
  const width = decoded.width!;
  const height = decoded.height!;
  const data = decoded.data as Uint16Array;
  if (redOnly) clearGreenBlue(data);
  // EXRLoader writes the bottom row first, for a texture that uploads without `flipY`.
  return { data: reversedRows(data, width, height), width, height };
}

const CHANNEL_LIST = new TextEncoder().encode('chlist\0');
/** One channel's entry: its name `R` and terminator, 16 bytes of layout, and the list's terminator. */
const RED_ONLY_LIST_BYTES = 19;

/** Null for any other channel list. three's loader reads no lone `R` (`image_loader_tinyexr.cpp:136-140`). */
function redOnlyAsLuminance(bytes: ArrayBuffer): ArrayBuffer | null {
  const header = new Uint8Array(bytes);
  const list = indexOf(header, CHANNEL_LIST);
  if (list < 0) return null;
  const size = new DataView(bytes).getInt32(list + CHANNEL_LIST.length, true);
  const name = list + CHANNEL_LIST.length + 4;
  if (size !== RED_ONLY_LIST_BYTES || header[name] !== 0x52 || header[name + 1] !== 0) return null;
  const renamed = header.slice();
  renamed[name] = 0x59;
  return renamed.buffer;
}

function indexOf(bytes: Uint8Array, pattern: Uint8Array): number {
  const last = bytes.length - pattern.length;
  for (let start = 0; start <= last; start++) {
    // eslint-disable-next-line work/no-nested-scan -- `pattern` is the 7-byte `chlist` marker, and `every` stops at the first mismatch
    if (pattern.every((byte, offset) => bytes[start + offset] === byte)) return start;
  }
  return -1;
}

/** three spreads a luminance channel over red, green and blue, where `FORMAT_RH` reads 0. */
function clearGreenBlue(data: Uint16Array): void {
  for (let texel = 0; texel < data.length; texel += 4) {
    data[texel + 1] = 0;
    data[texel + 2] = 0;
  }
}
