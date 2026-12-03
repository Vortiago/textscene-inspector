/**
 * A small half-float OpenEXR atlas written in memory, for a test that needs the decoded values
 * and not a real bake. Decoding the vendored 2048x2048 atlas takes about 0.6 s a test, which
 * outlasts the 5 s limit when the whole suite loads the machine.
 */

import * as THREE from 'three';
import { EXRExporter, NO_COMPRESSION } from 'three/addons/exporters/EXRExporter.js';

/** One texel's red, green, blue and alpha. */
type Texel = readonly [number, number, number, number];

/** `texelAt` names each texel by its column and by its row from the bottom, as a DataTexture stores them. */
export async function smallExrBytes(
  width: number,
  height: number,
  texelAt: (x: number, y: number) => Texel
): Promise<ArrayBuffer> {
  const data = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      texelAt(x, y).forEach((value, channel) => {
        data[(y * width + x) * 4 + channel] = value;
      });
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  const exr = await new EXRExporter().parse(texture, {
    type: THREE.HalfFloatType,
    // The default ZIP packs 16 rows a block and corrupts an image shorter than that.
    compression: NO_COMPRESSION,
  });
  return exr.buffer.slice(exr.byteOffset, exr.byteOffset + exr.byteLength) as ArrayBuffer;
}

/**
 * A small uncompressed OpenEXR image with only a half-float red channel, the layout Godot's SDF bake
 * saves (`gpu_particles_collision_3d.cpp:516`). three's EXRExporter writes no such image.
 * `redAt` names each texel by its column and its row from the top, as the file stores them.
 */
export function smallRedExrBytes(
  width: number,
  height: number,
  redAt: (x: number, y: number) => number
): ArrayBuffer {
  const header = new ExrWriter();
  header.bytes([0x76, 0x2f, 0x31, 0x01]).int32(2);
  header.attribute('channels', 'chlist', 19, (w) =>
    w.text('R').int32(1).int32(0).int32(1).int32(1).bytes([0])
  );
  header.attribute('compression', 'compression', 1, (w) => w.bytes([0]));
  for (const name of ['dataWindow', 'displayWindow'])
    header.attribute(name, 'box2i', 16, (w) =>
      w
        .int32(0)
        .int32(0)
        .int32(width - 1)
        .int32(height - 1)
    );
  header.attribute('lineOrder', 'lineOrder', 1, (w) => w.bytes([0]));
  header.attribute('pixelAspectRatio', 'float', 4, (w) => w.float32(1));
  header.attribute('screenWindowCenter', 'v2f', 8, (w) => w.float32(0).float32(0));
  header.attribute('screenWindowWidth', 'float', 4, (w) => w.float32(1));
  header.bytes([0]);
  const lineBytes = 8 + width * 2;
  const tableEnd = header.length + height * 8;
  for (let y = 0; y < height; y++) header.uint64(tableEnd + y * lineBytes);
  for (let y = 0; y < height; y++) {
    header.int32(y).int32(width * 2);
    for (let x = 0; x < width; x++) header.uint16(THREE.DataUtils.toHalfFloat(redAt(x, y)));
  }
  return header.buffer();
}

/** Little-endian bytes, appended in order. */
class ExrWriter {
  private readonly parts: number[] = [];

  get length(): number {
    return this.parts.length;
  }

  bytes(values: readonly number[]): this {
    this.parts.push(...values);
    return this;
  }

  text(value: string): this {
    return this.bytes([...value].map((char) => char.charCodeAt(0)).concat(0));
  }

  attribute(name: string, type: string, size: number, value: (writer: this) => void): this {
    this.text(name).text(type).int32(size);
    value(this);
    return this;
  }

  int32(value: number): this {
    return this.view(4, (view) => view.setInt32(0, value, true));
  }

  uint16(value: number): this {
    return this.view(2, (view) => view.setUint16(0, value, true));
  }

  uint64(value: number): this {
    return this.view(8, (view) => view.setBigUint64(0, BigInt(value), true));
  }

  float32(value: number): this {
    return this.view(4, (view) => view.setFloat32(0, value, true));
  }

  buffer(): ArrayBuffer {
    return new Uint8Array(this.parts).buffer;
  }

  private view(size: number, write: (view: DataView) => void): this {
    const view = new DataView(new ArrayBuffer(size));
    write(view);
    return this.bytes([...new Uint8Array(view.buffer)]);
  }
}
