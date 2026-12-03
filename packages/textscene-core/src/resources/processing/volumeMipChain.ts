import * as THREE from 'three';
import { byteOf, channelOf } from '../../godot/project/image';
import { lerpf } from '../../godot/math/math';
import { mipSize, RGBA_BYTES } from './mipChain';

/** One level of an RGBA volume of bytes or half-float bits: slice after slice, each slice's rows from the top. */
export interface VolumeLevel {
  data: Uint8Array | Uint16Array;
  width: number;
  height: number;
  depth: number;
}

/** How a level's stored channel reads as the float `Image::get_pixel` returns, and writes back. */
interface ChannelCodec {
  readonly read: (stored: number) => number;
  readonly write: (channel: number) => number;
}

/** `channelOf` of each byte, read 32 times for each texel of a level. */
const CHANNEL_OF_BYTE = Float32Array.from({ length: 256 }, (_, byte) => channelOf(byte));

const BYTE_CODEC: ChannelCodec = { read: (byte) => CHANNEL_OF_BYTE[byte]!, write: byteOf };
const HALF_CODEC: ChannelCodec = { read: THREE.DataUtils.fromHalfFloat, write: THREE.DataUtils.toHalfFloat };

const { fround } = Math;

/**
 * Levels below `base`, largest first, to 1 × 1 × 1 (`resource_importer_layered_texture.cpp:186-255`).
 *
 * @canonical A CPU mip chain of a 3D texture as Godot builds it
 */
export function volumeMipChain(base: VolumeLevel): VolumeLevel[] {
  const expectedBytes = base.width * base.height * base.depth * RGBA_BYTES;
  if (base.data.length !== expectedBytes)
    throw new Error(
      `expected ${expectedBytes} channels for a ${base.width} × ${base.height} × ${base.depth} RGBA volume, ` +
        `got ${base.data.length}`
    );
  const levels: VolumeLevel[] = [];
  for (let parent = base; parent.width > 1 || parent.height > 1 || parent.depth > 1;) {
    parent = halved(parent);
    levels.push(parent);
  }
  return levels;
}

/** The texel and its neighbour along one side at a level's `index`, with the weight between them. */
interface Tap {
  near: number;
  far: number;
  weight: number;
}

/** `pos = index * side / halfSide + 0.5` in float, its truncation, and the neighbour clamped to the side. */
function tapOf(index: number, side: number, halfSide: number): Tap {
  const position = fround(fround(fround(index * side) / halfSide) + 0.5);
  const near = Math.trunc(position);
  return { near, far: near < side - 1 ? near + 1 : near, weight: fround(position - near) };
}

function halved(parent: VolumeLevel): VolumeLevel {
  const width = mipSize(parent.width, 1);
  const height = mipSize(parent.height, 1);
  const depth = mipSize(parent.depth, 1);
  const length = width * height * depth * RGBA_BYTES;
  const data = parent.data instanceof Uint16Array ? new Uint16Array(length) : new Uint8Array(length);
  const codec = parent.data instanceof Uint16Array ? HALF_CODEC : BYTE_CODEC;
  const xTaps = tapsOf(width, parent.width);
  const yTaps = tapsOf(height, parent.height);
  const zTaps = tapsOf(depth, parent.depth);
  let at = 0;
  for (const tz of zTaps)
    for (const ty of yTaps)
      for (const tx of xTaps) {
        writeTrilinear(parent, codec, { tx, ty, tz }, data, at);
        at += RGBA_BYTES;
      }
  return { data, width, height, depth };
}

/** The tap of each index of a level `halfSide` long, halved from `side`. */
function tapsOf(halfSide: number, side: number): Tap[] {
  return Array.from({ length: halfSide }, (_, index) => tapOf(index, side, halfSide));
}

/** The offset of the first channel of a level's texel. */
function offsetOf({ width, height }: VolumeLevel, x: number, y: number, z: number): number {
  return ((z * height + y) * width + x) * RGBA_BYTES;
}

/** The taps of one texel of a level along x, y and z. */
interface Taps {
  tx: Tap;
  ty: Tap;
  tz: Tap;
}

/** Writes the eight neighbours blended along x, then y, then z, as the importer does (`:226-236`). */
function writeTrilinear(
  parent: VolumeLevel,
  codec: ChannelCodec,
  { tx, ty, tz }: Taps,
  out: Uint8Array | Uint16Array,
  at: number
): void {
  const { data } = parent;
  const blended = (near: number, far: number): number =>
    lerpf(codec.read(data[near]!), codec.read(data[far]!), tx.weight);
  const n00 = offsetOf(parent, tx.near, ty.near, tz.near);
  const n01 = offsetOf(parent, tx.near, ty.near, tz.far);
  const n10 = offsetOf(parent, tx.near, ty.far, tz.near);
  const n11 = offsetOf(parent, tx.near, ty.far, tz.far);
  const toFar = (tx.far - tx.near) * RGBA_BYTES;
  for (let channel = 0; channel < RGBA_BYTES; channel++) {
    const cx00 = blended(n00 + channel, n00 + toFar + channel);
    const cx01 = blended(n01 + channel, n01 + toFar + channel);
    const cx10 = blended(n10 + channel, n10 + toFar + channel);
    const cx11 = blended(n11 + channel, n11 + toFar + channel);
    out[at + channel] = codec.write(
      lerpf(lerpf(cx00, cx10, ty.weight), lerpf(cx01, cx11, ty.weight), tz.weight)
    );
  }
}
